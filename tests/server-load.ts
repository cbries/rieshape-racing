import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { controls } from '../src/vehicles/car.ts';
import { server, TestPeer } from './server-harness.ts';

const sizes = process.argv.slice(2).map(Number);
const duration = Number(process.env.LOAD_SECONDS ?? 10) * 1000;
if (!Number.isFinite(duration) || duration < 1000 || duration > 86_400_000)
  throw new Error('LOAD_SECONDS muss zwischen 1 und 86400 liegen.');
for (const count of sizes.length ? sizes : [8, 16, 32, 64, 128, 256]) {
  if (!Number.isInteger(count) || count < 2 || count > 256) throw new Error('Erwartet 2–256 Testfahrer.');
  const data = await mkdtemp(join(tmpdir(), 'apex-load-'));
  const running = await server(data);
  const peers: TestPeer[] = [];
  let interval: ReturnType<typeof setInterval> | undefined;
  try {
    for (let begin = 0; begin < count; begin += 16) {
      const members = Array.from({ length: Math.min(16, count - begin) }, () => new TestPeer(running.base));
      peers.push(...members);
      await Promise.all(members.map(peer => peer.hello()));
      const host = members[0];
      host.send({ type: 'create', laps: 8, name: `Fahrer ${begin}`, title: `Rennen ${begin}`,
        bots: members.length === 1 ? 1 : 0, private: false, difficulty: 'Professional', ranked: false });
      const { room } = await host.wait('room', msg => !!msg.room);
      assert.ok(room);
      for (const [i, client] of members.entries()) {
        if (i) client.send({ type: 'join', room: room.id, name: `Fahrer ${begin + i}` });
        client.send({ type: 'ready', value: true });
      }
      await host.wait('room', msg => msg.room?.members.length === members.length && msg.room.members.every(member => member.ready));
      host.send({ type: 'start' });
    }
    const grids = await Promise.all(peers.map(peer => peer.wait('grid')));
    const start = await running.health(), bytes = peers.reduce((sum, peer) => sum + peer.bytes, 0), time = performance.now();
    let seq = 0;
    interval = setInterval(() => {
      seq++;
      for (const [i, peer] of peers.entries()) peer.send({
        type: 'input', id: grids[i].id, seq,
        controls: { ...controls(), throttle: 0.4 + (i % 6) / 12, steer: 0.28 * Math.sin(seq / 70 + i) },
      });
    }, 25);
    await sleep(duration);
    const end = await running.health(), seconds = (performance.now() - time) / 1000;
    const states = await Promise.all(peers.map(peer => peer.wait('state', msg => msg.ack > 10)));
    const tickHz = (end.tick - start.tick) / seconds;
    const snapshotHz = (end.snapshots - start.snapshots) / count / seconds;
    const kibPerClient = (peers.reduce((sum, peer) => sum + peer.bytes, 0) - bytes) / 1024 / count / seconds;
    console.log(JSON.stringify({ clients: count, rooms: end.rooms, seconds: +seconds.toFixed(2), tickHz: +tickHz.toFixed(2),
      snapshotsPerClientHz: +snapshotHz.toFixed(2), rssMiB: +(end.rss / 2 ** 20).toFixed(1),
      kibPerClient: +kibPerClient.toFixed(1), overruns: end.overruns - start.overruns, skipped: end.skipped - start.skipped }));
    assert.ok(states.every((msg, i) => msg.id === grids[i].id));
    assert.equal(end.clients, count);
    assert.ok(tickHz > 90 && snapshotHz > 15, 'Server unterschreitet die Messgrenzen');
  } finally {
    clearInterval(interval);
    for (const client of peers) client.close();
    await running.stop();
    await rm(data, { force: true, recursive: true });
  }
}
