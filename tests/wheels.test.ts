import { MeshBasicMaterial, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { integrate, STEP } from '../src/physics/physics.ts';
import { Garage } from '../src/rendering/garage.ts';
import { Track } from '../src/track/track.ts';
import { createCar } from '../src/vehicles/car.ts';

vi.mock(import('../src/rendering/circuit.ts'), async importOriginal => ({
  ...await importOriginal(),
  label: () => new MeshBasicMaterial(),
}));

it('rollt vorwärts und rückwärts um die Radachse, auch bei eingeschlagenen Vorderrädern', () => {
  const garage = new Garage(), track = new Track();
  const car = createCar(0, '#ff5337', 'PLAYER', { x: 0, y: 0, z: 0, h: 0 });
  garage.setup([car]);
  const { root, wheels } = garage.views[0];
  const direction = (i: number, x: number, y: number, z: number) => {
    root.updateMatrixWorld(true);
    return new Vector3(x, y, z).transformDirection(wheels[i].children[0].matrixWorld);
  };
  car.steer = 0.4;
  car.prevWheel = 2 * Math.PI - 0.2;
  car.wheel = 0.2;
  garage.update([car], 0.5);
  const frontAxle = direction(0, 0, 1, 0);
  const rearAxle = direction(1, 0, 1, 0);
  expect(frontAxle.distanceTo(new Vector3(Math.cos(0.4), 0, -Math.sin(0.4)))).toBeLessThan(1e-8);
  expect(rearAxle.distanceTo(new Vector3(1, 0, 0))).toBeLessThan(1e-8);
  expect(direction(0, -1, 0, 0).y).toBeCloseTo(1);
  expect(direction(1, 0, 0, 1).z).toBeCloseTo(1);
  garage.update([car], 1);
  expect(direction(0, 0, 1, 0).distanceTo(frontAxle)).toBeLessThan(1e-8);
  expect(direction(2, 0, 1, 0).distanceTo(frontAxle)).toBeLessThan(1e-8);
  expect(direction(3, 0, 1, 0).distanceTo(rearAxle)).toBeLessThan(1e-8);
  expect(direction(1, 0, 0, 1).y).toBeCloseTo(-Math.sin(0.2));

  Object.assign(car, track.point(0, 0, { x: 0, y: 0, z: 0, h: 0 }));
  car.prevWheel = car.wheel = 0;
  car.input.brake = 1;
  integrate(car, track, STEP);
  garage.update([car], 1);
  expect(car.wheel).toBeLessThan(0);
  expect(direction(1, 0, 0, 1).y).toBeGreaterThan(0);
});
