import { parentPort, workerData } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import type { Board, Profile, Rank } from '../src/net/protocol.ts';
import { trackVersion } from '../src/track/track.ts';
import type { TrackId } from '../src/track/track.ts';
import { eloChanges } from './elo.ts';

export interface ResultRow {
  player: string; name: string; place: number; best: number | null; time: number | null;
  seconds: number; metres: number; avatar?: string;
}
export type ResultJob =
  | { type: 'save'; id: string; rows: ResultRow[]; season: string | null; track?: TrackId }
  | { type: 'ranks'; board: Board; season: string; track?: TrackId }
  | { type: 'profile'; player: string; track?: TrackId }
  | { type: 'ban'; key: string; member: string; name: string | null };
export interface Ban { player: string; name: string }
export type ResultReply =
  | { type: 'ready'; bans: Ban[] }
  | { type: 'saved'; id: string }
  | { type: 'ranks'; board: Board; season: string; ranks: Rank[]; track: TrackId }
  | { type: 'profile'; profile: Profile; track: TrackId }
  | { type: 'ban'; key: string; ok: boolean }
  | { type: 'error'; id?: string };

if (!parentPort || typeof workerData !== 'string') throw new Error('Datenbank-Worker ohne Konfiguration.');
const port = parentPort;
const db = new DatabaseSync(workerData);
db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=2500; PRAGMA foreign_keys=ON;');
const version = db.prepare('PRAGMA user_version').get()?.user_version;
if (typeof version !== 'number' || version < 0 || version > 5) throw new Error('Nicht unterstützte Datenbankversion.');
if (version === 0) db.exec(`
  BEGIN;
  CREATE TABLE races (id TEXT PRIMARY KEY, completed_at INTEGER NOT NULL);
  CREATE TABLE results (
    race TEXT NOT NULL REFERENCES races(id), player TEXT NOT NULL, name TEXT NOT NULL,
    place INTEGER NOT NULL, best REAL, time REAL, PRIMARY KEY(race, player)
  );
  CREATE INDEX results_player ON results(player);
  PRAGMA user_version=1;
  COMMIT;
`);
if (version === 0 || version === 1) db.exec(`
  BEGIN;
  ALTER TABLE races ADD COLUMN season TEXT;
  ALTER TABLE results ADD COLUMN seconds REAL NOT NULL DEFAULT 0;
  ALTER TABLE results ADD COLUMN metres REAL NOT NULL DEFAULT 0;
  UPDATE results SET seconds=coalesce(time, 0);
  CREATE INDEX races_season ON races(season);
  CREATE TABLE ratings (scope TEXT NOT NULL, player TEXT NOT NULL, rating REAL NOT NULL, PRIMARY KEY(scope, player));
  CREATE INDEX rating_order ON ratings(scope, rating DESC);
  CREATE TABLE rating_history (
    race TEXT NOT NULL REFERENCES races(id), scope TEXT NOT NULL, player TEXT NOT NULL,
    previous REAL NOT NULL, change REAL NOT NULL, PRIMARY KEY(race, scope, player)
  );
  PRAGMA user_version=2;
  COMMIT;
`);
if (version < 3) db.exec(`
  BEGIN;
  CREATE TABLE bans (player TEXT PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE moderation_actions (id INTEGER PRIMARY KEY, player TEXT NOT NULL, blocked INTEGER NOT NULL, at INTEGER NOT NULL);
  PRAGMA user_version=3;
  COMMIT;
`);
if (version < 4) db.exec(`
  BEGIN;
  ALTER TABLE results ADD COLUMN avatar TEXT;
  PRAGMA user_version=4;
  COMMIT;
`);
if (version < 5) db.exec(`
  BEGIN;
  ALTER TABLE races ADD COLUMN track TEXT NOT NULL DEFAULT 'ridge';
  ALTER TABLE races ADD COLUMN revision TEXT NOT NULL DEFAULT '1';
  CREATE INDEX races_track ON races(track, revision, season);
  PRAGMA user_version=5;
  COMMIT;
`);

const insert = db.prepare('INSERT OR IGNORE INTO races (id, completed_at, season, track, revision) VALUES (?, unixepoch(), ?, ?, ?)');
const result = db.prepare('INSERT INTO results (race, player, name, place, best, time, seconds, metres, avatar) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
const getRating = db.prepare('SELECT rating FROM ratings WHERE scope=? AND player=?');
const updateRating = db.prepare(`INSERT INTO ratings VALUES (?, ?, ?)
  ON CONFLICT(scope, player) DO UPDATE SET rating=excluded.rating`);
const ratingEvent = db.prepare('INSERT INTO rating_history VALUES (?, ?, ?, ?, ?)');
const rankings = db.prepare(`
  WITH eligible AS (
    SELECT a.rowid AS result_id, a.* FROM results a JOIN races r ON r.id=a.race
    WHERE r.track=? AND r.revision=? AND CASE ? WHEN 'casual' THEN r.season IS NULL WHEN 'elo' THEN r.season IS NOT NULL ELSE r.season=? END
  )
  SELECT (SELECT name FROM eligible b WHERE b.player=a.player ORDER BY result_id DESC LIMIT 1) AS name,
    (SELECT avatar FROM eligible b WHERE b.player=a.player ORDER BY result_id DESC LIMIT 1) AS avatar,
    count(*) AS races, sum(place=1 AND time IS NOT NULL) AS wins, min(best) AS best, rt.rating
  FROM eligible a LEFT JOIN ratings rt ON rt.scope=? AND rt.player=a.player
  GROUP BY a.player ORDER BY rt.rating DESC NULLS LAST, wins DESC, best ASC NULLS LAST, a.player LIMIT 50
`);
const driverStats = db.prepare(`SELECT count(*) AS races, count(time) AS finishes,
  sum(place=1 AND time IS NOT NULL) AS wins, sum(place<=3 AND time IS NOT NULL) AS podiums,
  min(best) AS best, avg(CASE WHEN time IS NOT NULL THEN place END) AS average,
  sum(seconds) AS seconds, sum(metres) AS metres FROM results JOIN races ON races.id=results.race
  WHERE player=? AND track=? AND revision=?`);
const history = db.prepare(`SELECT completed_at AS ended, season IS NOT NULL AS ranked, place, time, best
  FROM results JOIN races ON races.id=results.race WHERE player=? AND track=? AND revision=?
  ORDER BY completed_at DESC, results.rowid DESC LIMIT 20`);
const banList = db.prepare('SELECT player, name FROM bans');
const banUpsert = db.prepare(`INSERT INTO bans VALUES (?, ?) ON CONFLICT(player) DO UPDATE SET name=excluded.name`);
const banRemove = db.prepare('DELETE FROM bans WHERE player=?');
const audit = db.prepare('INSERT INTO moderation_actions (player, blocked, at) VALUES (?, ?, unixepoch())');
function numberOrNull(value: unknown) { return typeof value === 'number' ? value : null; }
function transaction(run: () => void) {
  db.exec('BEGIN IMMEDIATE');
  try { run(); db.exec('COMMIT'); }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}
port.on('message', (job: ResultJob) => {
  const reply = (value: ResultReply) => port.postMessage(value);
  try {
    const track = job.type === 'ban' ? 'ridge' : job.track ?? 'ridge';
    const revision = trackVersion(track);
    // Preserve existing Ridge Elo keys, including historical seasons.
    const ratingScope = (scope: string) => track === 'ridge' ? scope : `${track}:${revision}:${scope}`;
    if (job.type === 'ranks') {
      const scope = job.board === 'casual' ? '' : job.board === 'elo' ? '*' : job.season;
      const ranks = rankings.all(track, revision, job.board, job.season, ratingScope(scope)).map(row => ({
        name: String(row.name), avatar: typeof row.avatar === 'string' ? row.avatar : undefined, races: Number(row.races), wins: Number(row.wins),
        best: numberOrNull(row.best), rating: numberOrNull(row.rating),
      }));
      reply({ type: 'ranks', ranks, board: job.board, season: job.season, track });
    } else if (job.type === 'profile') {
      const { player } = job, stats = driverStats.get(player, track, revision);
      if (!stats) throw new Error('Profilabfrage ohne Aggregat.');
      reply({ type: 'profile', track, profile: {
        races: Number(stats.races), finishes: Number(stats.finishes), wins: Number(stats.wins), podiums: Number(stats.podiums),
        best: numberOrNull(stats.best), average: numberOrNull(stats.average), seconds: Number(stats.seconds),
        metres: Number(stats.metres), rating: numberOrNull(getRating.get(ratingScope('*'), player)?.rating),
        history: history.all(player, track, revision).map(row => ({ ended: Number(row.ended), ranked: !!row.ranked, place: Number(row.place),
          time: numberOrNull(row.time), best: numberOrNull(row.best) })),
      } });
    } else if (job.type === 'ban') {
      transaction(() => {
        if (job.name === null) banRemove.run(job.member);
        else banUpsert.run(job.member, job.name);
        audit.run(job.member, Number(job.name !== null));
      });
      reply({ type: 'ban', key: job.key, ok: true });
    } else {
      transaction(() => {
        if (insert.run(job.id, job.season, track, revision).changes) {
          for (const row of job.rows)
            result.run(job.id, row.player, row.name, row.place, row.best, row.time, row.seconds, row.metres, row.avatar ?? null);
          if (job.season && job.rows.length >= 2 && job.rows.some(row => row.time !== null)) for (const scope of [ratingScope('*'), ratingScope(job.season)]) {
            const drivers = job.rows.map(row => ({ ...row, rating: Number(getRating.get(scope, row.player)?.rating ?? 1500) }));
            const changes = eloChanges(drivers);
            for (const [i, driver] of drivers.entries()) {
              updateRating.run(scope, driver.player, driver.rating + changes[i]);
              ratingEvent.run(job.id, scope, driver.player, driver.rating, changes[i]);
            }
          }
        }
      });
      reply({ type: 'saved', id: job.id });
    }
  } catch (error) {
    console.error('SQLite-Vorgang fehlgeschlagen:', error);
    if (job.type === 'ban') reply({ type: 'ban', key: job.key, ok: false });
    else reply({ type: 'error', id: job.type === 'save' ? job.id : undefined });
  }
});
port.postMessage({ type: 'ready', bans: banList.all().map(row => ({ player: String(row.player), name: String(row.name) })) } satisfies ResultReply);
