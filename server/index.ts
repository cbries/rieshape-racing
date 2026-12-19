import { createHash, createHmac, randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { Worker } from 'node:worker_threads';
import { WebSocket, WebSocketServer } from 'ws';
import { Race, defaultOptions } from '../src/game/race.ts';
import { stageNames } from '../src/game/rules.ts';
import type { Stage, Team } from '../src/game/rules.ts';
import { maxCars, parseClient, protocolVersion, seasonId, simulationVersion, snapshotCar, socketPath, stateWire, validToken } from '../src/net/protocol.ts';
import type { Channel, ChatLine, ClientMessage, Grid, RoomInfo, RoomRules, ServerMessage, Snapshot } from '../src/net/protocol.ts';
import { replayExtension } from '../src/net/replay.ts';
import { videoEndpoint } from '../src/net/video-format.ts';
import { STEP } from '../src/physics/physics.ts';
import { Track, trackIds, trackVersion } from '../src/track/track.ts';
import { controls } from '../src/vehicles/car.ts';
import type { Controls } from '../src/vehicles/car.ts';
import type { Ban, ResultJob, ResultReply, ResultRow } from './results.ts';
import { makeAdmin } from './admin.ts';
import { ReplayStore } from './replays.ts';
import type { Recording } from './replays.ts';
import { VideoExports } from './videos.ts';

function setting(name: string, fallback: number, min: number, max: number) {
  const result = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(result) || result < min || result > max) throw new Error(`${name}: erwartet ${min}–${max}.`);
  return result;
}
const port = setting('PORT', 8080, 0, 65535);
const host = process.env.HOST ?? '127.0.0.1';
const origin = process.env.PUBLIC_ORIGIN || undefined;
const serverName = process.env.SERVER_NAME?.trim() || 'Rieshape Racing';
if (serverName.length > 48 || /[\u0000-\u001f\u007f]/u.test(serverName)) throw new Error('SERVER_NAME: maximal 48 druckbare Zeichen.');
const season = process.env.RACE_SEASON || String(new Date().getUTCFullYear());
if (!seasonId.test(season)) throw new Error('RACE_SEASON: 1–24 Buchstaben, Ziffern oder Bindestriche.');
if (origin && (!/^https?:\/\//.test(origin) || new URL(origin).origin !== origin))
  throw new Error('PUBLIC_ORIGIN muss eine HTTP(S)-Origin ohne abschließenden Slash sein.');
const data = resolve(process.env.RACE_DATA ?? 'data');
await mkdir(data, { recursive: true, mode: 0o700 });
const replays = new ReplayStore(data, setting('REPLAY_DAYS', 14, 1, 180));
await replays.initialize();
const videos = !origin && process.env.VIDEO_DIR && process.env.VIDEO_ORIGIN ?
  await VideoExports.open(process.env.VIDEO_DIR, process.env.VIDEO_ORIGIN, host, port, process.env.VIDEO_COMPOSE === '1')
    .catch(error => { console.error('Videoexport deaktiviert:', error); return undefined; }) : undefined;
const secretPath = resolve(data, 'session.key');
try { await writeFile(secretPath, randomBytes(32), { flag: 'wx', mode: 0o600 }); }
catch (err) {
  if (!(typeof err === 'object' && err && 'code' in err && err.code === 'EEXIST')) throw err;
}
const secret = await readFile(secretPath);
if (secret.length !== 32) throw new Error('Sitzungsschlüssel ist beschädigt.');
const tracks = new Map(trackIds.map(id => [id, new Track(id)]));
const timeout = 1000 * setting('RECONNECT_SECONDS', 45, 10, 300);
const lapsDeadline = 1000 * setting('SECONDS_PER_LAP', 110, 30, 240);
const snapshotHz = setting('SNAPSHOT_HZ', 20, 20, 30);
if (snapshotHz !== 20 && snapshotHz !== 30) throw new Error('SNAPSHOT_HZ: erwartet 20 oder 30.');
const snapshotInterval = 120 / snapshotHz;
const roomLimit = setting('MAX_ROOMS', 24, 1, 24);
const chatDuration = 60_000 * setting('CHAT_MINUTES', 20, 0, 120);
const warmupSeconds = setting('WARMUP_SECONDS', 15, 5, 120);
const trainingSeconds = setting('TRAINING_SECONDS', 180, 30, 600);
const permanentTraining = setting('TRAINING_ROOM', 0, 0, 1) === 1;
let closing = false, maintenance = false, databaseReady = false, tick = 0, overloadUntil = 0;
const overloaded = () => performance.now() < overloadUntil;
const stats = { snapshots: 0, rejected: 0, skipped: 0, overruns: 0, disconnects: 0, reconnects: 0, bytesOut: 0, bytesIn: 0, faults: 0 };

interface Session {
  key: string; author: string; peer?: Peer; room?: Room; name: string; avatar?: string; ready: boolean; team?: Team;
  disconnected: number; seq: number; ack: number; input: Controls; inputAt: number;
}
interface Peer {
  socket: WebSocket; session?: Session; alive: boolean;
  connected: number; window: number; messages: number; chatAt: number; blocked: number; rankPending: boolean;
  passwordAt: number; checkingPassword: boolean; historyAt: number; pingAt: number; rtt?: number;
}
interface Room extends RoomRules {
  id: string; title: string; private: boolean; ranked: boolean; laps: number; bots: number; difficulty: RoomInfo['difficulty']; recording: boolean;
  lock?: { salt: Buffer; digest: Buffer };
  host?: Session; permanent?: boolean; members: Session[]; spectators: Set<Session>; chat: ChatLine[];
  teamChat: [ChatLine[], ChatLine[]]; phase: RoomInfo['phase']; game?: {
    id: string; race: Race; drivers: Session[]; deadline: number; snapshot: number; final?: Omit<Snapshot, 'ack'>; saved?: boolean;
    seconds: Float64Array; metres: Float64Array; duration: number;
    stage: Stage; teams?: Team[];
    replay?: Recording; replayReady?: boolean;
  };
}
const peers = new Set<Peer>(), sessions = new Map<string, Session>(), rooms = new Map<string, Room>();
function connectedPlayers() {
  let count = 0;
  for (const peer of peers) if (peer.session) count++;
  return count;
}
const defaultRules: RoomRules = { track: 'ridge', format: 'sprint', capacity: maxCars, fill: false, environment: 'Clear', contact: true, teams: 'none' };
if (permanentTraining) rooms.set('0000000001', {
  ...defaultRules, format: 'training', contact: false, id: '0000000001', title: 'Freies Training', private: false,
  ranked: false, laps: 1, bots: 0, difficulty: 'Professional', recording: false, members: [], spectators: new Set(),
  phase: 'lobby', chat: [], teamChat: [[], []], permanent: true,
});
const bans = new Map<string, Ban>(), pendingBans = new Map<string, (ok: boolean) => void>();
const globalChat: ChatLine[] = [];
const ranksQueue: Peer[] = [], saving = new Map<string, Room>();
const recordingTail = new Set<Promise<void>>();
const passwordDigest = (password: string, salt: Buffer) => new Promise<Buffer>((resolve, reject) => {
  scrypt(password, salt, 32, (error, digest) => error ? reject(error) : resolve(digest));
});
let passwordJobs = 0;
async function passwordWork(peer: Peer, work: () => Promise<void>) {
  const now = performance.now();
  if (peer.checkingPassword || now - peer.passwordAt < 1000 || passwordJobs >= 4) {
    error(peer, 'Passwortprüfung ausgelastet. Bitte warte einen Moment.');
    return;
  }
  peer.passwordAt = now; peer.checkingPassword = true; passwordJobs++;
  try { await work(); }
  catch (err) {
    console.error('Raum-Passwortprüfung:', err);
    error(peer, 'Passwortprüfung ist momentan nicht verfügbar.');
  } finally { peer.checkingPassword = false; passwordJobs--; }
}
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const sign = (id: string) => createHmac('sha256', secret).update(id).digest('hex').slice(0, 32);
function validIssuedToken(token: string) {
  return timingSafeEqual(Buffer.from(token.slice(32), 'hex'), Buffer.from(sign(token.slice(0, 32)), 'hex'));
}
const issue = () => { const id = randomBytes(16).toString('hex'); return id + sign(id); };
function send(peer: Peer | undefined, message: ServerMessage, wire?: string) {
  if (!peer || peer.socket.readyState !== WebSocket.OPEN) return;
  if (peer.socket.bufferedAmount > 128 * 1024) {
    if (message.type !== 'state' || ++peer.blocked > 60) peer.socket.close(1013, 'Sendepuffer voll');
    stats.skipped++;
    return;
  }
  peer.blocked = 0;
  const serialized = wire ?? JSON.stringify(message);
  peer.socket.send(serialized);
  stats.bytesOut += Buffer.byteLength(serialized);
  if (message.type === 'state') stats.snapshots++;
}
function roomInfo(room: Room): RoomInfo {
  return { id: room.id, title: room.title, players: room.members.length, phase: room.phase, laps: room.laps,
    track: room.track, revision: trackVersion(room.track),
    bots: room.bots, difficulty: room.difficulty, ranked: room.ranked, spectators: room.spectators.size,
    recording: room.recording, locked: !!room.lock, format: room.format, capacity: room.capacity, fill: room.fill,
    environment: room.environment, contact: room.contact, teams: room.teams, stage: room.game?.stage };
}
const audience = (room: Room) => [...room.members, ...room.spectators];
const watching = (room: Room, member: Session) => room.spectators.has(member) || room.format === 'showcase' && room.phase !== 'lobby';
function broadcast(room: Room) {
  const info = roomInfo(room);
  const members = room.members.map(value => ({ name: value.name, avatar: value.avatar, team: value.team, ready: value.ready, connected: !!value.peer }));
  for (const member of audience(room)) send(member.peer, { type: 'room', room: {
    ...info, host: member === room.host, ready: member.ready, members, watching: watching(room, member), team: member.team,
  } });
}
function canChat(member: Session, channel: Channel) {
  if (channel === 'server') return true;
  if (channel === 'lobby') return !member.room;
  if (!member.room) return false;
  if (channel === 'team') return member.team !== undefined;
  return channel === 'room' || watching(member.room, member);
}
function chatHistory(channel: Channel, room: Room | undefined, team?: Team) {
  if (channel === 'team') return team === undefined ? undefined : room?.teamChat[team];
  return channel === 'server' || channel === 'lobby' ? globalChat : room?.chat;
}
function chat(room: Room | undefined, name: string, text: string, channel: Channel = 'room', author: string | null = null, team?: Team) {
  const line: ChatLine = { channel, author, name, text, time: Date.now() };
  const log = chatHistory(channel, room, team);
  if (log && chatDuration) {
    log.push(line);
    if (log.length > 80) log.shift();
  }
  const msg: ServerMessage = { type: 'chat', ...line };
  const wire = JSON.stringify(msg);
  if (room && (channel === 'room' || channel === 'spectators' || channel === 'team')) {
    for (const member of audience(room)) if (canChat(member, channel) && (channel !== 'team' || team === member.team)) send(member.peer, msg, wire);
  } else {
    for (const peer of peers) if (peer.session && canChat(peer.session, channel)) send(peer, msg, wire);
  }
}
function clearRoom(room: Room) {
  for (const member of audience(room)) {
    member.room = undefined; member.ready = false; member.input = controls(); member.inputAt = 0; member.team = undefined;
    send(member.peer, { type: 'room', room: null });
  }
  if (room.phase === 'race' && room.game?.replay)
    persistReplay(room.game.replay.cancel());
  if (!room.permanent) rooms.delete(room.id);
  else {
    room.members.length = room.chat.length = 0;
    room.spectators.clear(); room.host = room.game = undefined; room.phase = 'lobby';
  }
}
function persistReplay(promise: Promise<void>) {
  const task = promise.catch(err => console.error('Replay-Dateiverarbeitung:', err));
  recordingTail.add(task);
  void task.then(() => recordingTail.delete(task));
}
function leave(session: Session) {
  const room = session.room;
  session.input = controls(); session.inputAt = 0; session.ready = false; session.team = undefined;
  if (!room) { send(session.peer, { type: 'room', room: null }); return; }
  const game = room.game, slot = game?.drivers.indexOf(session) ?? -1;
  if (game && room.phase === 'race' && slot >= 0 && !Number.isFinite(game.race.cars[slot].finish)) game.race.withdraw(slot);
  room.spectators.delete(session);
  room.members = room.members.filter(member => member !== session);
  session.room = undefined;
  if (!room.members.length) {
    if (game && room.phase === 'race') game.race.finalize();
    else clearRoom(room);
  } else {
    if (room.host === session) room.host = room.members[0];
    broadcast(room);
  }
  send(session.peer, { type: 'room', room: null });
}
function grid(room: Room, session: Session) {
  const game = room.game;
  if (!game) return;
  const observer = watching(room, session), slot = observer ? 0 : game.drivers.indexOf(session);
  if (slot < 0) return;
  send(session.peer, { ...makeGrid(game, slot, observer),
    avatars: game.race.cars.map((_, i) => game.drivers[i]?.avatar ?? null) });
  if (game.final) sendState(session.peer, game.final, stateWire(game.final), observer ? 0 : session.ack);
  if (game.saved !== undefined) send(session.peer, { type: 'saved', id: game.id, ok: game.saved });
  if (game.replayReady !== undefined) send(session.peer, { type: 'replay', id: game.id, ok: game.replayReady });
}
function makeGrid(game: NonNullable<Room['game']>, slot = 0, watching = false): Grid {
  return { type: 'grid', id: game.id, slot, count: game.race.cars.length,
    track: game.race.track.id, revision: trackVersion(game.race.track.id),
    laps: game.race.options.laps, seed: game.race.options.seed, watching, stage: game.stage,
    environment: game.race.options.environment, contact: game.race.options.contact, teams: game.teams };
}
function sendState(peer: Peer | undefined, state: Omit<Snapshot, 'ack'>, wire: string, ack: number) {
  send(peer, { ...state, ack }, `${wire},"ack":${ack}}`);
}
function error(peer: Peer, message: string) {
  send(peer, { type: 'error', message });
}
function createRoom(peer: Peer, session: Session, options: Omit<Extract<ClientMessage, { type: 'create' }>, 'type' | 'name' | 'password'>,
  lock?: Room['lock']) {
  if (session.peer !== peer || session.room) return;
  if (closing || maintenance || overloaded() || rooms.size >= roomLimit) return error(peer, 'Der Server nimmt derzeit keine neuen Räume an.');
  const format = options.format ?? defaultRules.format, capacity = options.capacity ?? maxCars, teams = options.teams ?? 'none';
  if (options.ranked && (options.bots || options.private || lock || options.fill || teams !== 'none' ||
      format === 'showcase' || format === 'training')) return error(peer, 'Rangrennen sind öffentliche Einzelwertungen ohne Passwort oder KI.');
  if (options.bots >= capacity || format === 'showcase' && (options.bots < 2 || teams !== 'none') ||
      teams === 'coop' && !options.bots && !options.fill || format === 'training' && teams !== 'none')
    return error(peer, 'Feldgröße, KI oder Teamregeln passen nicht zum Rennformat.');
  let id: string;
  do { id = randomBytes(5).toString('hex').toUpperCase(); } while (rooms.has(id));
  const room: Room = { ...options, track: options.track ?? defaultRules.track, format, capacity, teams, lock, fill: options.fill ?? false,
    environment: options.environment ?? 'Clear', contact: options.contact ?? true, recording: options.recording ?? false, id, host: session,
    members: [], spectators: new Set(), chat: [], teamChat: [[], []], phase: 'lobby' };
  rooms.set(id, room); join(room, session, session.name);
}
const openSlot = (room: Room) => room.phase === 'lobby' &&
  room.members.length + room.bots < room.capacity && (room.format !== 'showcase' || !room.members.length);
function join(room: Room, player: Session, name: string) {
  player.name = name; player.room = room;
  player.team = room.teams === 'none' ? undefined : room.teams === 'coop' ||
    room.members.filter(member => member.team === 0).length <= room.members.filter(member => member.team === 1).length ? 0 : 1;
  room.host ??= player; room.members.push(player);
  broadcast(room); chat(room, 'Rennleitung', `${name} ist beigetreten.`);
}
function enterRoom(target: Room, session: Session, peer: Peer, name: string, watch: boolean) {
  if (session.peer !== peer || session.room) return;
  if (rooms.get(target.id) !== target) return error(peer, 'Raum nicht verfügbar.');
  if (watch) {
    if (!target.game || target.phase === 'lobby' || target.spectators.size >= maxCars)
      return error(peer, 'Keine Übertragung verfügbar oder Zuschauerplätze voll.');
    target.spectators.add(session); session.room = target; session.name = name;
    broadcast(target); grid(target, session);
    return;
  }
  if (!openSlot(target)) return error(peer, 'Raum nicht verfügbar oder voll.');
  join(target, session, name);
}
function beginStage(room: Room, stage: Stage, time: number, startingOrder = room.members) {
  const track = tracks.get(room.track);
  if (!track) throw new Error(`Rennstrecke nicht verfügbar: ${room.track}`);
  const drivers = room.format === 'showcase' ? [] : [...startingOrder];
  const count = room.fill ? room.capacity - Number(room.format === 'showcase') : drivers.length + room.bots;
  const teams: Team[] | undefined = room.teams === 'none' ? undefined : Array.from({ length: count },
    (_, slot) => drivers[slot]?.team ?? (room.teams === 'coop' ? 1 : slot % 2 === 0 ? 0 : 1));
  const timed = stage === 'training' || stage === 'warmup';
  const laps = stage === 'qualifying' ? 1 : room.laps;
  const countdown = stage === 'race' ? 4 : 1, race = new Race(track, { ...defaultOptions,
    mode: timed ? 'practice' : 'race', opponents: count - 1, laps, difficulty: room.difficulty,
    environment: room.environment, contact: room.contact && stage !== 'qualifying', qualify: stage === 'qualifying',
    seed: randomInt(2 ** 31 - 1) }, countdown);
  const ring = room.track === 'nordschleife';
  const lapBudget = ring ? Math.max(1_200_000, 12 * lapsDeadline) : lapsDeadline;
  const duration = stage === 'warmup' ? 1000 * (countdown + warmupSeconds) : stage === 'training'
    ? 1000 * countdown + (ring ? Math.max(lapBudget, 10_000 * trainingSeconds) : 1000 * trainingSeconds)
    : 10_000 + laps * lapBudget;
  room.phase = 'race';
  room.game = { id: randomUUID(), race, drivers, stage, teams, duration, deadline: time + duration, snapshot: 0,
    seconds: new Float64Array(drivers.length), metres: new Float64Array(drivers.length) };
  for (const [slot, member] of drivers.entries()) race.cars[slot].name = member.name;
  for (const member of room.members) { member.inputAt = 0; member.input = controls(); member.ready = false; }
  broadcast(room);
  for (const member of audience(room)) grid(room, member);
  chat(room, 'Rennleitung', `${stageNames[stage]} startet.`);
}
function handle(peer: Peer, input: unknown) {
  const msg = parseClient(input);
  if (!msg) {
    stats.rejected++;
    error(peer, 'Ungültige Nachricht.');
    return;
  }
  const time = performance.now(), session = peer.session;
  if (msg.type === 'hello') {
    if (session) return error(peer, 'Verbindung bereits angemeldet.');
    if (msg.protocol !== protocolVersion || msg.simulation !== simulationVersion) {
      error(peer, 'Spielversion stimmt nicht mit dem Server überein.');
      peer.socket.close(1008, 'Version');
      return;
    }
    const token = msg.token && validIssuedToken(msg.token) ? msg.token : issue(), key = hash(token);
    const known = sessions.get(key);
    if (!databaseReady || bans.has(key) || !known && sessions.size >= 2048) {
      error(peer, bans.has(key) ? 'Dieses Gastprofil ist auf dem Server gesperrt.' : 'Der Server nimmt derzeit keine neuen Sitzungen an.');
      peer.socket.close(bans.has(key) ? 1008 : 1013, 'Sitzung abgelehnt');
      return;
    }
    if (known?.peer) { error(peer, 'Sitzung noch verbunden. Warte auf die Freigabe.'); peer.socket.close(4009, 'Sitzung aktiv'); return; }
    const member: Session = known ?? { key, author: sign(`chat:${key}`), name: '', ready: false, disconnected: 0, seq: 0, ack: 0,
      input: controls(), inputAt: 0 };
    member.peer = peer; peer.session = member; member.disconnected = 0;
    sessions.set(member.key, member);
    send(peer, { type: 'welcome', token, seq: member.seq, snapshotHz: 120 / snapshotInterval });
    if (member.room) {
      stats.reconnects++;
      broadcast(member.room);
      if (member.room.phase !== 'lobby') grid(member.room, member);
      chat(member.room, 'Rennleitung', `${member.name} ist wieder verbunden.`);
    } else send(peer, { type: 'room', room: null });
    return;
  }
  if (!session) { peer.socket.close(1008, 'Handshake erforderlich'); return; }
  const room = session.room;
  switch (msg.type) {
    case 'list':
      send(peer, { type: 'rooms', server: serverName, online: connectedPlayers(),
        rooms: [...rooms.values()].filter(r => !r.private).map(roomInfo) });
      break;
    case 'ping': send(peer, { type: 'pong', time: msg.time, online: connectedPlayers() }); break;
    case 'ranks': case 'profile':
      if (!databaseReady || ranksQueue.length >= 32) return error(peer, 'Rangliste oder Profil derzeit nicht verfügbar.');
      if (peer.rankPending) return error(peer, 'Die vorherige Abfrage läuft noch.');
      ranksQueue.push(peer); peer.rankPending = true;
      const job: ResultJob = msg.type === 'ranks' ? { ...msg, season } : { ...msg, player: session.key };
      database.postMessage(job);
      break;
    case 'create': {
      if (room) return error(peer, 'Verlasse zuerst den aktuellen Raum.');
      const { password, name, avatar, type: _, ...options } = msg;
      const create = (lock?: Room['lock']) => {
        if (session.room || session.peer !== peer) return;
        session.name = name; session.avatar = avatar; createRoom(peer, session, options, lock);
      };
      if (password) void passwordWork(peer, async () => {
        const salt = randomBytes(16), digest = await passwordDigest(password, salt);
        create({ salt, digest });
      });
      else create();
      break;
    }
    case 'quick': {
      if (room) return error(peer, 'Verlasse zuerst den aktuellen Raum.');
      const target = [...rooms.values()].find(r => r.format === 'sprint' && r.teams === 'none' && !r.private && !r.lock && !r.ranked && openSlot(r));
      session.avatar = msg.avatar;
      if (target) join(target, session, msg.name);
      else {
        session.name = msg.name;
        createRoom(peer, session, { title: 'Schnelles Rennen', private: false, laps: 1, bots: 3, difficulty: 'Professional', ranked: false });
      }
      break;
    }
    case 'join': {
      if (room?.id === msg.room) { broadcast(room); return; }
      if (room) return error(peer, 'Verlasse zuerst den aktuellen Raum.');
      const target = rooms.get(msg.room);
      if (!target) return error(peer, 'Raum nicht verfügbar.');
      const { lock } = target, { password } = msg;
      const enter = () => {
        if (session.room || session.peer !== peer) return;
        session.avatar = msg.avatar;
        enterRoom(target, session, peer, msg.name, !!msg.watch);
      };
      if (!lock) enter();
      else if (!password) return error(peer, 'Dieser Raum benötigt ein Passwort.');
      else void passwordWork(peer, async () => {
        if (timingSafeEqual(lock.digest, await passwordDigest(password, lock.salt))) enter();
        else error(peer, 'Raum-Passwort stimmt nicht.');
      });
      break;
    }
    case 'leave': leave(session); break;
    case 'ready':
      if (!room || room.phase === 'race' || room.spectators.has(session)) return error(peer, 'Nur Fahrer in der Lobby können sich bereit melden.');
      session.ready = msg.value; broadcast(room);
      break;
    case 'start': {
      if (!room || room.host !== session || room.phase === 'race') return error(peer, 'Nur die Raumleitung kann starten.');
      if (closing || maintenance || overloaded() || saving.size >= roomLimit || !databaseReady) return error(peer, 'Server derzeit nicht startbereit.');
      if (room.format !== 'training' && room.members.length + room.bots < 2 && !room.fill)
        return error(peer, 'Es werden mindestens zwei Fahrzeuge benötigt.');
      if (room.teams === 'coop' && !room.bots && room.members.length >= room.capacity ||
          room.teams === 'versus' && !room.members.some(member => member.team === 0) ||
          room.teams === 'versus' && !room.members.some(member => member.team === 1))
        return error(peer, 'Beide Teams benötigen mindestens ein Fahrzeug; Teamduelle brauchen Fahrer in beiden Teams.');
      if (room.members.some(member => !member.ready || !member.peer)) return error(peer, 'Noch nicht alle Fahrer sind bereit.');
      beginStage(room, room.format === 'cup' ? 'warmup' : room.format === 'training' ? 'training' : 'race', time);
      break;
    }
    case 'input':
      if (room?.phase === 'race' && !watching(room, session) && msg.id === room.game?.id && msg.seq > session.seq) {
        session.seq = msg.seq; session.input = msg.controls; session.inputAt = time;
      }
      break;
    case 'chat': {
      const channel = msg.channel ?? 'room';
      if (!canChat(session, channel)) return error(peer, 'Chatkanal nicht verfügbar.');
      if (time - peer.chatAt < 700) return error(peer, 'Bitte warte kurz vor der nächsten Nachricht.');
      if (!room && msg.name) session.name = msg.name;
      if (!session.name) return error(peer, 'Gib zuerst einen Fahrernamen ein.');
      peer.chatAt = time; chat(room, session.name, msg.text, channel, session.author, session.team);
      break;
    }
    case 'history': {
      if (!canChat(session, msg.channel)) return error(peer, 'Chatkanal nicht verfügbar.');
      if (time - peer.historyAt < 200) return error(peer, 'Bitte warte kurz vor der nächsten Verlaufsabfrage.');
      peer.historyAt = time;
      const cutoff = Date.now() - chatDuration;
      send(peer, { type: 'history', channel: msg.channel,
        lines: (chatHistory(msg.channel, room, session.team) ?? []).filter(line => line.channel === msg.channel && line.time > cutoff).slice(-40) });
      break;
    }
  }
}

const assets = resolve('dist');
const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.hdr': 'application/octet-stream', '.png': 'image/png' };
const lag = monitorEventLoopDelay({ resolution: 10 });
lag.enable();
let tickMs = 0, cpu = 0, bytesPerSecond = 0, lastCpu = process.cpuUsage(), lastMeasure = performance.now(), lastBytes = 0;
const metrics = () => ({ protocol: protocolVersion, simulation: simulationVersion, rooms: rooms.size, clients: peers.size,
  activeRaces: [...rooms.values()].filter(room => room.phase === 'race').length, videoExport: videos?.busy ?? false,
  maintenance, overloaded: overloaded(),
  tick, uptime: Math.round(process.uptime()), rss: process.memoryUsage.rss(), ...stats });
const adminMetrics = () => {
  const rtts = [...peers].flatMap(peer => peer.rtt === undefined ? [] : [peer.rtt]).sort((a, b) => a - b);
  const percentile = (p: number) => rtts[Math.ceil(rtts.length * p) - 1] ?? 0;
  return { ...metrics(), tickMs: +tickMs.toFixed(2), cpuPercentOfOneCore: cpu, bytesPerSecond,
    lagP99Ms: +(lag.percentile(99) / 1e6).toFixed(2), meanRttMs: Math.round(rtts.reduce((a, b) => a + b, 0) / (rtts.length || 1)),
    rttP95Ms: percentile(0.95), rttP99Ms: percentile(0.99) };
};
async function setBan(member: string, name: string | null) {
  if (!databaseReady || pendingBans.size >= 32 || pendingBans.has(member)) return false;
  const ok = await new Promise<boolean>(resolve => {
    pendingBans.set(member, resolve);
    database.postMessage({ type: 'ban', key: member, member, name } satisfies ResultJob);
  });
  if (!ok) return false;
  if (name === null) bans.delete(member);
  else {
    bans.set(member, { player: member, name });
    const target = sessions.get(member);
    if (target) {
      leave(target);
      if (target.peer) { error(target.peer, 'Dieses Gastprofil ist auf dem Server gesperrt.'); target.peer.socket.close(1008, 'Gast gesperrt'); }
      sessions.delete(member);
    }
  }
  return true;
}
const admin = await makeAdmin(host, origin, () => ({
  metrics: adminMetrics(), maintenance, bans: [...bans.values()],
  rooms: [...rooms.values()].map(room => ({
    id: room.id, title: room.title, phase: room.phase, members: audience(room).map(({ key, name, peer }) => ({ key, name, connected: !!peer })),
  })),
}), async action => {
  if (action.type === 'maintenance') { maintenance = action.value; return true; }
  if (action.type === 'notice') {
    for (const peer of peers) if (peer.session) send(peer, { type: 'notice', text: action.text });
    chat(undefined, 'Rennleitung', action.text, 'server');
    return true;
  }
  if (action.type === 'clearChat') {
    globalChat.length = 0;
    for (const room of rooms.values()) room.chat.length = room.teamChat[0].length = room.teamChat[1].length = 0;
    for (const peer of peers) if (peer.session) send(peer, { type: 'chatCleared' });
    return true;
  }
  if (action.type === 'unban') return bans.has(action.member) ? await setBan(action.member, null) || 'unavailable' : false;
  const room = rooms.get(action.room);
  if (!room) return false;
  const targets = action.type === 'close' ? audience(room) : audience(room).filter(member => member.key === action.member);
  if (action.type === 'ban') return targets.length ? await setBan(action.member, targets[0].name) || 'unavailable' : false;
  if (action.type === 'close') clearRoom(room);
  for (const member of targets) {
    if (action.type !== 'close') leave(member);
    if (member.peer) error(member.peer, action.type === 'close' ? 'Rennraum wurde geschlossen.' : 'Du wurdest aus dem Raum entfernt.');
  }
  return targets.length > 0;
});
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    if (path === '/admin') { await admin(req, res); return; }
    if (videos && path === videoEndpoint && !closing) { await videos.export(req, res); return; }
    if (videos && path.startsWith('/videos/')) { await videos.download(req, res, path.slice('/videos/'.length)); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return; }
    if (path === '/healthz') {
      res.writeHead(closing || !databaseReady ? 503 : 200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        .end(JSON.stringify(metrics()));
      return;
    }
    const replay = /^\/replays\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.exec(path);
    if (replay) {
      const token = req.headers.authorization?.replace(/^Bearer /, '');
      const game = token && validToken.test(token) && validIssuedToken(token) ? sessions.get(hash(token))?.room?.game : undefined;
      if (!game || game.id !== replay[1] || !game.replayReady) { res.writeHead(404).end(); return; }
      if (downloads >= 8) { res.writeHead(503, { 'Retry-After': '3' }).end(); return; }
      const file = replays.path(game.id), info = await stat(file);
      res.writeHead(200, {
        'Content-Type': 'application/gzip', 'Content-Length': info.size, 'Cache-Control': 'private, no-store',
        'Content-Disposition': `attachment; filename="${game.id}${replayExtension}"`,
      });
      if (req.method === 'HEAD') res.end();
      else {
        downloads++;
        const stream = createReadStream(file);
        res.once('close', () => { downloads--; stream.destroy(); });
        stream.on('error', err => { console.error('Replay konnte nicht gelesen werden:', err); res.destroy(err); }).pipe(res);
      }
      return;
    }
    const file = resolve(assets, `.${path === '/' ? '/index.html' : path}`);
    if (!file.startsWith(`${assets}${sep}`) || !mime[extname(file)]) { res.writeHead(404).end(); return; }
    const info = await stat(file);
    if (!info.isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': mime[extname(file)], 'Content-Length': info.size,
      'Cache-Control': /^\/assets\/index-[\w-]+\.(js|css)$/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache' });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).on('error', err => { console.error('Asset konnte nicht gelesen werden:', err); res.destroy(err); }).pipe(res);
  } catch (err) {
    if (err instanceof URIError) res.writeHead(400).end();
    else if (typeof err === 'object' && err && 'code' in err && err.code === 'ENOENT') res.writeHead(404).end();
    else { console.error('HTTP-Fehler:', err); res.writeHead(500).end(); }
  }
});
let downloads = 0;
const ws = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: false });
server.on('upgrade', (req, socket, head) => {
  const allowed = origin ? req.headers.origin === origin : req.headers.origin === `http://${req.headers.host}`;
  if (req.url !== socketPath || !allowed || closing || peers.size >= 256) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  ws.handleUpgrade(req, socket, head, client => ws.emit('connection', client));
});
ws.on('connection', socket => {
  const now = performance.now();
  const peer: Peer = { socket, alive: true, connected: now, window: now, messages: 0, chatAt: -Infinity,
    blocked: 0, rankPending: false, passwordAt: -Infinity, checkingPassword: false, historyAt: -Infinity, pingAt: 0 };
  peers.add(peer);
  socket.on('error', err => console.warn('WebSocket-Verbindung:', err.message));
  socket.on('pong', payload => {
    if (payload.length !== 8 || payload.readDoubleLE() !== peer.pingAt) return;
    peer.alive = true;
    peer.rtt = Math.round(performance.now() - peer.pingAt);
  });
  socket.on('close', () => {
    peers.delete(peer);
    stats.disconnects++;
    const member = peer.session;
    if (member?.peer !== peer) return;
    member.peer = undefined; member.disconnected = performance.now(); member.inputAt = 0; member.input = controls();
    if (member.room) {
      broadcast(member.room);
      chat(member.room, 'Rennleitung', `${member.name} hat die Verbindung verloren.`);
    }
  });
  socket.on('message', (raw, binary) => {
    stats.bytesIn += Array.isArray(raw) ? raw.reduce((size, chunk) => size + chunk.length, 0) : raw.byteLength;
    const time = performance.now();
    if (time - peer.window >= 1000) { peer.messages = 0; peer.window = time; }
    if (binary || ++peer.messages > 100) { stats.rejected++; socket.close(1008, 'Nachrichtenlimit'); return; }
    let value: unknown;
    try { value = JSON.parse(raw.toString()); }
    catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
      stats.rejected++; return error(peer, 'Ungültiges JSON.');
    }
    handle(peer, value);
  });
});

// Attach listeners before yielding: the worker sends its initial ban list only once.
const database = new Worker(new URL('./results.ts', import.meta.url), { workerData: resolve(data, 'races.sqlite') });
database.on('message', (reply: ResultReply) => {
  if (reply.type === 'ready') {
    for (const ban of reply.bans) bans.set(ban.player, ban);
    databaseReady = true;
  } else if (reply.type === 'ban') {
    const pending = pendingBans.get(reply.key);
    pendingBans.delete(reply.key);
    pending?.(reply.ok);
  }
  else if (reply.type === 'ranks' || reply.type === 'profile' || reply.type === 'error' && !reply.id) {
    const peer = ranksQueue.shift();
    if (!peer) return;
    peer.rankPending = false;
    if (reply.type !== 'error') send(peer, reply);
    else error(peer, 'Rangliste oder Profil konnte nicht geladen werden.');
  } else if (reply.id) {
    const room = saving.get(reply.id); saving.delete(reply.id);
    if (room) announceSaved(room, reply.id, reply.type === 'saved');
  }
});
database.on('error', err => { databaseReady = false; console.error('Datenbank-Worker:', err); });
database.on('exit', code => {
  databaseReady = false;
  for (const resolve of pendingBans.values()) resolve(false);
  pendingBans.clear();
  if (!closing) {
    console.error(`Datenbank-Worker beendet (${code}).`);
    for (const [id, room] of saving) announceSaved(room, id, false);
    saving.clear();
    for (const peer of ranksQueue.splice(0)) { peer.rankPending = false; error(peer, 'Datenbank nicht verfügbar.'); }
  }
});
function announceSaved(room: Room, id: string, ok: boolean) {
  if (room.game?.id !== id) return;
  room.game.saved = ok;
  for (const member of audience(room)) send(member.peer, { type: 'saved', id, ok });
  chat(room, 'Rennleitung', ok ? 'Rennergebnis gespeichert.' : 'Rennergebnis nicht gespeichert.');
}
function finish(room: Room) {
  const game = room.game;
  if (!game) return;
  room.phase = 'results'; broadcast(room);
  if (game.replay) persistReplay(game.replay.finish().catch(err => {
    console.error('Replay-Abschluss:', err);
    return false;
  }).then(ok => {
    game.replayReady = ok;
    if (room.game === game) for (const member of audience(room)) send(member.peer, { type: 'replay', id: game.id, ok });
  }));
  if (!room.members.length) clearRoom(room);
  if (game.stage === 'training' || !game.drivers.length) return;
  if (!databaseReady) { announceSaved(room, game.id, false); return; }
  const rows: ResultRow[] = game.drivers.map((member, slot) => {
    const car = game.race.cars[slot];
    const placed = Number.isFinite(car.finish);
    return { player: member.key, name: car.name, avatar: member.avatar, place: game.race.order.indexOf(car) + 1,
      best: placed && Number.isFinite(car.best) ? car.best : null, time: placed ? car.finish : null,
      seconds: placed ? car.finish : game.seconds[slot], metres: game.metres[slot] };
  });
  saving.set(game.id, room);
  const job: ResultJob = { type: 'save', id: game.id, track: room.track, rows, season: room.ranked ? season : null };
  database.postMessage(job);
}
const inputs = new Map<number, Controls>();
const stale: Controls = { ...controls(), brake: 0.6 };
const neutral = controls();
let last = performance.now(), budget = 0;
const loop = setInterval(() => {
  const now = performance.now(), elapsed = now - last; last = now;
  if (elapsed > STEP * 1000 * 8) { stats.overruns++; overloadUntil = now + 2000; }
  budget = Math.min(budget + elapsed / 1000, STEP * 8);
  while (budget + 1e-8 >= STEP) {
    tick++; budget -= STEP;
    for (const room of rooms.values()) {
      const game = room.game;
      if (room.phase !== 'race' || !game) continue;
      inputs.clear();
      for (let slot = 0; slot < game.drivers.length; slot++) {
        const member = game.drivers[slot];
        if (member.peer && member.room === room && now - member.inputAt < 400) {
          inputs.set(slot, member.input); member.ack = member.seq;
        } else inputs.set(slot, game.race.cars[slot].speed > 1 ? stale : neutral);
      }
      if (now >= game.deadline) game.race.finalize();
      else {
        if (game.race.countdown === 0) for (const [slot, member] of game.drivers.entries()) {
          const car = game.race.cars[slot];
          if (member.room === room && !Number.isFinite(car.finish)) {
            game.seconds[slot] += STEP;
            game.metres[slot] += Math.hypot(car.vx, car.vz) * STEP;
          }
        }
        try { game.race.step(undefined, inputs); }
        catch (err) {
          stats.faults++;
          console.error(`Simulation in Raum ${room.id} abgebrochen:`, err);
          for (const member of audience(room)) if (member.peer) error(member.peer, 'Rennen wegen eines Simulationsfehlers abgebrochen.');
          clearRoom(room);
          continue;
        }
        if (game.stage === 'race' && game.race.order.some(car => Number.isFinite(car.finish)))
          game.deadline = Math.min(game.deadline, now + (room.track === 'nordschleife' ? 360_000 : 45_000));
      }
    }
  }
  for (const room of rooms.values()) {
    const game = room.game;
    if (room.phase !== 'race' || !game || tick <= game.snapshot || !game.race.finished && tick - game.snapshot < snapshotInterval) continue;
    game.snapshot = tick;
    const { race } = game;
    if (race.finished && (game.stage === 'warmup' || game.stage === 'qualifying')) {
      if (room.members.length + room.bots < 2 && !room.fill || !room.members.length) {
        for (const member of audience(room)) if (member.peer) error(member.peer, 'Rennwochenende wegen zu kleiner Startaufstellung beendet.');
        clearRoom(room);
        continue;
      }
      const lineup = game.stage === 'qualifying' ? race.order.flatMap(car => {
        const driver = game.drivers[car.id];
        return driver?.room === room ? [driver] : [];
      }) : room.members;
      beginStage(room, game.stage === 'warmup' ? 'qualifying' : 'race', now, lineup);
      continue;
    }
    const payload: Omit<Snapshot, 'ack'> = { type: 'state', id: game.id, tick, countdown: race.countdown, clock: race.clock,
      finished: race.finished, cars: race.cars.map(snapshotCar), order: race.order.map(car => car.id),
      gaps: game.stage === 'race' ? race.order.map(car => {
        const gap = race.gap(race.order[0], car);
        return gap === undefined ? null : Math.round(gap * 1000) / 1000;
      }) : undefined };
    if (room.recording && (game.stage === 'race' || game.stage === 'training')) {
      game.replay ??= replays.record(makeGrid(game, 0, true), payload, game.duration / 1000);
      game.replay.frame(payload);
    }
    const wire = stateWire(payload);
    for (const member of game.drivers) if (member.room === room)
      sendState(member.peer, payload, wire, member.ack);
    for (const viewer of room.format === 'showcase' ? audience(room) : room.spectators)
      sendState(viewer.peer, payload, wire, 0);
    if (race.finished) { game.final = payload; finish(room); }
  }
  tickMs += (performance.now() - now - tickMs) / 32;
}, 8);
const heartbeat = setInterval(() => {
  const now = performance.now();
  const used = process.cpuUsage(lastCpu), bytes = stats.bytesOut + stats.bytesIn;
  cpu = Math.round((used.user + used.system) / (10 * (now - lastMeasure)));
  bytesPerSecond = Math.round(1000 * (bytes - lastBytes) / (now - lastMeasure));
  lastCpu = process.cpuUsage(); lastMeasure = now; lastBytes = bytes;
  for (const peer of peers) {
    if (!peer.alive || !peer.session && now - peer.connected > 5000) { peer.socket.terminate(); continue; }
    peer.alive = false; peer.pingAt = now;
    const ping = Buffer.allocUnsafe(8); ping.writeDoubleLE(now); peer.socket.ping(ping);
  }
  for (const [key, member] of sessions) if (!member.peer && now - member.disconnected > timeout) {
    leave(member); sessions.delete(key);
  }
  const cutoff = Date.now() - chatDuration;
  for (const log of [globalChat, ...[...rooms.values()].flatMap(room => [room.chat, ...room.teamChat])])
    while (log[0] && log[0].time <= cutoff) log.shift();
}, 5000);
const prune = setInterval(() => persistReplay(replays.prune()), 300_000);
function shutdown() {
  if (closing) return;
  closing = true; clearInterval(heartbeat); clearInterval(loop); clearInterval(prune); lag.disable();
  videos?.abort();
  for (const room of rooms.values()) if (room.phase === 'race' && room.game?.replay)
    persistReplay(room.game.replay.cancel());
  for (const peer of peers) peer.socket.close(1012, 'Server-Neustart');
  server.close();
  const deadline = performance.now() + 3000;
  const drain = setInterval(() => {
    if ((saving.size || pendingBans.size || recordingTail.size || videos?.busy) && performance.now() < deadline) return;
    clearInterval(drain);
    for (const peer of peers) peer.socket.terminate();
    void database.terminate();
  }, 50);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
server.listen(port, host, () => {
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Serveradresse fehlt.');
  console.log(`Rieshape Racing: http://${host}:${address.port}`);
});
