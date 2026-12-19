import { expect, it } from 'vitest';
import { defaultOptions, Race } from '../src/game/race.ts';
import { childAssist } from '../src/input/child-assist.ts';
import { projectSurface, STEP } from '../src/physics/physics.ts';
import { Track, trackIds } from '../src/track/track.ts';
import { controls } from '../src/vehicles/car.ts';

it.each(trackIds)('hilft auf %s auch bei Regen durch eine ganze Runde', id => {
  const track = new Track(id);
  const race = new Race(track, { ...defaultOptions, mode: 'time', laps: 1, environment: 'Rain' }, 0);
  const input = { ...controls(), throttle: 1 };
  const limit = Math.max(180, track.length / 15);
  for (let i = 0; i < 120 * limit && !race.finished; i++) {
    race.step(childAssist(input, race.player, track, race.gripAt(race.player.projection.s)));
  }
  expect(race.finished).toBe(true);
  expect(race.stats.invalidLaps).toBe(0);
  expect(race.stats.offTrack).toBe(0);
});

it('korrigiert die Spur, bremst bei Übertempo und erhält manuelle Eingaben', () => {
  const track = new Track();
  const race = new Race(track, { ...defaultOptions, mode: 'time' }, 0);
  const car = race.player, input = { ...controls(), throttle: 1 };
  track.point(40, 4, car);
  car.projection.index = Math.floor(40 / track.step);
  projectSurface(car, track);
  const guided = childAssist(input, car, track, race.grip);
  expect(guided.steer).toBeLessThan(0);
  expect(childAssist({ ...input, steer: 1 }, car, track, race.grip).steer).toBeGreaterThan(guided.steer);
  expect(guided.throttle).toBe(1);
  expect(childAssist(controls(), car, track, race.grip).throttle).toBe(0);
  car.speed = 40;
  expect(childAssist(input, car, track, race.grip)).toMatchObject({ throttle: 0, brake: 1 });
  car.speed = 0;
  expect(childAssist({ ...input, brake: 1, steer: 0.5 }, car, track, race.grip))
    .toMatchObject({ throttle: 0, brake: 1, steer: 0.5 });
});
