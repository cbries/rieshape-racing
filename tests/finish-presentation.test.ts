import { Mesh } from 'three';
import { expect, it } from 'vitest';
import { defaultOptions, Race } from '../src/game/race.ts';
import { FinishFlag, showFinishFlag } from '../src/rendering/finish-flag.ts';
import { Track } from '../src/track/track.ts';
import { Hud } from '../src/ui/hud.ts';

it('aktualisiert die angezeigte Runde direkt beim Überfahren der Zeitmesslinie', () => {
  const race = new Race(new Track(), { ...defaultOptions, mode: 'time', laps: 2 }, 0);
  race.autoplay = true;
  const lap = { textContent: '' };
  const hud = Object.create(Hud.prototype) as Hud;
  Object.defineProperty(hud, 'lap', { value: lap });
  const update = () => hud.updateLap(race, 0);
  update();
  expect(lap.textContent).toBe('01 / 02');
  expect(showFinishFlag(race, race.player)).toBe(false);
  for (let i = 0; i < 120 * 120; i++) {
    const before = race.player.progress;
    race.step();
    if (race.player.laps === 1) {
      expect(before).toBeLessThan(race.track.length);
      expect(race.player.progress).toBeGreaterThanOrEqual(race.track.length);
    }
    update();
    if (race.player.laps === 1) break;
  }
  expect(race.player.laps).toBe(1);
  expect(lap.textContent).toBe('02 / 02');
  expect(showFinishFlag(race, race.player)).toBe(true);
  race.player.laps = 2;
  update();
  expect(lap.textContent).toBe('02 / 02');
});

it('zeigt und bewegt die Zielflagge nur in der letzten Runde eines gestarteten Rennens', () => {
  const race = new Race(new Track(), { ...defaultOptions, mode: 'time', laps: 2 }, 1);
  const flag = new FinishFlag();
  expect(showFinishFlag(race, race.player)).toBe(false);
  race.player.laps = 1;
  expect(showFinishFlag(race, race.player)).toBe(false);
  while (race.countdown) race.step();
  expect(showFinishFlag(race, race.player)).toBe(true);
  flag.update(true, 0);
  const cloth = flag.group.children[1];
  expect(cloth).toBeInstanceOf(Mesh);
  if (!(cloth instanceof Mesh)) throw new Error('Flaggentuch fehlt');
  const positions = cloth.geometry.getAttribute('position');
  const original = Array.from(positions.array);
  flag.update(true, 0.25);
  expect(Array.from(positions.array)).not.toEqual(original);
  expect(flag.group.rotation.z).not.toBe(0);
  flag.update(true, 1, true);
  expect(flag.group.rotation.z).toBe(0);
  const reduced = Array.from(positions.array);
  flag.update(true, 2, true);
  expect(Array.from(positions.array)).toEqual(reduced);
  flag.update(false, 2);
  expect(flag.group.visible).toBe(false);
  const practice = new Race(race.track, { ...defaultOptions, mode: 'practice', laps: 1 }, 0);
  practice.player.laps = 10;
  expect(showFinishFlag(practice, practice.player)).toBe(false);
  const lap = { textContent: '' }, hud = Object.create(Hud.prototype) as Hud;
  Object.defineProperty(hud, 'lap', { value: lap });
  hud.updateLap(practice, 0);
  expect(lap.textContent).toBe('11 / ∞');
});
