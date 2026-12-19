import * as T from 'three';
import type { Race } from '../game/race.ts';
import type { Car } from '../vehicles/car.ts';

export function showFinishFlag(race: Race, car: Car) {
  return race.options.mode !== 'practice' && race.countdown === 0 && car.laps >= race.options.laps - 1;
}

export class FinishFlag {
  readonly group = new T.Group();
  private readonly cloth: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
  private readonly original: Float32Array;

  constructor() {
    const pole = new T.Mesh(new T.CylinderGeometry(0.035, 0.035, 2.2, 8),
      new T.MeshStandardMaterial({ color: 0xc8d4d7, metalness: 0.5, roughness: 0.4 }));
    pole.position.y = 1.1;
    const geometry = new T.PlaneGeometry(2.8, 1.8, 8, 6).translate(-1.4, -0.9, 0).toNonIndexed();
    const uv = geometry.getAttribute('uv'), colors: number[] = [];
    for (let i = 0; i < uv.count; i += 3) {
      const x = Math.floor((uv.getX(i) + uv.getX(i + 1) + uv.getX(i + 2)) / 3 * 8);
      const y = Math.floor((uv.getY(i) + uv.getY(i + 1) + uv.getY(i + 2)) / 3 * 6);
      const color = (x + y) % 2 ? 0.025 : 1;
      for (let vertex = 0; vertex < 3; vertex++) colors.push(color, color, color);
    }
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    this.original = (geometry.getAttribute('position').array as Float32Array).slice();
    this.cloth = new T.Mesh(geometry, new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.9 }));
    this.cloth.position.y = 2.15;
    this.group.add(pole, this.cloth);
    this.group.visible = false;
  }

  update(visible: boolean, time: number, reducedMotion = false) {
    this.group.visible = visible;
    if (!visible) return;
    const phase = reducedMotion ? 0 : time;
    this.group.rotation.z = reducedMotion ? 0 : Math.sin(phase * 3.5) * 0.4;
    const positions = this.cloth.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      const x = this.original[i * 3], y = this.original[i * 3 + 1];
      positions.setZ(i, Math.sin(phase * 6 + x * 3 + y) * -x * 0.1);
    }
    positions.needsUpdate = true;
    this.cloth.geometry.computeVertexNormals();
  }
}
