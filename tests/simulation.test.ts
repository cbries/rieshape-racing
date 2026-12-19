import { beforeEach, describe, expect, it } from 'vitest';
import { Driver, Neighbors } from '../src/ai/driver.ts';
import { angle, random } from '../src/core/math.ts';
import { defaultOptions, Race } from '../src/game/race.ts';
import { collide, projectSurface, STEP } from '../src/physics/physics.ts';
import { Track } from '../src/track/track.ts';
import { controls } from '../src/vehicles/car.ts';

const track = new Track();
type Point = { x: number; z: number };
const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
const crosses = (a: Point, b: Point, c: Point, d: Point) =>
  cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
let race: Race;
const run = (r: Race, n: number, input = controls()) => { for (let i = 0; i < n; i++) r.step(input); };
beforeEach(() => { race = new Race(track, { ...defaultOptions, mode: 'time', laps: 1 }, 0); });

describe('120-Hz-Simulation', () => {
  it('beschleunigt, bremst und dreht nicht schlagartig bei vollem Lenkeinschlag', () => {
    const c = race.player, input = controls();
    input.throttle = 1; run(race, 240, input);
    expect(c.speed).toBeGreaterThan(17);
    expect(c.progress).toBeGreaterThan(10);
    const heading = c.h;
    input.steer = 0.7; run(race, 35, input);
    expect(angle(c.h - heading)).toBeGreaterThan(0.035);
    expect(angle(c.h - heading)).toBeLessThan(0.26);
    expect(c.slip).toBeLessThan(-0.15);
    input.throttle = 0; input.steer = 0; input.brake = 1;
    const speed = c.speed; run(race, 70, input);
    expect(speed - c.speed).toBeGreaterThan(7.5);
  });

  it.each([
    ['asphalt', 0, 'Clear'],
    ['gravel', track.width + 2.2, 'Rain'],
    ['grass', track.width + 5.3, 'Rain'],
  ] as const)('bremst auf %s erst vorwärts und fährt dann wirksam rückwärts', (surface, lateral, environment) => {
    const r = new Race(track, { ...defaultOptions, mode: 'time', environment }, 0), car = r.player;
    track.point(40, lateral, car);
    car.projection.index = Math.floor(40 / track.step);
    projectSurface(car, track);
    expect(car.surface).toBe(surface);
    car.vx = 4 * Math.sin(car.h); car.vz = 4 * Math.cos(car.h);
    const input = { ...controls(), brake: 1 };
    run(r, 10, input);
    expect(car.speed).toBeGreaterThan(0);
    expect(car.speed).toBeLessThan(4);
    run(r, 230, input);
    expect(car.gear).toBe(-1);
    expect(car.speed).toBeLessThan(-2);
    expect(car.projection.s).toBeLessThan(39);
    expect(car.laps).toBe(0);
    input.brake = 0;
    const speed = car.speed;
    run(r, 60, input);
    expect(car.speed).toBeGreaterThan(speed);
  });

  it('unterscheidet Stoß und Abstand und überträgt Impuls auf den Unfallgegner', () => {
    const r = new Race(track, { ...defaultOptions, opponents: 1 }, 0);
    const [a, b] = r.cars;
    expect(collide(a, b)).toBe(false);
    a.h = b.h = 0; a.vz = 14; b.vz = 0;
    b.x = a.x; b.z = a.z + 3.2;
    expect(collide(a, b)).toBe(true);
    expect(a.vz).toBeLessThan(14); expect(b.vz).toBeGreaterThan(4);
    expect(b.z - a.z).toBeCloseTo(4.12, 4);
  });

  it('projiziert den Streckenübergang und zählt Startdurchfahrt nicht als Runde', () => {
    race.autoplay = true;
    run(race, 510);
    expect(race.player.lapStart).toBeGreaterThan(0);
    expect(race.player.laps).toBe(0);
    expect(race.player.projection.s).toBeGreaterThan(0);
    expect(race.player.progress).toBeGreaterThan(50);
    const before = race.player.progress;
    race.reset();
    expect(race.player.progress).toEqual(before);
    expect(race.player.laps).toBe(0);
    run(race, 120 * 100);
    expect(race.finished).toBe(true);
    expect(race.player.laps).toBe(1);
    expect(race.player.best).toBeGreaterThan(40);
    expect(race.stats.invalidLaps).toBe(0);
  });

  it('bremst im Profil schon vor Kurven und hält die Fahrbahn durchgängig gleich breit', () => {
    const p = track.nodes.find(n => n.braking && Math.abs(n.curvature) < 0.004 && n.speed < 35);
    expect(p).toBeDefined();
    const left = { x: 0, y: 0, z: 0, h: 0 }, right = { ...left };
    const edges = [-track.width, track.width].map(side => track.nodes.map(n => ({ ...track.point(n.s, side, side < 0 ? left : right) })));
    for (let i = 0; i < track.nodes.length; i++) {
      const a = edges[0][i], b = edges[1][i];
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeCloseTo(2 * track.width, 5);
      for (const [j, c] of edges[0].entries()) {
        const d = edges[0][(j + 1) % edges[0].length];
        if (crosses(a, b, c, d))
          expect(Math.min(Math.abs(i - j), track.nodes.length - Math.abs(i - j))).toBeLessThanOrEqual(1);
      }
    }
  });

  it.each(['pine', 'summit', 'nordschleife'] as const)('hat keine sich kreuzenden Leitplanken auf %s', id => {
    const localTrack = new Track(id), point = { x: 0, y: 0, z: 0, h: 0 };
    const rails = [-1, 1].map(side =>
      localTrack.nodes.map(node => ({ ...localTrack.point(node.s, side * node.rail, point) })));
    const segments = rails.flatMap(rail => rail.map((a, i) => {
      const b = rail[(i + 1) % rail.length];
      return { a, b, min: Math.min(a.x, b.x), max: Math.max(a.x, b.x) };
    })).sort((a, b) => a.min - b.min);
    for (const [i, { a, b, max }] of segments.entries()) {
      for (let j = i + 1; j < segments.length && segments[j].min <= max; j++) {
        if (crosses(a, b, segments[j].a, segments[j].b)) throw new Error(`Kreuzung bei ${a.x}, ${a.z}`);
      }
    }
  });
});

describe('KI und Rennleitung', () => {
  it('überholt auf freier Seite, verfolgt bei gesperrtem Korridor und erkennt Stillstand', () => {
    const r = new Race(track, { ...defaultOptions, opponents: 3 }, 0);
    const [car, lead, left, right] = r.cars, neighbors = new Neighbors();
    function put(c: typeof car, s: number, lateral: number, speed: number) {
      track.point(s, lateral, c); c.projection.index = Math.floor(s / track.step); projectSurface(c, track);
      c.progress = s; c.speed = speed; c.vx = Math.sin(c.h) * speed; c.vz = Math.cos(c.h) * speed;
    }
    put(car, 76, 0, 27); put(lead, 99, 0, 22); put(left, 75, -3.8, 24); put(right, 76, 3.8, 24);
    const driver = new Driver(track, 'Expert', random(7), 0);
    neighbors.rebuild([car, lead, left]); driver.decide(car, neighbors, 1 / 15);
    expect(driver.state).toBe('pass-right');
    neighbors.rebuild(r.cars);
    const blocked = new Driver(track, 'Expert', random(7), 0);
    blocked.decide(car, neighbors, 1 / 15);
    expect(blocked.state).toBe('follow');
    car.speed = 0;
    for (let i = 0; i < 40; i++) blocked.decide(car, neighbors, 1 / 15);
    expect(blocked.state).toBe('unstick'); expect(blocked.stuckEvents).toBe(1);
  });

  it('beendet ein komplettes Acht-Fahrzeuge-Rennen und reproduziert Zeiten nach Neustart', () => {
    const options = { ...defaultOptions, mode: 'watch', difficulty: 'Expert', laps: 1, seed: 201 } as const;
    const first = new Race(track, options, 0), second = new Race(track, options, 0);
    run(first, 120 * 105);
    expect(first.allFinished).toBe(true);
    expect(first.cars.every(c => c.laps === 1)).toBe(true);
    expect(first.order.map(c => c.finish)).toEqual(first.cars.map(c => c.finish).sort((a, b) => a - b));
    expect(first.cars.every(c => c.resets === 0)).toBe(true);
    expect(second.clock).toBe(0); expect(second.order[0].id).toBe(0);
    run(second, 120 * 105);
    expect(second.order.map(c => c.finish)).toEqual(first.order.map(c => c.finish));
  });

  it.each(['pine', 'summit'] as const)('fährt mit acht KI-Autos gültige Runden auf %s', id => {
    const localTrack = new Track(id);
    const r = new Race(localTrack, { ...defaultOptions, mode: 'watch', laps: 2, seed: 201 }, 0);
    run(r, 120 * 180);
    expect(r.allFinished).toBe(true);
    expect(r.stats.totalLaps).toBe(16);
    expect(r.stats.invalidLaps).toBe(0);
    expect(r.stats.recoveries).toBe(0);
  });
});
