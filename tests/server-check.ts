import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { Driver, Neighbors } from '../src/ai/driver.ts';
import { random } from '../src/core/math.ts';
import { parseServer, protocolVersion, restoreCar, simulationVersion, socketPath } from '../src/net/protocol.ts';
import { readReplay } from '../src/net/replay.ts';
import { gridSlot, Track, trackVersion } from '../src/track/track.ts';
import { controls } from '../src/vehicles/car.ts';
import { server, TestPeer } from './server-harness.ts';

function autoDrive(peer: TestPeer, id: string, track = new Track()) {
  const pilot = new Driver(track, 'Expert', random(13), gridSlot(0, 2, track).lateral), neighbors = new Neighbors();
  let seq = 0;
  peer.ws.on('message', raw => {
    const msg = parseServer(JSON.parse(raw.toString()));
    if (msg?.type !== 'state' || msg.id !== id || msg.finished || msg.countdown > 0) return;
    const cars = msg.cars.map(restoreCar), car = cars[0];
    neighbors.rebuild(cars);
    pilot.decide(car, neighbors, 1 / 20);
    pilot.control(car, 1 / 20);
    peer.send({ type: 'input', id, seq: ++seq, controls: car.input });
  });
}

test('Nordschleife: gemeinsames T13-Grid, Reconnect und getrennte Zeitmessung', { timeout: 900_000 }, async () => {
  const data = await mkdtemp(join(tmpdir(), 'apex-nordschleife-'));
  const running = await server(data), track = new Track('nordschleife');
  const host = new TestPeer(running.base), guest = new TestPeer(running.base);
  let resume: TestPeer | undefined;
  try {
    const { token } = await host.hello();
    await guest.hello();
    host.send({ type: 'create', name: 'Pilot', title: 'T13', private: false, laps: 1, bots: 0, difficulty: 'Expert',
      track: track.id, environment: 'Fog', ranked: false, recording: true });
    const { room } = await host.wait('room', m => !!m.room);
    assert.ok(room && room.track === track.id && room.revision === trackVersion(track.id));
    guest.send({ type: 'join', room: room.id, name: 'Gast' });
    await guest.wait('room', m => m.room?.players === 2);
    for (const peer of [host, guest]) peer.send({ type: 'ready', value: true });
    await host.wait('room', m => m.room?.players === 2 && m.room.members.every(member => member.ready));
    host.send({ type: 'start' });
    const grid = await host.wait('grid'), second = await guest.wait('grid');
    assert.equal(grid.track, track.id);
    assert.equal(grid.revision, room.revision);
    assert.equal(second.track, grid.track);
    assert.equal(grid.environment, 'Fog');
    assert.equal(second.environment, grid.environment);
    assert.equal(second.slot, 1);
    const opening = await guest.wait('state');
    assert.equal(track.sectionAt(opening.cars[1].projection.s), 'T13');
    assert.ok(opening.cars[1].y > 620 && opening.cars[1].projection.lateral > 2);
    const closed = once(host.ws, 'close');
    host.ws.close(); await closed;
    resume = new TestPeer(running.base);
    await resume.hello(token);
    assert.deepEqual(await resume.wait('grid'), grid);
    autoDrive(resume, grid.id, track);
    await guest.wait('state', m => m.cars[0].progress > 1 && m.cars[0].lapStart > 0, 12_000);
    if (process.env.RACE_TEST_RING !== '1') return;
    guest.send({ type: 'leave' });
    const final = await resume.wait('state', m => m.finished, 860_000);
    const car = final.cars[0];
    assert.ok(car.laps === 1 && car.best && car.best > 300 && car.progress >= track.length);
    assert.ok(car.sector === 3 && car.sectorTime > 0 && car.sectionTime > 0 && final.cars[1].retired);
    assert.equal((await resume.wait('saved')).ok, true);
    assert.equal((await resume.wait('replay')).ok, true);
    resume.send({ type: 'ranks', board: 'casual', track: track.id });
    assert.equal((await resume.wait('ranks')).ranks[0].best, car.best);
    resume.send({ type: 'ranks', board: 'casual', track: 'ridge' });
    assert.deepEqual((await resume.wait('ranks')).ranks, []);
    const replay = await fetch(`${running.base}/replays/${grid.id}`, { headers: { Authorization: `Bearer ${token}` } });
    assert.ok(replay.ok);
    const reader = await readReplay(await replay.blob());
    assert.equal(reader.grid.track, track.id);
    assert.equal(reader.grid.environment, grid.environment);
    const recorded = reader.frame(reader.frames - 1);
    assert.equal(recorded.cars[0].laps, 1);
    assert.ok(recorded.cars[1].retired && Math.abs(recorded.cars[0].sectionTime - car.sectionTime) < 0.001);
    console.log(`Nordschleife online: ${car.best.toFixed(3)} s, ${reader.frames} Replay-Frames`);
  } finally {
    host.close(); guest.close(); resume?.close();
    await running.stop();
    await rm(data, { force: true, recursive: true });
  }
});

test('autoritative Räume, Eingabeprüfung, Wiederaufnahme und gespeichertes Rennen', { timeout: 125_000 }, async () => {
  const data = await mkdtemp(join(tmpdir(), 'apex-integration-'));
  const live = join(data, 'live'), saved = join(data, 'backup'), restored = join(data, 'restored');
  let running = await server(live);
  const peers: TestPeer[] = [];
  const peer = () => { const client = new TestPeer(running.base); peers.push(client); return client; };
  try {
    assert.equal((await fetch(`${running.base}/admin`)).status, 404);
    const invalidOrigin = new WebSocket(running.base.replace(/^http/, 'ws') + socketPath, { origin: 'https://other.invalid' });
    const [error] = await once(invalidOrigin, 'error');
    assert.match(error.message, /403/);
    const driver = peer(), other = peer();
    const identity = await driver.hello();
    await other.hello();
    const avatar = 'https://example.invalid/testfahrer.png';
    driver.send({ type: 'create', name: 'Testfahrer', avatar, title: 'Gemischt', private: true, laps: 1, bots: 1, difficulty: 'Rookie',
      ranked: false, recording: true });
    other.send({ type: 'create', name: 'Isoliert', title: 'Feld mit 16', private: false, laps: 1, bots: 15, difficulty: 'Professional', ranked: false });
    const [a, b] = await Promise.all([driver.wait('room', m => !!m.room), other.wait('room', m => !!m.room)]);
    assert.notEqual(a.room?.id, b.room?.id);
    assert.equal(a.room?.members[0].avatar, avatar);
    for (const client of [driver, other]) client.send({ type: 'ready', value: true });
    await Promise.all([driver, other].map(client => client.wait('room', msg => !!msg.room?.ready)));
    for (const client of [driver, other]) client.send({ type: 'start' });
    const [grid, full] = await Promise.all([driver.wait('grid'), other.wait('grid')]);
    assert.equal(full.count, 16);
    assert.deepEqual(grid.avatars, [avatar, null]);
    assert.notEqual(grid.id, full.id);
    driver.send({ type: 'chat', text: 'Nur in diesem Raum' });
    await driver.wait('chat', msg => msg.text === 'Nur in diesem Raum');
    await other.wait('state', msg => msg.clock > 0.3 && msg.cars[15].speed > 0);
    assert.equal(other.messages.some(msg => msg.type === 'chat' && msg.text === 'Nur in diesem Raum'), false);

    driver.ws.send(JSON.stringify({ type: 'input', id: grid.id, seq: 1, controls: { ...controls(), throttle: 9 } }));
    await driver.wait('error', msg => msg.message === 'Ungültige Nachricht.');
    driver.send({ type: 'input', id: full.id, seq: 2, controls: { ...controls(), throttle: 1 } });
    const unchanged = await driver.wait('state', msg => msg.clock > 0.5);
    assert.equal(unchanged.ack, 0);
    assert.equal(unchanged.cars[0].speed, 0);
    assert.ok((await running.health()).rejected >= 1);
    const spectator = peer();
    await spectator.hello();
    assert.ok(a.room);
    spectator.send({ type: 'join', room: a.room.id, name: 'Besucher', watch: true });
    assert.equal((await spectator.wait('grid')).watching, true);
    spectator.send({ type: 'input', id: grid.id, seq: 100, controls: { ...controls(), throttle: 1 } });
    const observation = await spectator.wait('state', msg => msg.clock > 0.8);
    assert.equal(observation.cars[0].speed, 0);
    assert.equal(observation.ack, 0);
    const disconnected = once(driver.ws, 'close');
    driver.ws.close();
    await disconnected;

    const resume = peer();
    assert.equal((await resume.hello(identity.token)).token, identity.token);
    assert.deepEqual(await resume.wait('grid'), grid);
    autoDrive(resume, grid.id);

    const [rankDriver, withdrawing] = [peer(), peer()];
    await Promise.all([rankDriver.hello(), withdrawing.hello()]);
    rankDriver.send({ type: 'create', name: 'Rangpilot', title: 'Rangrennen', private: false, laps: 1, bots: 0,
      difficulty: 'Professional', ranked: true });
    const rankRoom = (await rankDriver.wait('room', msg => !!msg.room)).room;
    assert.ok(rankRoom?.ranked);
    rankDriver.send({ type: 'ready', value: true });
    rankDriver.send({ type: 'start' });
    await rankDriver.wait('error', msg => msg.message.includes('mindestens zwei'));
    withdrawing.send({ type: 'join', room: rankRoom.id, name: 'DNF' });
    await withdrawing.wait('room', msg => msg.room?.id === rankRoom.id);
    withdrawing.send({ type: 'ready', value: true });
    await rankDriver.wait('room', msg => !!msg.room?.members.every(member => member.ready));
    rankDriver.send({ type: 'start' });
    const rankedGrid = await rankDriver.wait('grid');
    await withdrawing.wait('grid');
    withdrawing.send({ type: 'leave' });
    autoDrive(rankDriver, rankedGrid.id);

    const moving = await resume.wait('state', msg => msg.ack > 1 && msg.cars[0].speed > 8);
    assert.ok(moving.cars[1].speed > 0);
    const final = await resume.wait('state', msg => msg.finished, 105_000);
    assert.ok(final.cars[0].best !== null && final.cars[0].finish !== null,
      `Keine vollständige Runde: ${JSON.stringify(final.cars[0])}`);
    assert.equal((await resume.wait('saved')).ok, true);
    assert.equal((await resume.wait('replay')).ok, true);
    const replayURL = `${running.base}/replays/${grid.id}`;
    assert.equal((await fetch(replayURL)).status, 404);
    const replay = await fetch(replayURL, { headers: { Authorization: `Bearer ${identity.token}` } });
    assert.ok(replay.ok);
    const reader = await readReplay(await replay.blob());
    assert.ok(reader.frames > 100 && reader.frame(0).cars[0].name === 'Testfahrer');
    assert.deepEqual(reader.frame(reader.frames - 1).order, final.order);
    const rankedFinal = await rankDriver.wait('state', msg => msg.finished, 30_000);
    assert.ok(rankedFinal.cars[0].finish && rankedFinal.cars[1].finish === null);
    assert.ok((await rankDriver.wait('saved')).ok);
    rankDriver.send({ type: 'ranks', board: 'season' });
    assert.deepEqual((await rankDriver.wait('ranks')).ranks.map(row => [row.name, row.rating]), [['Rangpilot', 1516], ['DNF', 1484]]);
    rankDriver.send({ type: 'profile' });
    assert.equal((await rankDriver.wait('profile')).profile.finishes, 1);
    resume.send({ type: 'ranks', board: 'casual' });
    const ranks = (await resume.wait('ranks')).ranks;
    assert.equal(ranks[0].name, 'Testfahrer');
    assert.equal(ranks[0].avatar, avatar);
    assert.equal(ranks[0].best, final.cars[0].best);
    console.log(`Vollständiges Netzrennen: ${final.clock.toFixed(2)} s, Bestzeit ${ranks[0].best?.toFixed(2)} s`);
    execFileSync(process.execPath, ['server/maintenance.ts', 'backup', saved], { env: { ...process.env, RACE_DATA: live } });
    await running.stop();
    running = await server(live);
    const after = peer();
    assert.equal((await after.hello(identity.token)).token, identity.token);
    after.send({ type: 'ranks', board: 'casual' });
    const persisted = await after.wait('ranks');
    assert.deepEqual(persisted.ranks.find(row => row.name === 'Testfahrer'), ranks[0]);
    await running.stop();
    execFileSync(process.execPath, ['server/maintenance.ts', 'restore', saved], { env: { ...process.env, RACE_DATA: restored } });
    running = await server(restored);
    const restoredPeer = peer();
    assert.equal((await restoredPeer.hello(identity.token)).token, identity.token);
    restoredPeer.send({ type: 'ranks', board: 'casual' });
    assert.deepEqual((await restoredPeer.wait('ranks')).ranks, persisted.ranks);
  } finally {
    for (const client of peers) client.close();
    await running.stop();
    await rm(data, { force: true, recursive: true });
  }
});

test('Administration bleibt ohne Zugangsdaten gesperrt und schützt Wartungsaktionen', { timeout: 15_000 }, async () => {
  const data = await mkdtemp(join(tmpdir(), 'apex-admin-'));
  const secret = randomBytes(32).toString('hex'), file = join(data, 'admin.txt');
  await writeFile(file, secret, { mode: 0o600 });
  let running = await server(data, { ADMIN_SECRET_FILE: file });
  const guest = new TestPeer(running.base);
  const peers = [guest];
  try {
    const url = `${running.base}/admin`;
    assert.equal((await fetch(url)).status, 401);
    const authorization = `Basic ${Buffer.from(`race-admin:${secret}`).toString('base64')}`;
    assert.equal((await fetch(url, { headers: { authorization } })).status, 200);
    const post = (values: Record<string, string>, origin = running.base) => fetch(`${running.base}/admin`, {
      method: 'POST', redirect: 'manual', headers: { authorization, origin }, body: new URLSearchParams(values),
    });
    assert.equal((await post({ action: 'maintenance', value: '1' }, 'https://other.invalid')).status, 403);
    assert.equal((await post({ action: 'maintenance', value: '1' })).status, 303);
    const { token } = await guest.hello();
    guest.send({ type: 'quick', name: 'Gast' });
    await guest.wait('error', msg => msg.message.includes('keine neuen Räume'));
    assert.equal((await running.health()).rooms, 0);
    assert.equal((await post({ action: 'maintenance', value: '0' })).status, 303);
    assert.equal((await post({ action: 'notice', text: 'Wartung beendet' })).status, 303);
    assert.equal((await guest.wait('notice')).text, 'Wartung beendet');
    assert.equal((await post({ action: 'clearChat' })).status, 303);
    await guest.wait('chatCleared');
    guest.send({ type: 'history', channel: 'server' });
    assert.deepEqual((await guest.wait('history')).lines, []);
    guest.send({ type: 'quick', name: 'Gast' });
    const { room } = await guest.wait('room', msg => !!msg.room);
    assert.ok(room);
    const page = await (await fetch(url, { headers: { authorization } })).text();
    const member = /name="member" value="([a-f0-9]{64})"/.exec(page)?.[1];
    assert.ok(member);
    assert.equal((await post({ action: 'ban', room: room.id, member })).status, 303);
    await guest.wait('error', msg => msg.message.includes('gesperrt'));
    await running.stop();
    running = await server(data, { ADMIN_SECRET_FILE: file });
    const blocked = new TestPeer(running.base); peers.push(blocked);
    await once(blocked.ws, 'open');
    blocked.send({ type: 'hello', token, protocol: protocolVersion, simulation: simulationVersion });
    await blocked.wait('error', msg => msg.message.includes('gesperrt'));
    assert.equal((await post({ action: 'unban', member })).status, 303);
    const allowed = new TestPeer(running.base); peers.push(allowed);
    assert.equal((await allowed.hello(token)).token, token);
  } finally {
    for (const peer of peers) peer.close();
    await running.stop();
    await rm(data, { force: true, recursive: true });
  }
});

test('Passworträume, Quick Match, getrennte Zuschauer und Chatverläufe', { timeout: 15_000 }, async () => {
  const data = await mkdtemp(join(tmpdir(), 'apex-rooms-'));
  const running = await server(data);
  const peers = Array.from({ length: 4 }, () => new TestPeer(running.base));
  const [host, driver, viewer, lobby] = peers;
  try {
    await Promise.all(peers.map(peer => peer.hello()));
    const password = 'Test-only 456';
    host.send({ type: 'create', name: 'Host', title: 'Mit Passwort', private: false, password, laps: 1, bots: 0,
      difficulty: 'Professional', ranked: false, teams: 'versus', capacity: 2, contact: false, environment: 'Rain' });
    const { room } = await host.wait('room', msg => !!msg.room);
    assert.ok(room?.locked);
    assert.ok(!JSON.stringify(room).includes(password));
    lobby.send({ type: 'list' });
    assert.ok((await lobby.wait('rooms')).rooms.some(entry => entry.locked));
    lobby.send({ type: 'quick', name: 'Lobby' });
    assert.notEqual((await lobby.wait('room', msg => !!msg.room)).room?.id, room.id);
    lobby.send({ type: 'leave' });
    await lobby.wait('room', msg => !msg.room);

    driver.send({ type: 'join', room: room.id, name: 'Fahrer' });
    await driver.wait('error', msg => msg.message.includes('benötigt ein Passwort'));
    driver.send({ type: 'join', room: room.id, name: 'Fahrer', password: 'Falsches Passwort' });
    await driver.wait('error', msg => msg.message.includes('stimmt nicht'));
    await sleep(1000);
    driver.send({ type: 'join', room: room.id, name: 'Fahrer', password });
    assert.equal((await driver.wait('room', msg => msg.room?.id === room.id)).room?.team, 1);
    host.send({ type: 'chat', channel: 'team', text: 'Nur Team Cyan' });
    await host.wait('chat', msg => msg.channel === 'team');
    driver.send({ type: 'history', channel: 'team' });
    assert.deepEqual((await driver.wait('history')).lines, []);
    for (const peer of [host, driver]) peer.send({ type: 'ready', value: true });
    await host.wait('room', msg => !!msg.room?.members.every(member => member.ready));
    host.send({ type: 'start' });
    const grid = await host.wait('grid');
    assert.equal(grid.count, 2);
    assert.equal(grid.environment, 'Rain');
    assert.equal(grid.contact, false);
    assert.deepEqual(grid.teams, [0, 1]);
    viewer.send({ type: 'join', room: room.id, name: 'Zuschauer', watch: true });
    await viewer.wait('error', msg => msg.message.includes('benötigt ein Passwort'));
    viewer.send({ type: 'join', room: room.id, name: 'Zuschauer', watch: true, password });
    await viewer.wait('grid', msg => msg.watching);
    viewer.send({ type: 'chat', channel: 'spectators', text: 'Nur auf der Tribüne' });
    await viewer.wait('chat', msg => msg.text === 'Nur auf der Tribüne');
    host.send({ type: 'history', channel: 'spectators' });
    await host.wait('error', msg => msg.message.includes('Chatkanal'));
    lobby.send({ type: 'history', channel: 'room' });
    await lobby.wait('error', msg => msg.message.includes('Chatkanal'));
    await sleep(700);
    host.send({ type: 'chat', channel: 'server', text: '<i>Serverweit</i>' });
    const shared = await lobby.wait('chat', msg => msg.channel === 'server');
    assert.equal(shared.text, '<i>Serverweit</i>');
    await sleep(220);
    lobby.send({ type: 'history', channel: 'server' });
    assert.deepEqual((await lobby.wait('history')).lines, [(({ type: _, ...line }) => line)(shared)]);
    assert.ok(!host.messages.some(msg => msg.type === 'chat' && msg.channel === 'spectators'));
    assert.ok(!driver.messages.some(msg => msg.type === 'chat' && msg.channel === 'team'));
  } finally {
    for (const peer of peers) peer.close();
    await running.stop();
    await rm(data, { force: true, recursive: true });
  }
});

test('Rennwochenende wechselt serverseitig von Warm-up und Qualifying zur Startaufstellung', { timeout: 60_000 }, async () => {
  const data = await mkdtemp(join(tmpdir(), 'apex-cup-'));
  const running = await server(data, { WARMUP_SECONDS: '5', SECONDS_PER_LAP: '30', TRAINING_ROOM: '1' });
  const host = new TestPeer(running.base);
  try {
    await host.hello();
    host.send({ type: 'list' });
    assert.ok((await host.wait('rooms')).rooms.some(room => room.format === 'training' && room.players === 0));
    host.send({ type: 'create', name: 'Host', title: 'Wochenende', private: false, laps: 2, bots: 0,
      difficulty: 'Professional', ranked: false, format: 'cup', capacity: 3, fill: true });
    await host.wait('room', msg => !!msg.room);
    host.send({ type: 'ready', value: true });
    host.send({ type: 'start' });
    const warmup = await host.wait('grid', msg => msg.stage === 'warmup');
    assert.equal(warmup.count, 3);
    const qualifying = await host.wait('grid', msg => msg.stage === 'qualifying', 9000);
    assert.notEqual(warmup.id, qualifying.id);
    assert.equal(qualifying.contact, false);
    assert.equal(qualifying.laps, 1);
    const race = await host.wait('grid', msg => msg.stage === 'race', 43_000);
    assert.notEqual(qualifying.id, race.id);
    assert.equal(race.laps, 2);
    assert.equal(race.contact, true);
    assert.ok((await host.wait('state', msg => msg.id === race.id)).countdown > 0);
    host.send({ type: 'ranks', board: 'casual' });
    assert.deepEqual((await host.wait('ranks')).ranks, []);
  } finally {
    host.close();
    await running.stop();
    await rm(data, { force: true, recursive: true });
  }
});
