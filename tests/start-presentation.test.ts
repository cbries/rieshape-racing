import { AdditiveBlending, Box3, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { Director } from '../src/cameras/director.ts';
import { Race, defaultOptions } from '../src/game/race.ts';
import { Garage } from '../src/rendering/garage.ts';
import { StartLights, startCue } from '../src/rendering/start-lights.ts';
import { Track, trackIds } from '../src/track/track.ts';

vi.mock(import('../src/rendering/circuit.ts'), async importOriginal => ({
  ...await importOriginal(),
  label: () => new MeshBasicMaterial(),
}));

it('schaltet die Ampel mit der Rennuhr von Rot auf Grün und beim Neustart zurück', () => {
  const track = new Track(), lights = new StartLights();
  const activeColors = () => lights.group.children.flatMap(object =>
    object.visible && object instanceof Mesh && object.material instanceof MeshBasicMaterial &&
    object.material.blending === AdditiveBlending ? [object.material.color.getHex()] : []);
  const red = 0xff393c, green = 0x73ff66;
  const race = new Race(track, { ...defaultOptions, mode: 'time' });
  expect(activeColors()).toEqual([]);
  for (const [ticks, colors] of [[0, [red]], [120, [red, red]], [120, [red, red, red]], [120, [green, green, green]],
    [109, []]] as const) {
    for (let i = 0; i < ticks; i++) race.step();
    lights.update(startCue(race));
    expect(activeColors()).toEqual(colors);
  }
  lights.update(startCue(new Race(track, defaultOptions)));
  expect(activeColors()).toEqual([red]);
});

it('hält die Verfolgerkamera bei 100 km/h nah am Auto und respektiert reduzierte Bewegung', () => {
  const race = new Race(new Track(), { ...defaultOptions, mode: 'time' });
  const garage = new Garage(), camera = new PerspectiveCamera(63);
  const director = new Director(camera);
  race.player.h = 0;
  garage.setup(race.cars);
  const car = garage.views[0].root;
  director.update(race, garage, 1 / 60, 'race', 0);
  const height = camera.position.y;
  race.player.speed = 100 / 3.6;
  for (let i = 0; i < 120; i++) {
    car.position.z += race.player.speed / 60;
    director.update(race, garage, 1 / 60, 'race', i / 60);
  }
  expect(car.position.z - camera.position.z).toBeCloseTo(7.5);
  expect(camera.position.y).toBeLessThan(height - 0.6);
  expect(camera.fov).toBeGreaterThan(70);
  director.reset();
  director.update(race, garage, 1 / 60, 'race', 2, true);
  expect(camera.position.y).toBeCloseTo(height);
  expect(camera.fov).toBeCloseTo(63);
});

it.each(trackIds)('rahmt auf %s das gesamte Starterfeld von vorn ein', id => {
  const race = new Race(new Track(id), defaultOptions);
  const garage = new Garage();
  garage.setup(race.cars);
  garage.update(race.cars, 1, race.track);
  garage.group.updateMatrixWorld(true);
  const bounds = new Box3(), partBounds = new Box3(), point = new Vector3();
  for (const aspect of [16 / 9, 1.35, 390 / 730]) {
    const camera = new PerspectiveCamera(63, aspect);
    new Director(camera).update(race, garage, 1 / 60, 'grid', 0);
    camera.updateMatrixWorld();
    for (const { root, contact } of garage.views) {
      expect(root.worldToLocal(point.copy(camera.position)).z).toBeGreaterThan(0);
      bounds.makeEmpty();
      for (const part of root.children) if (part !== contact) bounds.union(partBounds.setFromObject(part));
      for (const x of [bounds.min.x, bounds.max.x])
        for (const y of [bounds.min.y, bounds.max.y])
          for (const z of [bounds.min.z, bounds.max.z]) {
            point.set(x, y, z).project(camera);
            expect(Math.max(Math.abs(point.x), Math.abs(point.y)),
              `${id} (${aspect.toFixed(2)}): ${point.x.toFixed(3)}, ${point.y.toFixed(3)}`).toBeLessThan(1);
          }
    }
  }
});
