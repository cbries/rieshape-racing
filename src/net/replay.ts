import { maxCars, maxRaceSeconds, parseServer, record, snapshotCar } from './protocol.ts';
import type { Grid, Snapshot, SnapshotCar } from './protocol.ts';
import { createCar } from '../vehicles/car.ts';

export const replayLimit = 32 * 1024 * 1024;
export const replayExtension = '.apex-replay.gz';
const magic = 0x41505852;
const headerLimit = 4096;
const tickLimit = 120 * maxRaceSeconds;
const headBytes = 13;
const originalFields = ['x', 'y', 'z', 'h', 'vx', 'vz', 'yaw', 'speed', 'slip', 'steer', 'progress', 'lapStart', 'last', 'offTime',
  'rpm', 'wheel', 'collision', 'resets', 'offTrack', 'laps', 'gear'] as const;
const fields = [...originalFields, 'air', 'compression', 'sector', 'sectorTime', 'section', 'sectionTime'] as const;
const surfaces = ['asphalt', 'gravel', 'grass', 'concrete'] as const;
// Version 2 adds lateral position before the legacy tail so sparse frames can follow a bend.
const tailOffset = fields.length * 4 + 4;
const carBytes = tailOffset + 16;
const frameBytes = (count: number, size = carBytes) => headBytes + count * (1 + size);
export function replayInterval(count: number, seconds: number) {
  const frames = Math.floor((replayLimit - headerLimit - 8) / frameBytes(count)) - 2;
  return Math.max(12, Math.ceil(seconds * 120 / frames));
}
type DriverAppearance = { name: string; color: string };
const invalid = () => new Error('Replay ist beschädigt oder hat ein nicht unterstütztes Format.');

export function writeReplayHeader(grid: Grid, cars: SnapshotCar[]) {
  const header = new TextEncoder().encode(JSON.stringify({
    version: 2, track: grid.track ?? 'ridge', grid: { ...grid, slot: 0, watching: true },
    drivers: cars.map(({ name, color }) => ({ name, color })),
  }));
  const bytes = new Uint8Array(8 + header.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, magic); view.setUint32(4, header.length);
  bytes.set(header, 8);
  return bytes;
}

export function writeReplayFrame(state: Omit<Snapshot, 'ack'>, firstTick: number) {
  const count = state.cars.length, bytes = new Uint8Array(frameBytes(count)), view = new DataView(bytes.buffer);
  const extra = tailOffset;
  view.setUint32(0, state.tick - firstTick);
  view.setFloat32(4, state.countdown); view.setFloat32(8, state.clock); view.setUint8(12, Number(state.finished));
  bytes.set(state.order, headBytes);
  for (const [i, car] of state.cars.entries()) {
    const offset = headBytes + count + i * carBytes;
    for (const [j, field] of fields.entries()) view.setFloat32(offset + j * 4, car[field]);
    view.setFloat32(offset + extra - 4, car.projection.lateral);
    view.setFloat32(offset + extra, car.best ?? -1);
    view.setFloat32(offset + extra + 4, car.finish ?? -1);
    view.setFloat32(offset + extra + 8, car.projection.s);
    view.setUint8(offset + extra + 12, surfaces.indexOf(car.surface));
    view.setUint8(offset + extra + 13, Math.round(255 * car.input.throttle));
    view.setUint8(offset + extra + 14, Math.round(255 * car.input.brake));
    view.setUint8(offset + extra + 15, Number(car.input.handbrake) | (Number(car.retired) << 1));
  }
  return bytes;
}

function appearance(value: unknown): value is DriverAppearance {
  return record(value) && typeof value.name === 'string' && value.name.length <= 24 && !!value.name.trim() &&
    !/[\u0000-\u001f\u007f]/u.test(value.name) && typeof value.color === 'string' && /^#[\da-f]{6}$/i.test(value.color);
}
export class ReplayReader {
  readonly grid: Grid;
  readonly frames: number;
  readonly endTick: number;
  private readonly view: DataView;
  private readonly start: number;
  private readonly stride: number;
  private readonly extra: number;
  private readonly fields: typeof originalFields | typeof fields;
  private readonly drivers: DriverAppearance[];

  constructor(bytes: Uint8Array) {
    if (bytes.length <= 8 || bytes.length > replayLimit) throw invalid();
    const view = this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const length = view.getUint32(4);
    if (view.getUint32(0) !== magic || length > headerLimit || bytes.length < 8 + length) throw invalid();
    const header: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(8, 8 + length)));
    if (!record(header) || (header.version !== 2 && !(header.version === 1 && header.track === 'ridge'))) throw invalid();
    const grid = parseServer(header.grid);
    if (grid?.type !== 'grid' || header.track !== (grid.track ?? 'ridge') || !grid.watching || !Array.isArray(header.drivers) ||
        header.drivers.length !== grid.count || !header.drivers.every(appearance)) throw invalid();
    this.grid = grid; this.drivers = header.drivers;
    this.fields = header.version === 1 ? originalFields : fields;
    const extra = this.extra = header.version === 1 ? originalFields.length * 4 : tailOffset;
    const carBytes = extra + 16;
    this.start = length + 8; this.stride = frameBytes(grid.count, carBytes);
    const count = (bytes.length - this.start) / this.stride;
    if (!Number.isInteger(count) || count < 2 || count > tickLimit / 4) throw invalid();
    this.frames = count;
    const progressByte = originalFields.indexOf('progress') * 4;
    let tick = -1;
    for (let frame = 0; frame < this.frames; frame++) {
      const base = this.start + frame * this.stride, time = view.getUint32(base);
      const countdown = view.getFloat32(base + 4), clock = view.getFloat32(base + 8);
      if (time <= tick || time > tickLimit || !(countdown >= 0 && countdown <= 4 && clock >= 0 && clock <= maxRaceSeconds) ||
          view.getUint8(base + 12) !== Number(frame === this.frames - 1)) throw invalid();
      tick = time;
      let seen = 0;
      for (let car = 0; car < grid.count; car++) {
        const order = view.getUint8(base + headBytes + car);
        if (order >= grid.count || (seen & (1 << order))) throw invalid();
        seen |= 1 << order;
        const offset = base + headBytes + grid.count + car * carBytes;
        for (let byte = 0; byte < extra + 12; byte += 4) {
          const max = byte === progressByte && grid.track === 'nordschleife' ? maxRaceSeconds * 100 : 100_000;
          if (!(Math.abs(view.getFloat32(offset + byte)) <= max)) throw invalid();
        }
        if (view.getUint8(offset + extra + 12) >= (header.version === 1 ? 3 : surfaces.length) ||
            view.getUint8(offset + extra + 15) > (header.version === 1 ? 1 : 3)) throw invalid();
      }
    }
    if (this.tick(0) !== 0 || grid.count > maxCars) throw invalid();
    this.endTick = tick;
  }

  tick(frame: number) { return this.view.getUint32(this.start + frame * this.stride); }

  bracket(tick: number): [number, number] {
    let lo = 0, hi = this.frames - 1;
    while (lo + 1 < hi) {
      const middle = (lo + hi) >>> 1;
      if (this.tick(middle) > tick) hi = middle;
      else lo = middle;
    }
    return [lo, hi];
  }

  frame(frame: number): Snapshot {
    const { grid, view } = this, base = this.start + frame * this.stride;
    const extra = this.extra, carBytes = extra + 16;
    const cars = this.drivers.map(({ name, color }, i) => {
      const offset = base + headBytes + grid.count + i * carBytes;
      const car = createCar(i, color, name, { x: 0, y: 0, z: 0, h: 0 });
      for (const [j, field] of this.fields.entries()) car[field] = view.getFloat32(offset + j * 4);
      const best = view.getFloat32(offset + extra), finish = view.getFloat32(offset + extra + 4);
      car.best = best < 0 ? Infinity : best; car.finish = finish < 0 ? Infinity : finish;
      car.projection.s = view.getFloat32(offset + extra + 8);
      if (this.fields === fields) car.projection.lateral = view.getFloat32(offset + extra - 4);
      car.surface = surfaces[view.getUint8(offset + extra + 12)];
      const flags = view.getUint8(offset + extra + 15);
      car.retired = !!(flags & 2);
      car.input = { throttle: view.getUint8(offset + extra + 13) / 255, brake: view.getUint8(offset + extra + 14) / 255,
        steer: car.steer, handbrake: !!(flags & 1) };
      return snapshotCar(car);
    });
    const order = Array.from({ length: grid.count }, (_, i) => view.getUint8(base + headBytes + i));
    return { type: 'state', id: grid.id, tick: this.tick(frame), ack: 0, countdown: view.getFloat32(base + 4),
      clock: view.getFloat32(base + 8), finished: view.getUint8(base + 12) === 1, cars, order };
  }
}

export async function readReplay(file: Blob) {
  if (!file.size || file.size > replayLimit) throw new Error('Replay fehlt oder ist größer als 32 MiB.');
  const reader = file.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > replayLimit) {
        await reader.cancel();
        throw new Error('Entpacktes Replay überschreitet 32 MiB.');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return new ReplayReader(bytes);
}
