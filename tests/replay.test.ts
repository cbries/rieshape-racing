import { gzipSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { Race, defaultOptions } from '../src/game/race.ts';
import { snapshotCar } from '../src/net/protocol.ts';
import type { Grid, Snapshot } from '../src/net/protocol.ts';
import { readReplay, replayInterval, replayLimit, ReplayReader, writeReplayFrame, writeReplayHeader } from '../src/net/replay.ts';
import { Playback } from '../src/net/replay-player.ts';
import { Track, trackVersion } from '../src/track/track.ts';

const id = '8d6a00bc-aa9d-4cdd-ba57-21a364012abc';

test('replays player poses locally and rejects truncated recordings', async () => {
  const track = new Track(), race = new Race(track, { ...defaultOptions, laps: 1, opponents: 1 }, 0);
  const grid: Grid = { type: 'grid', id, slot: 0, count: 2, laps: 1, seed: 1, watching: true };
  const state: Snapshot = { type: 'state', id: grid.id, tick: 120, ack: 0, countdown: 0, clock: 0, finished: false,
    cars: race.cars.map(snapshotCar), order: [0, 1] };
  const start = writeReplayFrame(state, 120), header = writeReplayHeader(grid, state.cars), initialX = state.cars[0].x;
  state.cars[0].x += 10;
  const end = writeReplayFrame({ ...state, tick: 240, clock: 1, order: [1, 0], finished: true }, 120);
  const bytes = Buffer.concat([header, start, end]);
  const replay = await readReplay(new Blob([gzipSync(bytes)]));
  expect(replay.frames).toBe(2);
  const playback = new Playback(track, replay);
  playback.draw(0.5);
  expect(playback.presenter.race.player.x).toBeCloseTo(initialX + 5);
  expect(playback.presenter.race.finished).toBe(false);
  playback.draw(1);
  expect(playback.presenter.race.order[0].id).toBe(1);
  expect(playback.presenter.race.finished).toBe(true);
  expect(() => new ReplayReader(bytes.subarray(0, -1))).toThrow(/Replay/);
});

test('follows the concrete banking between sparse frames and rejects a mismatched survey', () => {
  const track = new Track('nordschleife'), race = new Race(track, { ...defaultOptions, opponents: 0 });
  const grid: Grid = { type: 'grid', id, slot: 0, count: 1, laps: 8, seed: 1, watching: true,
    track: track.id, revision: trackVersion(track.id), environment: 'Rain' };
  const cars = race.cars.map(snapshotCar), car = cars[0];
  car.progress = 7 * track.length + 12025;
  car.projection.lateral = 1.8;
  car.sectionTime = 23.5;
  car.sectorTime = 192.25;
  car.surface = 'concrete';
  const frame = (tick: number, s: number, finished: boolean) => {
    car.projection.s = s;
    track.point(s, car.projection.lateral, car);
    return writeReplayFrame({ type: 'state', id, tick, clock: tick / 120, countdown: 0, finished, cars, order: [0] }, 0);
  };
  const first = frame(0, 0, false), before = frame(120 * 5000, 12025, false);
  car.sectionTime = 30;
  const after = frame(120 * 5000 + 168, 12055, true);
  const bytes = (grid: Grid) => Buffer.concat([writeReplayHeader(grid, cars), first, before, after]);
  const reader = new ReplayReader(bytes(grid));
  const playback = new Playback(track, reader);
  playback.draw(5000.7);
  const current = playback.presenter.race.player;
  expect(current.progress).toBeGreaterThan(150000);
  expect(current.sectionTime).toBe(23.5);
  expect(current.sectorTime).toBe(192.25);
  expect(current.surface).toBe('concrete');
  const point = track.point(12040, 1.8, { x: 0, y: 0, z: 0, h: 0 });
  expect(Math.hypot(current.x - point.x, current.y - point.y, current.z - point.z)).toBeLessThan(0.01);
  expect(() => new ReplayReader(bytes({ ...grid, revision: 'oval' }))).toThrow(/Replay/);
});

test('fits a full 16-car eight-lap recording in the existing unpacked limit', () => {
  const cars = new Race(new Track('nordschleife'), { ...defaultOptions, opponents: 15 }).cars.map(snapshotCar);
  const seconds = 23050;
  const bytes = writeReplayFrame({ type: 'state', id, tick: 0, countdown: 4, clock: 0, finished: false, cars,
    order: cars.map(car => car.id) }, 0).length;
  const frames = Math.ceil(120 * seconds / replayInterval(cars.length, seconds)) + 1;
  expect(bytes * frames + 4104).toBeLessThanOrEqual(replayLimit);
});

test('reads earlier Ridge version 1 frames without course or suspension fields', () => {
  const header = Buffer.from(JSON.stringify({ version: 1, track: 'ridge',
    grid: { type: 'grid', id, slot: 0, count: 1, laps: 1, seed: 1, watching: true },
    drivers: [{ name: 'Pilot', color: '#ff9955' }] }));
  const prefix = Buffer.alloc(8);
  prefix.writeUInt32BE(0x41505852); prefix.writeUInt32BE(header.length, 4);
  const frame = Buffer.alloc(114);
  frame.writeFloatBE(1.25, 14);
  frame.writeFloatBE(5.5, 14 + 92);
  frame[113] = 1;
  const end = Buffer.from(frame);
  end.writeUInt32BE(12); end[12] = 1;
  const reader = new ReplayReader(Buffer.concat([prefix, header, frame, end]));
  const car = reader.frame(1).cars[0];
  expect(car).toMatchObject({ x: 1.25, air: 0, retired: false, projection: { s: 5.5 }, input: { handbrake: true } });
});
