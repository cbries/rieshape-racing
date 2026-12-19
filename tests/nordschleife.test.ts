import { expect, it } from 'vitest';
import { angle } from '../src/core/math.ts';
import { LapGhost, validTrace } from '../src/game/ghost.ts';
import { Race, defaultOptions } from '../src/game/race.ts';
import { integrate, projectSurface, STEP } from '../src/physics/physics.ts';
import { Track } from '../src/track/track.ts';
import { controls } from '../src/vehicles/car.ts';

const track = new Track('nordschleife');
const solo = () => new Race(track, { ...defaultOptions, mode: 'time', laps: 1 }, 0);

it('follows the clockwise T13 loop through surveyed UTM landmarks, including the seam', () => {
  let distance = 0, area = 0, gap = 0;
  for (const [i, p] of track.nodes.entries()) {
    const q = track.node(i + 1);
    const step = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
    gap = Math.max(gap, Math.abs(step - 2));
    distance += step;
    area += p.x * q.z - p.z * q.x;
  }
  expect(distance).toBeCloseTo(20832, 0);
  expect(gap).toBeLessThan(0.05);
  expect(area / 2).toBeGreaterThan(16e6);
  expect(Math.abs(angle(track.node(-1).h - track.node(0).h))).toBeLessThan(0.02);
  const heights = track.nodes.map(p => p.y);
  expect(Math.max(...heights) - Math.min(...heights)).toBeCloseTo(293, 0);
  const landmarks = [
    ['T13', 354111, 5578252], ['Schwedenkreuz', 352510, 5579730], ['Breidscheid', 353894, 5582541],
    ['Bergwerk', 354933, 5582949], ['Caracciola-Karussell', 356782, 5581963], ['Brünnchen', 358067, 5581787],
    ['Pflanzgarten', 357843, 5581456], ['Döttinger Höhe', 356503, 5579776], ['Hohenrain', 354511, 5578422],
  ] as const;
  let previous = -1;
  for (const [name, east, north] of landmarks) {
    const section = track.sections.find(s => s.name === name);
    if (!section) throw new Error(name);
    expect(section.s).toBeGreaterThan(previous);
    previous = section.s;
    const p = track.at(section.s);
    expect(Math.hypot(p.x + 355000 - east, 5580000 - p.z - north)).toBeLessThan(6);
  }
  expect(track.nodes.filter(p => p.s > 17900 && p.s < 19100).every(p => Math.abs(p.curvature) < 0.001)).toBe(true);
});

function launch(s: number, speed: number, lateral = 0, c = solo().player) {
  track.point(s, lateral, c);
  c.projection.index = Math.floor(s / track.step);
  projectSurface(c, track);
  c.progress = c.projection.s;
  c.speed = speed; c.vx = Math.sin(c.h) * speed; c.vz = Math.cos(c.h) * speed;
  c.input.throttle = 1;
  return c;
}

it('reduces drag on Döttinger Höhe only behind a nearby car in the same lane', () => {
  function speedBehind(gap: number, lateral: number) {
    const race = new Race(track, { ...defaultOptions, opponents: 1 }, 0);
    const follower = launch(18100, 58, 0, race.player);
    const leader = launch(18100 + gap, 58, lateral, race.cars[1]);
    race.step(undefined, new Map([[0, follower.input], [1, leader.input]]));
    return follower.speed;
  }
  const free = speedBehind(40, 0);
  expect(speedBehind(12, 0)).toBeGreaterThan(free);
  expect(speedBehind(12, 3)).toBe(free);
});

it('projects onto the banked concrete, upper asphalt and the actual guardrail', () => {
  const low = launch(12040, 16, 2.5), high = launch(12040, 16, -3);
  expect(low.surface).toBe('concrete');
  expect(high.surface).toBe('asphalt');
  expect(high.y - low.y).toBeGreaterThan(1.8);
  const s = 18200, rail = track.railAt(s);
  const c = launch(s, 0, rail - 0.9);
  c.vx = Math.cos(c.h) * 8; c.vz = -Math.sin(c.h) * 8;
  expect(integrate(c, track, STEP)).toBe(true);
  expect(c.projection.lateral).toBeCloseTo(rail - 0.99, 1);
});

it('responds to grade, compresses in Fuchsröhre and lands after the Pflanzgarten crest', () => {
  const down = launch(4480, 10), up = launch(12840, 10), dip = launch(4696, 49), crest = launch(15706, 69);
  let height = 0, compression = 0;
  for (let i = 0; i < 120; i++) {
    for (const car of [down, up, dip, crest]) integrate(car, track, STEP);
    compression = Math.max(compression, dip.compression);
    height = Math.max(height, crest.y - crest.projection.y);
    expect(crest.y).toBeGreaterThanOrEqual(crest.projection.y);
  }
  expect(down.speed - up.speed).toBeGreaterThan(2);
  expect(compression).toBeGreaterThan(0.4);
  expect(height).toBeGreaterThan(0.01);
  expect(crest.air).toBe(0);
  expect(crest.y).toBe(crest.projection.y);
});

it('rejects a shortcut even when a new projection hint would place the car at the finish', () => {
  const race = solo(), car = race.player;
  race.autoplay = true;
  for (let i = 0; i < 480; i++) race.step();
  const before = car.progress;
  track.point(-2, 0, car);
  car.projection.index = track.nodes.length - 1;
  race.step();
  expect(race.stats.missedCheckpoints).toBe(1);
  expect(car.progress).toBe(before);
  expect(car.best).toBe(Infinity);
  for (let i = 0; i < 120 * 780 && !race.stats.invalidLaps; i++) race.step();
  expect(race.stats.invalidLaps).toBe(1);
  expect(car.laps).toBe(0);
  expect(car.best).toBe(Infinity);
});

it('times each section and sector once, ignores a withdrawn starter and records a playable best lap', () => {
  const race = new Race(track, { ...defaultOptions, opponents: 1, laps: 1, difficulty: 'Expert' }, 0);
  const car = race.player, ghost = new LapGhost();
  race.ghost = ghost;
  race.withdraw(1);
  const sections: number[] = [], sectors: number[] = [];
  const bots = new Map();
  let check: { elapsed: number; x: number; y: number; z: number } | undefined;
  for (let i = 0; !race.finished && i < 120 * 750; i++) {
    const section = car.section, sector = car.sector;
    race.step(undefined, bots);
    if (car.section !== section) sections.push(car.sectionTime);
    if (car.sector !== sector) sectors.push(car.sectorTime);
    if (car.surface === 'concrete' && !check) check = { elapsed: race.clock - car.lapStart, x: car.x, y: car.y, z: car.z };
  }
  expect(race.finished).toBe(true);
  expect(race.stats.recoveries).toBe(0);
  expect(sections).toHaveLength(track.sections.length);
  expect(sectors).toHaveLength(3);
  for (const parts of [sections, sectors]) {
    expect(Math.min(...parts)).toBeGreaterThan(0);
    expect(parts.reduce((a, b) => a + b, 0)).toBeCloseTo(car.last, 6);
  }
  expect(validTrace(ghost.completed)).toBe(true);
  const replay = new LapGhost(ghost.completed);
  expect(replay.pose(track, -1)).toBeUndefined();
  if (!check) throw new Error('Kein Betonkontakt im Karussell.');
  const pose = replay.pose(track, check.elapsed);
  if (!pose) throw new Error('Ghost fehlt im Karussell.');
  expect(Math.hypot(pose.x - check.x, pose.y - check.y, pose.z - check.z)).toBeLessThan(0.25);
  expect(replay.pose(track, car.last + 1)).toBeUndefined();
});

it('does not award another split when reversing and crossing the same section twice', () => {
  const race = solo(), car = race.player;
  race.autoplay = true;
  while (car.progress < 107 && race.clock < 20) race.step();
  expect(car.sectionTime).toBeGreaterThan(0);
  const first = car.sectionTime;
  race.autoplay = false;
  for (const speed of [-6, 6]) {
    car.vx = Math.sin(car.h) * speed; car.vz = Math.cos(car.h) * speed;
    for (let i = 0; i < (speed < 0 ? 20 : 40); i++) race.step(controls());
    expect(Math.sign(car.progress - 107)).toBe(Math.sign(speed));
  }
  expect(car.sectionTime).toBe(first);
});
