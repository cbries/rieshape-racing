import { Group, MeshPhysicalMaterial } from 'three';
import { expect, it, vi } from 'vitest';
import { defaultOptions, Race } from '../src/game/race.ts';
import { circuit, monacoSites, paint } from '../src/rendering/circuit.ts';
import { blocked, covered, decode, inside, keepOutDistance } from '../src/rendering/monaco.ts';
import city from '../src/track/monaco-city.json' with { type: 'json' };
import { Track } from '../src/track/track.ts';

vi.mock('../src/rendering/eifel.ts', () => ({ Eifel: class {} }));

const footprints = (rings: readonly number[][], from = 0) => {
  const shapes = rings.map(data => {
    const ring = decode(data, from), box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < ring.length; i += 2) {
      box[0] = Math.min(box[0], ring[i]); box[1] = Math.min(box[1], ring[i + 1]);
      box[2] = Math.max(box[2], ring[i]); box[3] = Math.max(box[3], ring[i + 1]);
    }
    return { ring, box };
  });
  return (x: number, z: number) => shapes.some(({ ring, box }) =>
    x >= box[0] && z >= box[1] && x <= box[2] && z <= box[3] && inside(ring, x, z));
};

it('lädt Streckenlänge, Abschnitte, Tunnel und die enge Fairmont-Haarnadel', () => {
  const track = new Track('monaco');
  expect(track.length).toBe(3337);
  expect(track.sections.map(section => section.name)).toEqual([
    'Start/Ziel', 'Sainte-Dévote', 'Beau Rivage', 'Massenet', 'Casino Square',
    'Mirabeau Haute', 'Fairmont Hairpin', 'Mirabeau Bas', 'Portier', 'Tunnel',
    'Nouvelle Chicane', 'Tabac', 'Piscine', 'La Rascasse', 'Antony Noghès',
  ]);
  expect(track.tunnel).toEqual({ start: 1465, end: 1882 });

  const hairpin = Array.from({ length: 21 }, (_, k) => track.at(1126 + k));
  expect(track.at(1150).width).toBeLessThan(4.1);
  expect(Math.max(...hairpin.map(point => Math.abs(point.curvature)))).toBeGreaterThan(0.05);
  expect(Math.min(...hairpin.map(point => point.speed))).toBeLessThan(12);
});

it('führt Fahrbahnrand und Leitplanken ohne Knick oder Rückwärtsfalte', () => {
  const track = new Track('monaco'), p = { x: 0, y: 0, z: 0, h: 0 }, q = { x: 0, y: 0, z: 0, h: 0 };
  const folds: string[] = [];
  for (let i = 0; i < track.nodes.length; i++) {
    const a = track.node(i), b = track.node(i + 1);
    expect(Math.abs(b.width - a.width), `Breitensprung bei ${i * track.step} m`).toBeLessThan(0.1);
    for (const side of [-1, 1]) for (const [lateralA, lateralB] of [[a.width, b.width], [a.rail + 1, b.rail + 1]]) {
      track.point(i * track.step, side * lateralA, p);
      track.point((i + 1) * track.step, side * lateralB, q);
      if ((q.x - p.x) * Math.sin(a.h) + (q.z - p.z) * Math.cos(a.h) < 0.4) folds.push(`${i * track.step} m`);
    }
  }
  expect(folds).toEqual([]);
});

it('steigt wie das Original vom Hafen zum Casino, ohne Rampen steiler als 12 %', () => {
  const track = new Track('monaco');
  expect(track.at(911).y - track.at(0).y).toBeGreaterThan(40);
  expect(Math.max(...track.nodes.map(node => Math.abs(node.grade)))).toBeLessThan(0.12);
});

it('baut die Stadt aus OSM-Daten: Häuser neben der Fahrbahn, Hafenwasser, Tribüne auf freiem Kai, wenig Grün', () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => undefined }) }) });
  const track = new Track('monaco'), surface = paint(0x808080);
  const { scenery } = circuit(track, new Group(), { asphalt: new MeshPhysicalMaterial(), gravel: surface, grass: surface,
    pitAsphalt: surface, sideMaterial: surface, rock: surface });
  vi.unstubAllGlobals();
  if (!scenery) throw new Error('Monaco ohne Stadtmodell');
  expect(scenery.counts.buildings).toBeGreaterThan(1500);
  expect(scenery.counts.boats).toBeGreaterThan(100);

  const house = footprints(city.buildings, 2), point = { x: 0, y: 0, z: 0, h: 0 };
  for (let i = 0; i < track.nodes.length; i++) {
    const s = i * track.step;
    for (const side of [-1, -0.5, 0, 0.5, 1]) {
      track.point(s, side * track.railAt(s), point);
      if (house(point.x, point.z)) expect(covered(track, s), `Haus auf der Fahrbahn bei s = ${s.toFixed(1)}`).toBe(true);
    }
  }
  expect(covered(track, 1430)).toBe(true);
  expect(covered(track, 1400)).toBe(false);

  const [stand] = monacoSites(track).keepOut, c = Math.cos(stand.h), sin = Math.sin(stand.h);
  expect(city.buildings.some(building => blocked(decode(building, 2), [stand]))).toBe(false);
  for (const [u, v] of [[1, 1], [1, -1], [-1, 1], [-1, -1]])
    expect(scenery.isWater(stand.x + c * u * stand.halfLat + sin * v * stand.halfAlong,
      stand.z - sin * u * stand.halfLat + c * v * stand.halfAlong)).toBe(false);
  for (let s = 2790; s <= 2838; s += 2) {
    track.point(s, track.railAt(s), point);
    expect(keepOutDistance(stand, point.x, point.z)).toBeGreaterThan(1.5);
  }
  const harbour = scenery.waterDistance(2814, 1, 0, 80);
  expect(harbour).toBeGreaterThan(track.railAt(2814) + 2 * stand.halfLat);
  expect(harbour).toBeLessThan(60);

  const park = footprints(city.parks);
  let land = 0, green = 0;
  for (let i = 0; i < track.nodes.length; i += 3) {
    const s = i * track.step;
    for (const side of [-1, 1]) for (let lateral = track.railAt(s) + 4; lateral <= 80; lateral += 4) {
      track.point(s, side * lateral, point);
      if (scenery.isWater(point.x, point.z)) continue;
      land++;
      if (park(point.x, point.z)) green++;
    }
  }
  expect(green / land).toBeLessThan(0.2);
});

it('bringt acht KI-Autos über eine Runde ohne Resets oder ungültige Checkpoints', () => {
  const track = new Track('monaco');
  const race = new Race(track, { ...defaultOptions, mode: 'watch', difficulty: 'Professional', laps: 1, seed: 42 }, 0);
  for (let tick = 0; tick < 120 * 500 && !race.finished; tick++) race.step();

  expect(race.allFinished).toBe(true);
  expect(race.cars.every(car => car.laps === 1 && car.resets === 0)).toBe(true);
  expect(race.stats.invalidLaps).toBe(0);
  expect(race.stats.missedCheckpoints).toBe(0);
});
