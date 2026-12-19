import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { expect, test } from 'vitest';
import { eloChanges } from '../server/elo.ts';
import type { ResultJob, ResultReply, ResultRow } from '../server/results.ts';

test('multi-driver Elo scales by opponents, penalizes a DNF, and ignores an all-DNF race', () => {
  const field = [
    { rating: 1400, place: 1, time: 61 }, { rating: 1700, place: 2, time: 62 },
    { rating: 1500, place: 3, time: null }, { rating: 1500, place: 4, time: null },
  ];
  const [winner, second, dnf, otherDnf] = eloChanges(field);
  expect(winner).toBeGreaterThan(16);
  expect(dnf).toBeLessThan(0);
  expect(otherDnf).toBe(dnf);
  expect(winner + second + dnf + otherDnf).toBeCloseTo(0);
  expect(eloChanges(field.map(driver => ({ ...driver, time: null })))).toEqual([0, 0, 0, 0]);
});

test('preserves casual history and commits each ranked result only once per board', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'apex-ranking-')), file = join(directory, 'results.sqlite');
  const v1 = new DatabaseSync(file);
  v1.exec(`
    CREATE TABLE races (id TEXT PRIMARY KEY, completed_at INTEGER NOT NULL);
    CREATE TABLE results (race TEXT NOT NULL REFERENCES races(id), player TEXT NOT NULL, name TEXT NOT NULL,
      place INTEGER NOT NULL, best REAL, time REAL, PRIMARY KEY(race, player));
    INSERT INTO races VALUES ('old', 1780000000);
    INSERT INTO results VALUES ('old', 'a', 'Alte Anzeige', 1, 62, 65);
    PRAGMA user_version=1;
  `);
  v1.close();
  const worker = new Worker(new URL('../server/results.ts', import.meta.url), { workerData: file });
  const reply = async (): Promise<ResultReply> => {
    const [value] = await once(worker, 'message', { signal: AbortSignal.timeout(3000) });
    return value;
  };
  const request = (job: ResultJob) => { const result = reply(); worker.postMessage(job); return result; };
  try {
    expect(await reply()).toEqual({ type: 'ready', bans: [] });
    const win: ResultRow = { player: 'a', name: 'Schnell', place: 1, best: 59, time: 62, seconds: 62, metres: 1300 };
    const dnf: ResultRow = { player: 'b', name: 'Abgebrochen', place: 2, best: null, time: null, seconds: 15, metres: 290 };
    const race = { type: 'save', id: 'ranked-1', rows: [win, dnf], season: 'Winter' } satisfies ResultJob;
    expect(await request(race)).toEqual({ type: 'saved', id: race.id });
    expect(await request(race)).toEqual({ type: 'saved', id: race.id });
    const casual = await request({ type: 'ranks', board: 'casual', season: 'Winter' });
    const elo = await request({ type: 'ranks', board: 'elo', season: 'Winter' });
    const season = await request({ type: 'ranks', board: 'season', season: 'Winter' });
    expect(casual).toMatchObject({ ranks: [{ name: 'Alte Anzeige', wins: 1, best: 62, rating: null }] });
    expect(elo).toMatchObject({ ranks: [
      { name: 'Schnell', races: 1, wins: 1, rating: 1516 }, { name: 'Abgebrochen', races: 1, wins: 0, best: null, rating: 1484 },
    ] });
    expect(season).toMatchObject({ ranks: elo.type === 'ranks' ? elo.ranks : [] });
    expect(await request({ type: 'ranks', board: 'season', season: 'Fruehling' })).toMatchObject({ ranks: [] });
    expect(await request({ type: 'profile', player: 'a' })).toMatchObject({
      profile: { races: 2, wins: 2, metres: 1300, seconds: 127, history: [{ ranked: true }, { ranked: false }] },
    });
    const track = 'nordschleife';
    const ring = { ...race, track, rows: [{ ...win, best: 620, time: 623, seconds: 623, metres: 20832 }, dnf] } satisfies ResultJob;
    await request({ ...ring, id: 'ring-1' });
    await request({ ...ring, id: 'ring-2', season: null });
    for (const board of ['casual', 'season', 'elo'] as const) {
      expect(await request({ type: 'ranks', track, board, season: 'Winter' })).toMatchObject({
        track, ranks: [{ races: 1, best: 620, rating: board === 'casual' ? null : 1516 }, { best: null }],
      });
    }
    expect(await request({ type: 'profile', track, player: 'a' })).toMatchObject({ profile: { races: 2, best: 620, rating: 1516 } });
    expect(await request({ type: 'profile', player: 'a' })).toMatchObject({ profile: { races: 2, best: 59, rating: 1516 } });
  } finally {
    await worker.terminate();
    await rm(directory, { recursive: true, force: true });
  }
});
