import assert from 'node:assert/strict';
import { Race, defaultOptions } from '../src/game/race.ts';
import { Track } from '../src/track/track.ts';

const start = performance.now();
const track = new Track('nordschleife');
const race = new Race(track, { ...defaultOptions, opponents: 9, laps: 3, difficulty: 'Expert', seed: 201,
  environment: process.argv.includes('--rain') ? 'Rain' : 'Clear' }, 0);
const controls = new Map();
const times = race.cars.map(() => [] as number[]);
let badPositions = 0, airborne = 0, topSpeed = 0, maxStepMs = 0, slowSteps = 0;
const ready = performance.now();
race.profile = true;
while (!race.finished && race.clock < 3600) {
  const before = performance.now();
  race.step(undefined, controls);
  const ms = performance.now() - before;
  maxStepMs = Math.max(maxStepMs, ms);
  if (ms > 1000 / 120) slowSteps++;
  for (const car of race.cars) {
    const { s, lateral, y } = car.projection;
    if (!(s >= 0 && s < track.length && Math.abs(lateral) < track.railAt(s) &&
        car.y >= y - 0.001 && car.y - y < 3 && Number.isFinite(car.x + car.z + car.speed + car.progress))) badPositions++;
    if (car.air > 0) airborne++;
    topSpeed = Math.max(topSpeed, car.speed * 3.6);
    if (car.laps > times[car.id].length) times[car.id].push(+car.last.toFixed(3));
  }
}
const elapsed = performance.now() - ready;
const stuck = race.drivers.reduce((count, driver) => count + driver.stuckEvents, 0);
console.log(JSON.stringify({ environment: race.options.environment, ...race.stats, stuck, badPositions, airborne, topSpeed,
  times, simulationSeconds: race.clock, initMs: ready - start, elapsedMs: elapsed, meanStepMs: elapsed / race.ticks,
  maxStepMs, slowSteps, physicsMs: race.physicsMs, aiMs: race.aiMs, heapMiB: process.memoryUsage().heapUsed / 2 ** 20 }));
assert.ok(race.allFinished && times.length >= 10 && times.every(laps => laps.length === 3 && laps.every(t => t > 300)));
assert.equal(race.stats.invalidLaps + race.stats.missedCheckpoints + badPositions + race.stats.recoveries + stuck, 0);
