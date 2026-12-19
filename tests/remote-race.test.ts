import { expect, test } from 'vitest';
import { defaultOptions, Race } from '../src/game/race.ts';
import { maxCars, parseServer, record, snapshotCar, stateWire } from '../src/net/protocol.ts';
import type { Snapshot } from '../src/net/protocol.ts';
import { RemoteRace } from '../src/net/remote-race.ts';
import { STEP } from '../src/physics/physics.ts';
import { Track, trackVersion } from '../src/track/track.ts';
import { controls } from '../src/vehicles/car.ts';

function grid() {
  const remote = new RemoteRace(new Track(), { type: 'grid', id: 'race', slot: 1, count: 2, laps: 1, seed: 1, watching: false });
  const state: Snapshot = {
    type: 'state', id: 'race', tick: 100, ack: 0, clock: 1, countdown: 0, finished: false,
    cars: remote.race.cars.map(snapshotCar), order: [0, 1],
  };
  return { remote, state };
}

test('predicts the selected slot immediately and snaps back to a distant authoritative correction', () => {
  const { remote, state } = grid();
  let seq = 0;
  const sample = () => ({ ...controls(), throttle: 1 });
  remote.receive(state, 1000);
  remote.present(1050, 0.05, true, sample, () => ++seq, 20);
  expect(remote.race.cars[0].speed).toBe(0);
  expect(remote.race.player.speed).toBeGreaterThan(0.35);
  const corrected = state.cars.map(car => ({ ...car }));
  corrected[1].x += 12;
  remote.receive({ ...state, tick: 106, ack: seq, cars: corrected }, 1051);
  remote.present(1051, 0, true, sample, () => ++seq, 20);
  expect(remote.race.player.x).toBe(corrected[1].x);
  expect(remote.race.player.speed).toBe(0);
});

test('samples controls against the evolving predicted local car', () => {
  const { remote, state } = grid();
  const speeds: number[] = [];
  remote.receive(state, 1000);
  remote.present(1050, 0.05, true, car => {
    speeds.push(car.speed);
    return { ...controls(), throttle: 1 };
  }, () => 1, 20);
  expect(speeds.length).toBeGreaterThan(1);
  expect(speeds.at(-1)).toBeGreaterThan(speeds[0]);
});

test('predicts a wet Nordschleife start with the same moving shower as the server', () => {
  const track = new Track('nordschleife');
  const server = new Race(track, { ...defaultOptions, opponents: 0, environment: 'Rain' }, 0);
  const remote = new RemoteRace(track, { type: 'grid', id: 'rain', slot: 0, count: 1, laps: 3, seed: 1, watching: false,
    track: track.id, revision: trackVersion(track.id), environment: 'Rain' });
  remote.receive({ type: 'state', id: 'rain', tick: 1, ack: 0, clock: 0, countdown: 0, finished: false,
    cars: server.cars.map(snapshotCar), order: [0] }, 1000);
  const input = { ...controls(), throttle: 1 };
  for (let i = 0; i < 6; i++) server.step(input);
  remote.present(1050, 6 * STEP, true, () => input, () => 1, 20);
  expect(remote.race.player.speed).toBeCloseTo(server.player.speed, 10);
  expect(server.gripAt(0, 0)).toBeCloseTo(server.gripAt(track.length, 0), 10);
  expect(server.gripAt(0, 0)).not.toBeCloseTo(server.gripAt(0, 60));
  expect(server.gripAt(0, 0)).not.toBeCloseTo(server.gripAt(5000, 0));
});

test('ignores stale snapshots and stops remote extrapolation within 75 ms', () => {
  const { remote, state } = grid();
  state.cars[0].vx = 25;
  remote.receive(state, 1000);
  remote.receive({ ...state, tick: 99, clock: 0.1 }, 1001);
  remote.receive({ ...state, tick: 110, id: 'earlier-race', clock: 0.2 }, 1002);
  expect(remote.race.clock).toBe(1);
  remote.present(1240, 0.02, true, controls, () => 1, 20);
  const car = remote.race.cars[0];
  expect(car.x - state.cars[0].x).toBeGreaterThan(0);
  expect(car.x - state.cars[0].x).toBeLessThanOrEqual(1.875);
  remote.present(1800, 0.02, false, controls, () => 1, 20);
  expect(car.x).toBe(state.cars[0].x);
});

test('encodes a full grid in less than half the bytes without rounding authoritative lap times', () => {
  const id = 'a4d39cc5-ab12-4aa3-849b-a2ace1c4bbac';
  const { race } = new RemoteRace(new Track(), { type: 'grid', id, slot: 1, count: maxCars, laps: 2, seed: 1, watching: false });
  const inputs = new Map<number, ReturnType<typeof controls>>();
  for (let i = 0; i < 1000; i++) race.step(undefined, inputs);
  race.cars[1].best = 56.728669581234;
  const state: Omit<Snapshot, 'ack'> = { type: 'state', id, tick: 1000, clock: race.clock, countdown: 0, finished: false,
    cars: race.cars.map(snapshotCar), order: race.order.map(car => car.id), gaps: race.cars.map(() => null) };
  const wire = `${stateWire(state)},"ack":12}`;
  expect(Buffer.byteLength(wire)).toBeLessThan(Buffer.byteLength(JSON.stringify({ ...state, ack: 12 })) / 2);
  const packed: unknown = JSON.parse(wire), decoded = parseServer(packed);
  expect(decoded?.type).toBe('state');
  if (decoded?.type !== 'state') throw new Error('Zustand nicht dekodiert');
  expect(decoded.cars[1].best).toBe(state.cars[1].best);
  expect(decoded.cars[1].projection.index).toBe(state.cars[1].projection.index);
  expect(decoded.cars[1].x).toBeCloseTo(state.cars[1].x, 5);
  expect(decoded.cars[1].input.steer).toBeCloseTo(state.cars[1].input.steer, 5);
  expect(decoded.order).toEqual(state.order);
  if (!record(packed) || !Array.isArray(packed.cars)) throw new Error('Zustand nicht kodiert');
  expect(parseServer({ ...packed, cars: [...packed.cars.slice(0, -1), []] })).toBeUndefined();
});
