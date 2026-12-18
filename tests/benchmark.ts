import { Race, defaultOptions } from '../src/game/race.ts';
import type { Difficulty } from '../src/ai/driver.ts';
import { Track } from '../src/track/track.ts';

const seeds = Number(process.argv[2] ?? 100);
if (!Number.isSafeInteger(seeds) || seeds < 1) throw new Error('Provide a positive number of seeds.');
const start = performance.now(), track = new Track();
const difficulties: Difficulty[] = ['Rookie', 'Professional', 'Expert'];
const summary = { races: seeds, completed: 0, countedLaps: 0, lapSeconds: 0, collisions: 0,
  stuck: 0, recoveries: 0, offTrack: 0, invalidLaps: 0, simulationSeconds: 0 };
const failed: number[] = [];
for (let seed = 1; seed <= seeds; seed++) {
  const race = new Race(track, { ...defaultOptions, mode: 'watch', seed, difficulty: difficulties[(seed - 1) % 3] }, 0);
  while (!race.finished && race.clock < 300) race.step();
  if (race.allFinished && race.cars.every(car => car.laps === 3)) summary.completed++;
  else {
    failed.push(seed);
    if (failed.length <= 3) console.error({ seed, cars: race.cars.map(c => [c.id, c.laps, Math.round(c.progress),
      Math.round(c.speed), Number(c.projection.lateral.toFixed(1)), race.drivers[c.id].state]) });
  }
  summary.countedLaps += race.stats.totalLaps;
  summary.lapSeconds += race.stats.lapSeconds;
  summary.collisions += race.stats.collisions;
  summary.stuck += race.drivers.reduce((n, d) => n + d.stuckEvents, 0);
  summary.recoveries += race.stats.recoveries;
  summary.offTrack += race.stats.offTrack;
  summary.invalidLaps += race.stats.invalidLaps;
  summary.simulationSeconds += race.clock;
}
console.log(JSON.stringify({ ...summary, completionPercent: summary.completed / seeds * 100,
  meanLapSeconds: summary.countedLaps ? summary.lapSeconds / summary.countedLaps : null,
  collisionsPerRace: summary.collisions / seeds,
  wallSeconds: (performance.now() - start) / 1000, failed }, null, 2));
if (summary.completed / seeds < 0.99 || summary.invalidLaps) process.exitCode = 1;
