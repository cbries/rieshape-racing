import type { Car, Controls } from '../vehicles/car.ts';
import { maxCars } from '../vehicles/car.ts';
import type { Difficulty } from '../ai/driver.ts';
import { isEnvironment, isFormat, isStage, isTeamMode } from '../game/rules.ts';
import type { Environment, Format, Stage, Team, TeamMode } from '../game/rules.ts';
import { validAvatar } from '../game/identity.ts';
import { isTrack, trackVersion } from '../track/track.ts';
import type { TrackId } from '../track/track.ts';

export const protocolVersion = 3;
export const simulationVersion = 4;
export const maxRaceSeconds = 24_000;
export const socketPath = '/race-socket';
export const roomCode = /^[A-F0-9]{10}$/;
export const validToken = /^[a-f0-9]{64}$/;
const raceId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const seasonId = /^[A-Za-z0-9][A-Za-z0-9-]{0,23}$/;
export { maxCars };

export const chatChannels = ['server', 'lobby', 'room', 'team', 'spectators'] as const;
export type Channel = typeof chatChannels[number];
export interface ChatLine {
  channel: Channel; author: string | null; name: string; text: string; time: number;
}
export interface RoomRules {
  track: TrackId;
  format: Format; capacity: number; fill: boolean; environment: Environment; contact: boolean; teams: TeamMode;
}

export type ClientMessage =
  | { type: 'hello'; protocol: number; simulation: number; token?: string }
  | { type: 'list' | 'leave' | 'start' }
  | { type: 'profile'; track?: TrackId }
  | { type: 'ranks'; board: Board; track?: TrackId }
  | ({ type: 'create'; name: string; title: string; private: boolean; laps: number; bots: number; difficulty: Difficulty; ranked: boolean;
    recording?: boolean; password?: string; avatar?: string } & Partial<RoomRules>)
  | { type: 'quick'; name: string; avatar?: string }
  | { type: 'join'; room: string; name: string; watch?: boolean; password?: string; avatar?: string }
  | { type: 'ready'; value: boolean }
  | { type: 'input'; id: string; seq: number; controls: Controls }
  | { type: 'chat'; text: string; channel?: Channel; name?: string }
  | { type: 'history'; channel: Channel }
  | { type: 'ping'; time: number };

export type SnapshotCar = Omit<Car, 'best' | 'finish'> & { best: number | null; finish: number | null };
export interface Snapshot {
  type: 'state'; id: string; tick: number; ack: number; countdown: number; clock: number;
  finished: boolean; cars: SnapshotCar[]; order: number[]; gaps?: (number | null)[];
}
export interface RoomInfo extends RoomRules {
  revision: string;
  id: string; title: string; players: number; phase: 'lobby' | 'race' | 'results';
  laps: number; bots: number; difficulty: Difficulty; ranked: boolean; spectators: number; recording: boolean; locked: boolean;
  stage?: Stage;
}
export interface RoomState extends RoomInfo {
  host: boolean; ready: boolean; watching: boolean; team?: Team; members: { name: string; avatar?: string; ready: boolean; connected: boolean; team?: Team }[];
}
export type Board = 'casual' | 'elo' | 'season';
export interface Rank { name: string; avatar?: string; races: number; wins: number; best: number | null; rating: number | null }
export interface HistoryRow { ended: number; ranked: boolean; place: number; time: number | null; best: number | null }
export interface Profile {
  races: number; finishes: number; wins: number; podiums: number; best: number | null; rating: number | null;
  seconds: number; metres: number; average: number | null; history: HistoryRow[];
}
export interface Grid {
  type: 'grid'; id: string; slot: number; count: number; laps: number; seed: number; watching: boolean;
  track?: TrackId; revision?: string;
  stage?: Stage; environment?: Environment; contact?: boolean; teams?: Team[]; avatars?: (string | null)[];
}
export type ServerMessage =
  | Snapshot
  | { type: 'welcome'; token: string; seq: number; snapshotHz: number }
  | { type: 'rooms'; rooms: RoomInfo[]; server: string; online: number }
  | { type: 'room'; room: RoomState | null }
  | Grid
  | { type: 'saved'; id: string; ok: boolean }
  | { type: 'replay'; id: string; ok: boolean }
  | ({ type: 'chat' } & ChatLine)
  | { type: 'history'; channel: Channel; lines: ChatLine[] }
  | { type: 'chatCleared' }
  | { type: 'notice'; text: string }
  | { type: 'ranks'; board: Board; season: string; ranks: Rank[]; track?: TrackId }
  | { type: 'profile'; profile: Profile; track?: TrackId }
  | { type: 'pong'; time: number; online?: number }
  | { type: 'error'; message: string };

export const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const within = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const integer = (value: unknown, min: number, max: number): value is number => within(value, min, max) && Number.isInteger(value);
const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max && !!value.trim() && !/[\u0000-\u001f\u007f]/u.test(value);
const difficulty = (value: unknown): value is Difficulty => value === 'Rookie' || value === 'Professional' || value === 'Expert';
const seqNumber = (value: unknown): value is number => integer(value, 0, 2 ** 31 - 1);
const id = (value: unknown): value is string => typeof value === 'string' && raceId.test(value);
const code = (value: unknown): value is string => typeof value === 'string' && roomCode.test(value);
const token = (value: unknown): value is string => typeof value === 'string' && validToken.test(value);
const password = (value: unknown): value is string | undefined => value === undefined || text(value, 64) && value.length >= 8;
const isTeam = (value: unknown): value is Team => value === 0 || value === 1;
export const validChannel = (value: unknown): value is Channel => chatChannels.some(channel => channel === value);
function chatLine(data: unknown): data is ChatLine {
  return record(data) && validChannel(data.channel) && (data.author === null || typeof data.author === 'string' && /^[a-f0-9]{32}$/.test(data.author)) &&
    text(data.name, 24) && text(data.text, 240) && within(data.time, 0, 8.64e15);
}
export const validBoard = (value: unknown): value is Board => value === 'casual' || value === 'elo' || value === 'season';
const optionalTrack = (value: unknown): value is TrackId | undefined => value === undefined || isTrack(value);
const inputControls = (value: unknown): value is Controls => record(value) && within(value.throttle, 0, 1) &&
  within(value.brake, 0, 1) && within(value.steer, -1, 1) && typeof value.handbrake === 'boolean';

export function parseClient(data: unknown): ClientMessage | undefined {
  if (!record(data)) return;
  const { type } = data;
  switch (type) {
    case 'hello':
      if (integer(data.protocol, 1, 1000) && integer(data.simulation, 1, 1000) &&
          (data.token === undefined || token(data.token)))
        return { type, protocol: data.protocol, simulation: data.simulation, token: data.token };
      return;
    case 'list': case 'leave': case 'start': return { type };
    case 'profile':
      if (optionalTrack(data.track)) return { type, track: data.track };
      return;
    case 'ranks':
      if (validBoard(data.board) && optionalTrack(data.track)) return { type, board: data.board, track: data.track };
      return;
    case 'create':
      if (optionalTrack(data.track) && text(data.name, 24) && validAvatar(data.avatar) && text(data.title, 48) && typeof data.private === 'boolean' &&
          integer(data.laps, 1, 8) && integer(data.bots, 0, maxCars - 1) &&
          difficulty(data.difficulty) && typeof data.ranked === 'boolean' &&
          (data.recording === undefined || typeof data.recording === 'boolean') && password(data.password) &&
          (data.format === undefined || isFormat(data.format)) && (data.capacity === undefined || integer(data.capacity, 2, maxCars)) &&
          (data.fill === undefined || typeof data.fill === 'boolean') && (data.environment === undefined || isEnvironment(data.environment)) &&
          (data.contact === undefined || typeof data.contact === 'boolean') && (data.teams === undefined || isTeamMode(data.teams)))
        return { type, name: data.name.trim(), avatar: data.avatar, title: data.title.trim(), private: data.private, laps: data.laps,
          bots: data.bots, difficulty: data.difficulty, ranked: data.ranked, recording: data.recording, password: data.password,
          track: data.track, format: data.format, capacity: data.capacity, fill: data.fill, environment: data.environment, contact: data.contact, teams: data.teams };
      return;
    case 'quick':
      if (text(data.name, 24) && validAvatar(data.avatar)) return { type, name: data.name.trim(), avatar: data.avatar };
      return;
    case 'join':
      if (code(data.room) && text(data.name, 24) && validAvatar(data.avatar) && (data.watch === undefined || typeof data.watch === 'boolean') && password(data.password))
        return { type, room: data.room, name: data.name.trim(), avatar: data.avatar, watch: data.watch, password: data.password };
      return;
    case 'ready':
      if (typeof data.value === 'boolean') return { type, value: data.value };
      return;
    case 'input': {
      const { seq, controls: input } = data;
      if (seqNumber(seq) && seq > 0 && id(data.id) && inputControls(input))
        return { type, id: data.id, seq, controls: { throttle: input.throttle, brake: input.brake, steer: input.steer, handbrake: input.handbrake } };
      return;
    }
    case 'chat':
      if (text(data.text, 240) && (data.channel === undefined || validChannel(data.channel)) &&
          (data.name === undefined || text(data.name, 24)))
        return { type, text: data.text.trim(), channel: data.channel, name: data.name?.trim() };
      return;
    case 'history':
      if (validChannel(data.channel)) return { type, channel: data.channel };
      return;
    case 'ping':
      if (within(data.time, 0, Number.MAX_SAFE_INTEGER)) return { type, time: data.time };
  }
}

const numbers = (data: Record<string, unknown>, keys: readonly string[]) =>
  keys.every(key => typeof data[key] === 'number' && Number.isFinite(data[key]));
const pose = ['x', 'y', 'z', 'h'] as const;
const carNumbers = [...pose, 'vx', 'vz', 'yaw', 'speed', 'slip', 'steer', 'progress', 'laps', 'lapStart', 'last', 'distanceOnLap',
  'collision', 'offTrack', 'resets', 'offTime', 'gear', 'rpm', 'wheel', 'prevWheel', 'vy', 'air', 'compression', 'draft',
  'sector', 'sectorStart', 'sectorTime', 'section', 'sectionStart', 'sectionTime'] as const;
const surfaces = ['asphalt', 'gravel', 'grass', 'concrete'] as const;
const quantize = (value: number) => Math.round(value * 100_000) / 100_000;
export function stateWire(state: Omit<Snapshot, 'ack'>) {
  const { cars, ...header } = state;
  return JSON.stringify({ ...header, cars: cars.map(car => [
    car.name, car.color, car.mass, car.best, car.finish, surfaces.indexOf(car.surface),
    quantize(car.input.throttle), quantize(car.input.brake), quantize(car.input.steer), car.input.handbrake,
    car.projection.index, quantize(car.projection.s), quantize(car.projection.y), quantize(car.projection.lateral),
    ...pose.map(key => quantize(car.prev[key])), ...carNumbers.map(key => quantize(car[key])), car.retired,
  ]) }).slice(0, -1);
}
const optionalTime = (value: unknown) => value === null || within(value, 0, Number.MAX_SAFE_INTEGER);
function validCar(value: unknown): value is SnapshotCar {
  return record(value) && numbers(value, carNumbers) && integer(value.id, 0, maxCars - 1) &&
    typeof value.color === 'string' && /^#[\da-f]{6}$/i.test(value.color) && text(value.name, 24) && within(value.mass, 100, 5000) &&
    record(value.prev) && numbers(value.prev, pose) && record(value.projection) &&
    numbers(value.projection, ['s', 'y', 'lateral']) && integer(value.projection.index, 0, 100_000) &&
    inputControls(value.input) && optionalTime(value.best) && optionalTime(value.finish) && typeof value.retired === 'boolean' &&
    surfaces.some(surface => surface === value.surface);
}
function unpackCar(value: unknown, id: number): SnapshotCar | undefined {
  if (!Array.isArray(value) || value.length !== 15 + pose.length + carNumbers.length) return;
  const wire: unknown[] = value;
  const [name, color, mass, best, finish, surface, throttle, brake, steer, handbrake, index, s, y, lateral] = wire;
  if (!integer(surface, 0, surfaces.length - 1)) return;
  const car: Record<string, unknown> = {
    id, name, color, mass, best, finish, surface: surfaces[surface], retired: wire.at(-1),
    input: { throttle, brake, steer, handbrake }, projection: { index, s, y, lateral },
    prev: { x: wire[14], y: wire[15], z: wire[16], h: wire[17] },
  };
  for (const [i, key] of carNumbers.entries()) car[key] = wire[14 + pose.length + i];
  if (validCar(car)) return car;
}
function roomInfo(data: unknown): data is RoomInfo {
  return record(data) && isTrack(data.track) && data.revision === trackVersion(data.track) &&
    code(data.id) && text(data.title, 48) && integer(data.players, 0, maxCars) &&
    integer(data.bots, 0, maxCars - data.players) && integer(data.spectators, 0, maxCars) && integer(data.laps, 1, 8) &&
    difficulty(data.difficulty) && typeof data.ranked === 'boolean' && typeof data.recording === 'boolean' && typeof data.locked === 'boolean' &&
    isFormat(data.format) && integer(data.capacity, 2, maxCars) && data.bots + data.players <= data.capacity &&
    typeof data.fill === 'boolean' && isEnvironment(data.environment) && typeof data.contact === 'boolean' && isTeamMode(data.teams) &&
    (data.stage === undefined || isStage(data.stage)) &&
    (data.phase === 'lobby' || data.phase === 'race' || data.phase === 'results');
}
function roomState(data: unknown): data is RoomState {
  return record(data) && roomInfo(data) && typeof data.host === 'boolean' && typeof data.ready === 'boolean' &&
    typeof data.watching === 'boolean' && (data.team === undefined || isTeam(data.team)) &&
    Array.isArray(data.members) && data.members.length === data.players && data.members.every(member =>
      record(member) && text(member.name, 24) && validAvatar(member.avatar) && typeof member.ready === 'boolean' && typeof member.connected === 'boolean' &&
      (member.team === undefined || isTeam(member.team)));
}
function rank(data: unknown): data is Rank {
  return record(data) && text(data.name, 24) && validAvatar(data.avatar) && integer(data.races, 1, Number.MAX_SAFE_INTEGER) &&
    integer(data.wins, 0, data.races) && optionalTime(data.best) && optionalRating(data.rating);
}
const optionalRating = (value: unknown) => value === null || within(value, -1e9, 1e9);
function profile(data: unknown): data is Profile {
  return record(data) && integer(data.races, 0, Number.MAX_SAFE_INTEGER) && integer(data.finishes, 0, data.races) &&
    integer(data.podiums, 0, data.finishes) && integer(data.wins, 0, data.podiums) && optionalTime(data.best) &&
    within(data.seconds, 0, Number.MAX_SAFE_INTEGER) && within(data.metres, 0, Number.MAX_SAFE_INTEGER) &&
    (data.average === null || within(data.average, 1, maxCars)) && optionalRating(data.rating) &&
    Array.isArray(data.history) && data.history.length <= 20 && data.history.every(row =>
      record(row) && integer(row.ended, 0, 8.64e12) && typeof row.ranked === 'boolean' &&
      integer(row.place, 1, maxCars) && optionalTime(row.time) && optionalTime(row.best));
}
export function parseServer(data: unknown): ServerMessage | undefined {
  if (!record(data)) return;
  const { type } = data;
  switch (type) {
    case 'state': {
      const { cars, order, tick, ack, countdown, clock, finished, gaps } = data;
      if (id(data.id) && integer(tick, 0, Number.MAX_SAFE_INTEGER) && seqNumber(ack) &&
          within(countdown, 0, 10) && within(clock, 0, maxRaceSeconds) && typeof finished === 'boolean' &&
          Array.isArray(cars) && cars.length > 0 && cars.length <= maxCars &&
          Array.isArray(order) && order.length === cars.length && new Set(order).size === cars.length &&
          order.every((slot): slot is number => integer(slot, 0, cars.length - 1)) &&
          (gaps === undefined || Array.isArray(gaps) && gaps.length === cars.length &&
            gaps.every((gap): gap is number | null => gap === null || within(gap, 0, maxRaceSeconds)))) {
        const decoded = cars.map(unpackCar);
        if (decoded.every((car): car is SnapshotCar => car !== undefined))
          return { type, id: data.id, tick, ack, countdown, clock, finished, cars: decoded, order, gaps };
      }
      return;
    }
    case 'welcome':
      if (token(data.token) && seqNumber(data.seq) && (data.snapshotHz === 20 || data.snapshotHz === 30))
        return { type, token: data.token, seq: data.seq, snapshotHz: data.snapshotHz };
      return;
    case 'rooms':
      if (Array.isArray(data.rooms) && data.rooms.length <= 24 && data.rooms.every(roomInfo) &&
          text(data.server, 48) && integer(data.online, 0, 256))
        return { type, rooms: data.rooms, server: data.server, online: data.online };
      return;
    case 'room':
      if (data.room === null || roomState(data.room)) return { type, room: data.room };
      return;
    case 'grid':
      if (id(data.id) && integer(data.count, 1, maxCars) && integer(data.slot, 0, data.count - 1) &&
          (data.track === undefined && data.revision === undefined || isTrack(data.track) && data.revision === trackVersion(data.track)) &&
          integer(data.laps, 1, 8) && integer(data.seed, 0, 2 ** 31 - 1) && typeof data.watching === 'boolean' &&
          (data.stage === undefined || isStage(data.stage)) && (data.environment === undefined || isEnvironment(data.environment)) &&
          (data.contact === undefined || typeof data.contact === 'boolean') &&
          (data.teams === undefined || Array.isArray(data.teams) && data.teams.length === data.count && data.teams.every(isTeam)) &&
          (data.avatars === undefined || Array.isArray(data.avatars) && data.avatars.length === data.count &&
            data.avatars.every(value => value === null || typeof value === 'string' && validAvatar(value))))
        return { type, id: data.id, count: data.count, slot: data.slot, laps: data.laps, seed: data.seed, watching: data.watching,
          track: data.track, revision: data.revision, stage: data.stage, environment: data.environment, contact: data.contact, teams: data.teams, avatars: data.avatars };
      return;
    case 'saved': case 'replay':
      if (id(data.id) && typeof data.ok === 'boolean') return { type, id: data.id, ok: data.ok };
      return;
    case 'chat':
      if (chatLine(data)) return { ...data, type };
      return;
    case 'history':
      if (validChannel(data.channel) && Array.isArray(data.lines) && data.lines.length <= 40 &&
          data.lines.every(line => chatLine(line) && line.channel === data.channel))
        return { type, channel: data.channel, lines: data.lines };
      return;
    case 'chatCleared': return { type };
    case 'notice':
      if (text(data.text, 160)) return { type, text: data.text };
      return;
    case 'ranks':
      if (optionalTrack(data.track) && validBoard(data.board) && typeof data.season === 'string' && seasonId.test(data.season) &&
          Array.isArray(data.ranks) && data.ranks.length <= 50 && data.ranks.every(rank))
        return { type, board: data.board, season: data.season, ranks: data.ranks, track: data.track };
      return;
    case 'profile':
      if (profile(data.profile) && optionalTrack(data.track)) return { type, profile: data.profile, track: data.track };
      return;
    case 'pong':
      if (within(data.time, 0, Number.MAX_SAFE_INTEGER) &&
          (data.online === undefined || integer(data.online, 0, 256)))
        return { type, time: data.time, online: data.online };
      return;
    case 'error':
      if (text(data.message, 240)) return { type, message: data.message };
  }
}

export function snapshotCar(car: Car): SnapshotCar {
  return { ...car, best: Number.isFinite(car.best) ? car.best : null, finish: Number.isFinite(car.finish) ? car.finish : null };
}

export function restoreCar(car: SnapshotCar): Car {
  return { ...car, prev: { ...car.prev }, projection: { ...car.projection }, input: { ...car.input },
    best: car.best ?? Infinity, finish: car.finish ?? Infinity };
}
