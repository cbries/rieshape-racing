import * as T from 'three';
import type { Race } from '../game/race.ts';
import { batch } from './batch.ts';

export type StartCue = number | 'go' | undefined;

export function startCue(race: Pick<Race, 'countdown' | 'clock'>): StartCue {
  if (race.countdown > 0) return Math.ceil(race.countdown);
  if (race.clock <= 0.9) return 'go';
}

function ledPattern() {
  const size = 64, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const dot = Math.hypot((x + 0.5) % 8 - 4, (y + 0.5) % 8 - 4);
    const rim = T.MathUtils.smoothstep(Math.hypot(x - 31.5, y - 31.5), 22, 32);
    pixels[i] = pixels[i + 1] = pixels[i + 2] =
      (45 + 210 * (1 - T.MathUtils.smoothstep(dot, 1.5, 3.5))) * (1 - 0.55 * rim);
    pixels[i + 3] = 255;
  }
  const texture = new T.DataTexture(pixels, size, size);
  texture.generateMipmaps = true;
  texture.minFilter = T.LinearMipmapLinearFilter; texture.magFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function glowPattern() {
  const size = 64, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const r = Math.hypot(x - 31.5, y - 31.5) / 31.5;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = 255;
    pixels[i + 3] = 142 * Math.max(0, 1 - r) ** 2;
  }
  const texture = new T.DataTexture(pixels, size, size);
  texture.magFilter = T.LinearFilter; texture.minFilter = T.LinearFilter; texture.needsUpdate = true;
  return texture;
}

export class StartLights {
  readonly group = new T.Group();
  private readonly lenses: T.MeshBasicMaterial[] = [];
  private readonly glows: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>[] = [];
  private cue: StartCue;

  constructor() {
    const body = new T.MeshStandardMaterial({ color: 0x141d23, metalness: 0.38, roughness: 0.61 });
    const trim = new T.MeshStandardMaterial({ color: 0x637681, metalness: 0.56, roughness: 0.42 });
    const recess = new T.MeshStandardMaterial({ color: 0x0b1115, roughness: 0.76, side: T.DoubleSide });
    const glass = new T.CircleGeometry(0.39, 32).rotateY(Math.PI);
    const halo = new T.PlaneGeometry(1.58, 1.58).rotateY(Math.PI);
    const pattern = ledPattern(), glow = glowPattern();
    const fixed = new T.Group();
    const part = (geometry: T.BufferGeometry, material: T.Material, x: number, y: number, z: number) => {
      const mesh = new T.Mesh(geometry, material);
      mesh.position.set(x, y, z); fixed.add(mesh);
    };
    part(new T.BoxGeometry(4.3, 1.05, 0.53), body, 0, 0, 0);
    part(new T.BoxGeometry(4.28, 0.055, 0.54), trim, 0, -0.5, 0);
    for (const x of [-1.77, 1.77]) part(new T.BoxGeometry(0.14, 0.46, 0.37), trim, x, 0.57, 0.1);
    for (let i = 0; i < 3; i++) {
      const x = (1 - i) * 1.22;
      part(new T.TorusGeometry(0.415, 0.034, 8, 32), trim, x, 0, -0.32);
      part(new T.CylinderGeometry(0.45, 0.45, 0.23, 24, 1, true, -Math.PI * 0.5, Math.PI).rotateX(-Math.PI / 2),
        recess, x, 0, -0.4);
      const lens = new T.MeshBasicMaterial({ color: 0x291e22, toneMapped: false, map: pattern });
      const bulb = new T.Mesh(glass, lens);
      bulb.position.set(x, 0, -0.324);
      const spread = new T.Mesh(halo, new T.MeshBasicMaterial({ map: glow, transparent: true, depthWrite: false,
        blending: T.AdditiveBlending, toneMapped: false }));
      spread.position.set(x, 0, -0.53);
      spread.visible = false;
      this.lenses.push(lens); this.glows.push(spread);
      this.group.add(bulb, spread);
    }
    batch(fixed, true);
    this.group.add(fixed);
  }

  update(cue: StartCue) {
    if (cue === this.cue) return;
    this.cue = cue;
    for (let i = 0; i < this.lenses.length; i++) {
      const color = cue === 'go' ? 0x73ff66 : typeof cue === 'number' && i < 4 - cue ? 0xff393c : undefined;
      this.lenses[i].color.setHex(color ?? 0x291e22);
      this.glows[i].visible = color !== undefined;
      if (color !== undefined) this.glows[i].material.color.setHex(color);
    }
  }
}
