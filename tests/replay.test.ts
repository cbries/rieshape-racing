import { gzipSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { Race, defaultOptions } from '../src/game/race.ts';
import { snapshotCar } from '../src/net/protocol.ts';
import type { Grid, Snapshot } from '../src/net/protocol.ts';
import { readReplay, ReplayReader, writeReplayFrame, writeReplayHeader } from '../src/net/replay.ts';
import { Playback } from '../src/net/replay-player.ts';
import { Track } from '../src/track/track.ts';

test('replays player poses locally and rejects truncated recordings', async () => {
  const track = new Track(), race = new Race(track, { ...defaultOptions, laps: 1, opponents: 1 }, 0);
  const grid: Grid = { type: 'grid', id: '8d6a00bc-aa9d-4cdd-ba57-21a364012abc', slot: 0, count: 2, laps: 1, seed: 1, watching: true };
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
