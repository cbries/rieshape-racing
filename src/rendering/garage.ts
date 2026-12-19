import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { angle, lerp, random } from '../core/math.ts';
import type { Car } from '../vehicles/car.ts';
import { batch } from './batch.ts';
import { label, paint } from './circuit.ts';
import { gridSlot } from '../track/track.ts';
import type { Track } from '../track/track.ts';

function detailTexture(width: number, height: number, shade: (x: number, y: number) => number) {
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = shade(x, y);
    pixels[i + 3] = 255;
  }
  const texture = new T.DataTexture(pixels, width, height);
  texture.colorSpace = T.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function liveryTexture() {
  return detailTexture(256, 256, (x, y) => {
    const stripe = Math.abs(x - 128 - (y - 128) * 0.13);
    if (stripe < 5 || stripe > 36) return 255;
    return stripe < 30 ? 105 : 172;
  });
}

function treadTexture() {
  const noise = random(9403);
  return detailTexture(256, 128, (x, y) => {
    if (y >= 91) return 255;
    if (y >= 55) {
      const radius = Math.hypot((x - 128) / 128, (y - 72) / 17);
      return (radius > 0.76 && radius < 0.83 ? 205 : 145) + noise() * 14;
    }
    const channel = Math.min(Math.abs(y - 16), Math.abs(y - 27), Math.abs(y - 38)) < 1;
    const groove = (x + Math.round(Math.abs(y - 27) * 0.65)) % 16 < 4;
    return (groove || channel ? 113 : 218) + noise() * 14;
  });
}

function shell(sections: readonly (readonly [z: number, width: number, bottom: number, top: number, crown: number])[], arches = false) {
  const vertices: number[] = [], faces: number[] = [];
  const ring = 8;
  for (const [z, w, low, high, upper] of sections) {
    const axle = Math.min(Math.abs(z - 1.34), Math.abs(z + 1.36));
    const sill = arches && axle < 0.39 ? Math.max(low, 0.34 + Math.sqrt(0.39 ** 2 - axle ** 2)) : low;
    const shoulder = Math.max(sill + 0.035, high * 0.78 + low * 0.22);
    vertices.push(-w * 0.83, sill, z, w * 0.83, sill, z, w, shoulder, z,
      w * 0.94, high - 0.025, z, upper, high, z, -upper, high, z,
      -w * 0.94, high - 0.025, z, -w, shoulder, z);
  }
  for (let i = 0; i < sections.length - 1; i++) for (let j = 0; j < ring; j++) {
    const a = i * ring + j, b = i * ring + (j + 1) % ring;
    faces.push(a, b, a + ring, b, b + ring, a + ring);
  }
  const k = (sections.length - 1) * ring;
  for (let i = 1; i < ring - 1; i++) faces.push(0, i + 1, i, k, k + i, k + i + 1);
  const shape = new T.BufferGeometry();
  shape.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  const uv = [];
  for (let i = 0; i < vertices.length; i += 3) uv.push(0.5 + vertices[i] / 2.12, 0.5 + vertices[i + 2] / 4.4);
  shape.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  shape.setIndex(faces); shape.computeVertexNormals(); return shape;
}

function wheelGeometry() {
  const tireSegments = 28;
  const treadVertices = 2 * (tireSegments + 1);
  const geometries = [
    new T.CylinderGeometry(0.34, 0.34, 0.31, tireSegments),
    new T.CylinderGeometry(0.23, 0.23, 0.325, 12),
    ...Array.from({ length: 4 }, (_, i) => new T.BoxGeometry(0.086, 0.332, 0.385).rotateY(i * Math.PI / 4)),
  ];
  geometries.forEach((g, i) => {
    const color = new T.Color([0x35393c, 0xb7d2db, 0x1b252c][Math.min(i, 2)]);
    const channels = new Float32Array(g.getAttribute('position').count * 3);
    for (let j = 0; j < channels.length; j += 3) color.toArray(channels, j);
    g.setAttribute('color', new T.BufferAttribute(channels, 3));
    const uv = g.getAttribute('uv'), position = g.getAttribute('position');
    for (let j = 0; j < uv.count; j++) {
      if (i !== 0) uv.setXY(j, 0.5, 0.94);
      // CylinderGeometry emits the tread rings before the sidewalls.
      else if (j < treadVertices) uv.setY(j, 0.025 + uv.getY(j) * 0.37);
      else uv.setXY(j, 0.5 + position.getX(j) * 1.44, 0.5625 + position.getZ(j) * 0.38);
    }
  });
  const geometry = mergeGeometries(geometries);
  geometries.forEach(g => g.dispose());
  if (!geometry) throw new Error('Räder konnten nicht erzeugt werden.');
  return geometry;
}

function contactShadow() {
  const size = 32, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.hypot((x + 0.5) / size * 2 - 1, (y + 0.5) / size * 2 - 1);
    pixels[(y * size + x) * 4 + 3] = 170 * (1 - T.MathUtils.smoothstep(r, 0.32, 1));
  }
  const map = new T.DataTexture(pixels, size, size);
  map.magFilter = map.minFilter = T.LinearFilter; map.needsUpdate = true;
  return new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true,
    polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
}

export class Garage {
  readonly ghost = new T.Group();
  private readonly body = shell([
    [-2.16, 0.79, 0.32, 0.65, 0.67], [-2.04, 0.91, 0.28, 0.75, 0.73], [-1.76, 0.98, 0.23, 0.80, 0.78],
    [-1.64, 1.01, 0.22, 0.83, 0.8], [-1.36, 1.04, 0.22, 0.87, 0.81], [-1.06, 1.00, 0.22, 0.85, 0.8],
    [-0.96, 0.98, 0.22, 0.84, 0.8], [-0.49, 0.91, 0.22, 0.75, 0.78], [0.55, 0.90, 0.22, 0.72, 0.76],
    [0.94, 0.96, 0.22, 0.76, 0.77], [1.08, 0.99, 0.22, 0.79, 0.78], [1.34, 1.01, 0.22, 0.81, 0.76],
    [1.61, 0.98, 0.22, 0.77, 0.72], [1.75, 0.94, 0.22, 0.71, 0.69], [2.04, 0.83, 0.24, 0.58, 0.67],
    [2.15, 0.73, 0.29, 0.51, 0.63],
  ], true);
  private readonly cabin = shell([
    [-1.51, 0.76, 0.72, 0.85, 0.66], [-1.16, 0.77, 0.75, 1.02, 0.63], [-0.76, 0.76, 0.73, 1.25, 0.55],
    [-0.42, 0.74, 0.72, 1.36, 0.52], [-0.12, 0.73, 0.71, 1.37, 0.51], [0.24, 0.71, 0.69, 1.29, 0.51],
    [0.53, 0.70, 0.68, 1.07, 0.57], [0.88, 0.69, 0.67, 0.76, 0.63],
  ]);
  private readonly roofPanel = shell([
    [-0.62, 0.55, 1.25, 1.30, 0.49], [-0.42, 0.55, 1.30, 1.373, 0.49],
    [-0.12, 0.54, 1.32, 1.383, 0.48], [0.24, 0.53, 1.22, 1.303, 0.47],
  ]);
  private readonly cube = new T.BoxGeometry(1, 1, 1);
  private readonly wheelGeometry = wheelGeometry();
  private readonly brakeDiscGeometry = new T.CylinderGeometry(0.19, 0.19, 0.022, 16);
  private readonly livery = liveryTexture();
  private readonly wheelMaterial = new T.MeshStandardMaterial({
    map: treadTexture(), vertexColors: true, roughness: 0.68, metalness: 0.1,
  });
  private readonly graphite = paint(0x1b252c, 0.53, 0.33);
  private readonly carbon = paint(0x10161c, 0.72, 0.18);
  private readonly brakeDisc = paint(0x88939a, 0.43, 0.63);
  private readonly caliper = paint(0x485058, 0.48, 0.45);
  private readonly glass = paint(0x153847, 0.19, 0.55);
  private readonly white = new T.MeshStandardMaterial({
    color: 0xf6fdff, emissive: 0xc9edff, emissiveIntensity: 0.04, roughness: 0.22, metalness: 0.1,
  });
  private readonly skins = new Map<string, T.Material>();
  private readonly numbers: T.Material[] = [];
  private readonly contactMaterial = contactShadow();
  private readonly contactPlane = new T.PlaneGeometry(3.0, 5.2).rotateX(-Math.PI / 2);
  private readonly axle = { x: 0, y: 0, z: 0, h: 0 };
  readonly views: { root: T.Group; wheels: T.Group[]; hubs: T.Group[]; tail: T.MeshStandardMaterial; contact: T.Mesh;
    shell: T.Group; roof: T.Group; headlights: T.SpotLight; owned: T.BufferGeometry[]; materials: T.Material[] }[] = [];
  readonly group = new T.Group();
  private night = false;

  setup(cars: Car[]) {
    for (const view of this.views) {
      view.tail.dispose();
      view.materials.forEach(material => material.dispose());
      for (const geometry of view.owned) geometry.dispose();
    }
    this.views.length = 0; this.group.clear();
    if (!this.ghost.children.length) {
      const material = new T.MeshBasicMaterial({ color: 0x90ece5, transparent: true, opacity: 0.29, depthWrite: false });
      this.ghost.add(new T.Mesh(this.body, material), new T.Mesh(this.cabin, material));
      for (const x of [-0.91, 0.91]) for (const z of [-1.36, 1.34]) {
        const wheel = new T.Mesh(this.wheelGeometry, material);
        wheel.position.set(x, 0.34, z); wheel.rotation.z = Math.PI / 2; this.ghost.add(wheel);
      }
    }
    this.ghost.visible = false; this.group.add(this.ghost);
    cars.forEach(car => {
      const number = this.numbers[car.id] ??= label(String(car.id + 11), '#101c26', '#f4fbfc', 1);
      const root = new T.Group(), body = new T.Group(), roof = new T.Group(), wheels: T.Group[] = [], hubs: T.Group[] = [];
      const contact = new T.Mesh(this.contactPlane, this.contactMaterial);
      contact.position.y = 0.008;
      contact.visible = false;
      root.add(body, roof, contact); this.group.add(root);
      let material = this.skins.get(car.color);
      if (!material) {
        material = new T.MeshPhysicalMaterial({
          color: car.color, map: this.livery, metalness: 0.35, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.22,
        });
        this.skins.set(car.color, material);
      }
      const chassis = new T.Mesh(this.body, material); chassis.castShadow = true; body.add(chassis);
      const cabin = new T.Mesh(this.cabin, this.glass); cabin.castShadow = true; roof.add(cabin);
      const part = (parent: T.Group, mat: T.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
        const m = new T.Mesh(this.cube, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); parent.add(m); return m;
      };
      roof.add(new T.Mesh(this.roofPanel, material));
      part(body, this.graphite, 0, 0.265, 1.99, 1.62, 0.065, 0.34);
      part(body, this.carbon, 0, 0.40, 2.094, 1.05, 0.14, 0.12);
      part(body, this.graphite, 0, 0.34, -2.04, 1.62, 0.14, 0.30);
      part(body, this.graphite, 0, 0.93, -1.92, 1.83, 0.052, 0.31).rotation.x = 0.08;
      part(body, this.carbon, 0, 0.29, -2.03, 1.13, 0.16, 0.26);
      for (const x of [-0.42, -0.21, 0.21, 0.42]) part(body, this.graphite, x, 0.26, -2.12, 0.039, 0.15, 0.19);
      const accent = paint(new T.Color(car.color).offsetHSL(0, 0.05, 0.16), 0.27, 0.35);
      const headlights = new T.SpotLight(0xcde8ff, 0, 70, 0.28, 0.72, 1.65);
      headlights.visible = this.night;
      headlights.intensity = this.night ? 35 : 0;
      headlights.position.set(0, 0.61, 1.96);
      headlights.target.position.set(0, 0.25, 32);
      headlights.castShadow = false;
      root.add(headlights, headlights.target);
      const tail = new T.MeshStandardMaterial({ color: 0xc01837, emissive: 0xff1332, emissiveIntensity: 0.45 });
      for (const side of [-1, 1]) {
        const lamp = part(body, this.graphite, side * 0.66, 0.641, 1.905, 0.265, 0.065, 0.38);
        lamp.rotation.set(0.32, -side * 0.15, 0);
        const strip = part(body, this.white, side * 0.66, 0.667, 1.924, 0.217, 0.029, 0.301);
        strip.rotation.copy(lamp.rotation);
        part(body, tail, side * 0.59, 0.582, -2.157, 0.33, 0.045, 0.058);
        part(body, tail, side * 0.72, 0.618, -2.128, 0.106, 0.034, 0.078).rotation.z = side * 0.28;
        part(body, this.graphite, side * 0.6, 0.83, -1.91, 0.067, 0.18, 0.10);
        part(body, accent, side * 0.87, 0.27, -0.04, 0.15, 0.058, 1.64);
        part(roof, material, side * 0.79, 0.91, 0.31, 0.29, 0.092, 0.16);
        part(body, number, side * 0.915, 0.58, -0.08, 0.016, 0.24, 0.39);
        for (const z of [1.34, -1.36]) {
          const hub = new T.Group(), wheel = new T.Group();
          hub.position.set(side * 0.91, 0.34, z);
          const tire = new T.Mesh(this.wheelGeometry, this.wheelMaterial);
          // Cylinder Y maps to the hub's X axle; only the outer hub steers.
          tire.rotation.z = -Math.PI / 2;
          const disc = new T.Mesh(this.brakeDiscGeometry, this.brakeDisc);
          disc.rotation.z = -Math.PI / 2;
          const brake = new T.Mesh(this.cube, this.caliper);
          brake.position.set(side * 0.068, 0.14, 0.015); brake.scale.set(0.052, 0.13, 0.11);
          wheel.add(tire, disc);
          hub.add(wheel, brake); root.add(hub); wheels.push(wheel); hubs.push(hub);
        }
      }
      const hood = part(body, number, 0, 0.804, 1.34, 0.41, 0.018, 0.36);
      hood.rotation.x = 0.11;
      batch(body, false); batch(roof, false);
      const owned: T.BufferGeometry[] = [];
      for (const parts of [body, roof]) parts.traverse(object => {
        if (object instanceof T.Mesh && object.geometry !== this.body && object.geometry !== this.cabin &&
          object.geometry !== this.roofPanel && object.geometry !== this.cube)
          owned.push(object.geometry);
      });
      this.views.push({ root, wheels, hubs, tail, contact, shell: body, roof, headlights, owned, materials: [accent] });
    });
  }

  setNight(night: boolean) {
    this.night = night;
    this.white.emissiveIntensity = night ? 2.2 : 0.04;
    for (const view of this.views) {
      view.headlights.visible = night;
      view.headlights.intensity = night ? 35 : 0;
    }
  }

  update(cars: Car[], alpha: number, grid?: Track, track = grid) {
    for (const car of cars) {
      const view = this.views[car.id];
      view.root.position.set(lerp(car.prev.x, car.x, alpha), lerp(car.prev.y, car.y, alpha) + (grid ? 0.02 : 0.035),
        lerp(car.prev.z, car.z, alpha));
      const heading = car.prev.h + angle(car.h - car.prev.h) * alpha;
      view.root.rotation.set(0, heading, 0, 'YXZ');
      view.contact.visible = !!grid;
      if (track?.id === 'nordschleife') {
        const { s, lateral } = car.projection;
        const road = track.at(s), bank = track.crossfall(road, lateral);
        const forward = Math.cos(heading - road.h), sideways = Math.sin(heading - road.h);
        view.root.rotation.x = -Math.atan(road.grade * forward + bank * sideways);
        view.root.rotation.z = Math.atan(bank * forward - road.grade * sideways);
        view.contact.visible = !car.air;
        view.shell.position.y = view.roof.position.y = -0.075 * car.compression;
      } else if (grid) {
        const { s, lateral } = gridSlot(car.id, cars.length, grid);
        const rear = grid.point(s - 1.36, lateral, this.axle).y;
        const front = grid.point(s + 1.34, lateral, this.axle).y;
        view.root.rotateX(-Math.atan2(front - rear, 2.7));
      }
      view.shell.rotation.z = view.roof.rotation.z = -car.yaw * Math.min(0.035, Math.abs(car.speed) * 0.003);
      view.tail.emissiveIntensity = car.input.brake > 0.15 ? 3.2 : 0.44;
      const roll = car.prevWheel + angle(car.wheel - car.prevWheel) * alpha;
      for (let i = 0; i < 4; i++) {
        view.wheels[i].rotation.x = roll; view.hubs[i].rotation.y = i % 2 === 0 ? car.steer : 0;
        view.wheels[i].children[0].castShadow = !!grid;
      }
    }
  }

  showAll(cars: Car[]) {
    for (const car of cars) {
      const v = this.views[car.id];
      v.root.visible = !car.retired;
      v.roof.visible = true;
    }
  }
}
