import * as T from 'three';
import { angle, clamp, mod, random } from '../core/math.ts';
import type { Track } from '../track/track.ts';
import type { Car } from '../vehicles/car.ts';

const budgets = [68, 144, 224, 288, 320];
const clouds = {
  smoke: { tint: new T.Color(0xe4e9ec), life: 0.94, rise: 1.05, growth: 1.65 },
  gravel: { tint: new T.Color(0xd5ad7f), life: 1.25, rise: 0.7, growth: 2.45 },
  grass: { tint: new T.Color(0xb7a783), life: 0.95, rise: 0.62, growth: 1.9 },
  spray: { tint: new T.Color(0xb8ccdb), life: 0.58, rise: 0.75, growth: 1.5 },
};

export class Effects {
  readonly group = new T.Group();
  private readonly max = budgets[budgets.length - 1];
  private readonly positions = new Float32Array(this.max * 3);
  private readonly colors = new Float32Array(this.max * 3);
  private readonly shapes = new Float32Array(this.max * 3);
  private readonly smokeGeo = new T.BufferGeometry();
  private readonly smoke = new T.Points(this.smokeGeo, new T.ShaderMaterial({
    transparent: true, depthWrite: false, vertexColors: true, fog: true, toneMapped: false,
    uniforms: { ...T.UniformsLib.fog, viewportHeight: { value: 1 } },
    vertexShader: `
      #include <fog_pars_vertex>
      uniform float viewportHeight;
      attribute vec3 shape;
      varying vec3 tint;
      varying vec2 cloud;
      void main(){
        tint=color; cloud=shape.yz;
        vec4 mvPosition=modelViewMatrix*vec4(position,1.);
        gl_PointSize=clamp(0.5*viewportHeight*projectionMatrix[1][1]*shape.x/max(0.5,-mvPosition.z),1.,112.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      varying vec3 tint;
      varying vec2 cloud;
      void main(){
        vec2 p=gl_PointCoord-.5;
        vec2 lobe=.18*vec2(cos(cloud.y),sin(cloud.y));
        float soft=1.-smoothstep(.04,.44,length(p));
        float curl=1.-smoothstep(.025,.3,length(p-lobe));
        float edge=1.-smoothstep(.35,.5,length(p));
        gl_FragColor=vec4(tint,cloud.x*edge*(soft*.65+curl*.35));
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  }));
  private readonly particles = Array.from({ length: this.max }, () => ({
    life: 0, duration: 1, x: 0, y: 0, z: 0, dx: 0, dz: 0, size: 0, strength: 0, phase: 0, style: clouds.smoke,
  }));
  private readonly contact = { s: 0, lateral: 0, index: 0, y: 0 };
  private readonly marks = new T.InstancedMesh(new T.PlaneGeometry(0.24, 0.8).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0x141820, transparent: true, opacity: 0.44, depthWrite: false }), 600);
  private readonly rainCount = 700;
  private readonly rainPositions = new Float32Array(this.rainCount * 6);
  private readonly rainGeo = new T.BufferGeometry();
  private readonly rain = new T.LineSegments(this.rainGeo,
    new T.LineBasicMaterial({ color: 0xc3dced, transparent: true, opacity: 0.38, depthWrite: false }));
  private readonly rng = random(31827);
  private readonly rainSeeds = Array.from({ length: this.rainCount }, () => ({
    x: this.rng(), y: this.rng(), z: this.rng(), slant: this.rng(),
  }));
  private readonly object = new T.Object3D();
  private cursor = 0;
  private tire = 0;
  private time = 0;
  private rainTime = 0;
  private raining = false;

  constructor() {
    this.smokeGeo.setAttribute('position', new T.BufferAttribute(this.positions, 3).setUsage(T.DynamicDrawUsage));
    this.smokeGeo.setAttribute('color', new T.BufferAttribute(this.colors, 3).setUsage(T.DynamicDrawUsage));
    this.smokeGeo.setAttribute('shape', new T.BufferAttribute(this.shapes, 3).setUsage(T.DynamicDrawUsage));
    this.smokeGeo.setDrawRange(0, 0);
    this.smoke.visible = false;
    this.smoke.onBeforeRender = renderer => { this.smoke.material.uniforms.viewportHeight.value = renderer.domElement.height; };
    this.smoke.frustumCulled = this.marks.frustumCulled = false;
    this.rain.frustumCulled = false;
    this.marks.instanceMatrix.setUsage(T.DynamicDrawUsage); this.marks.count = 0;
    this.rainGeo.setAttribute('position', new T.BufferAttribute(this.rainPositions, 3).setUsage(T.DynamicDrawUsage));
    this.group.add(this.smoke, this.marks, this.rain);
  }
  setRain(raining: boolean) { this.raining = raining; this.rain.visible = raining; }
  reset() {
    this.marks.count = this.tire = this.cursor = this.time = 0;
    for (const p of this.particles) p.life = 0;
    this.smokeGeo.setDrawRange(0, 0);
    this.smoke.visible = false;
  }
  update(cars: Car[], track: Track, alpha: number, dt: number, quality: number, camera: T.Vector3, advanceEffects: boolean, wet = 1) {
    this.rainTime += dt;
    this.rain.position.copy(camera);
    if (this.raining) {
      const count = Math.round([180, 280, 420, 560, 700][quality] * wet);
      for (let i = 0; i < count; i++) {
        const seed = this.rainSeeds[i], k = i * 6;
        const x = mod(seed.x * 58 + this.rainTime * 2.2 * seed.slant, 58) - 29;
        const z = mod(seed.z * 82 + this.rainTime * 0.7, 82) - 41;
        const y = mod(seed.y * 68 - this.rainTime * 31 + 34, 68) - 16;
        this.rainPositions[k] = x; this.rainPositions[k + 1] = y; this.rainPositions[k + 2] = z;
        this.rainPositions[k + 3] = x + 0.43; this.rainPositions[k + 4] = y - 1.75;
        this.rainPositions[k + 5] = z + 0.14;
      }
      this.rainGeo.setDrawRange(0, count * 2);
      this.rainGeo.getAttribute('position').needsUpdate = true;
    }
    if (!advanceEffects) return;
    this.time += dt;
    const budget = budgets[quality], interval = quality === 0 ? 0.065 : 0.042;
    if (this.time >= interval) {
      this.time %= interval;
      for (const car of cars) {
        const speed = Math.hypot(car.vx, car.vz);
        if (speed < 1.5 || car.air) continue;
        const drift = speed > 3.2 && (Math.abs(car.slip) > 0.85 || car.input.handbrake);
        const braking = car.input.brake > 0.78 && car.speed > 13;
        const h = car.prev.h + angle(car.h - car.prev.h) * alpha, sin = Math.sin(h), cos = Math.cos(h);
        const rearX = T.MathUtils.lerp(car.prev.x, car.x, alpha) - sin * 1.36;
        const rearZ = T.MathUtils.lerp(car.prev.z, car.z, alpha) - cos * 1.36;
        const hint = Math.floor(car.projection.s / track.step);
        for (const side of [-1, 1]) {
          const x = rearX + cos * 0.91 * side, z = rearZ - sin * 0.91 * side;
          track.project(x, z, hint, this.contact);
          const surface = track.surfaceAt(this.contact.lateral, this.contact.s);
          const dust = surface === 'grass' || surface === 'gravel', skid = !dust && (drift || braking);
          if (!dust && !skid && !(this.raining && speed > 12)) continue;
          const p = this.particles[this.cursor++ % budget];
          p.style = this.raining ? clouds.spray : dust ? clouds[surface] : clouds.smoke;
          p.x = x; p.z = z; p.y = this.contact.y + 0.29;
          p.life = p.duration = p.style.life * (0.8 + this.rng() * 0.4);
          const spread = side * (0.55 + this.rng() * 0.95);
          p.dx = car.vx * 0.18 + cos * spread; p.dz = car.vz * 0.18 - sin * spread;
          p.size = 0.62 + this.rng() * 0.35;
          p.strength = (this.raining ? 0.46 * wet : 0.83) * clamp(speed / (dust ? 7 : 12), 0.48, 1);
          p.phase = this.rng() * 2 * Math.PI;
          if (skid) {
            const index = this.tire++ % this.marks.instanceMatrix.count;
            this.object.position.set(x, this.contact.y + 0.065, z);
            const road = track.node(this.contact.index);
            this.object.rotation.set(-Math.atan(road.grade), Math.atan2(car.vx, car.vz),
              Math.atan(track.crossfall(road, this.contact.lateral)), 'YXZ');
            this.object.scale.z = clamp(speed * interval * 1.35, 0.65, 5.5);
            this.object.updateMatrix(); this.marks.setMatrixAt(index, this.object.matrix);
            this.marks.count = Math.min(this.tire, this.marks.instanceMatrix.count);
            this.marks.instanceMatrix.needsUpdate = true;
          }
        }
      }
    }
    let active = 0;
    for (const p of this.particles) {
      if (p.life <= dt) { p.life = 0; continue; }
      p.life -= dt; p.x += p.dx * dt; p.z += p.dz * dt; p.y += dt * p.style.rise;
      const age = 1 - p.life / p.duration;
      const i = active * 3;
      this.positions[i] = p.x; this.positions[i + 1] = p.y; this.positions[i + 2] = p.z;
      p.style.tint.toArray(this.colors, i);
      this.shapes[i] = p.size + p.style.growth * age;
      this.shapes[i + 1] = p.strength * Math.min(1, age * 12) * (1 - age) ** 1.65;
      this.shapes[i + 2] = p.phase + age;
      active++;
    }
    this.smoke.visible = active > 0;
    this.smokeGeo.setDrawRange(0, active);
    if (active) for (const name of ['position', 'color', 'shape']) this.smokeGeo.getAttribute(name).needsUpdate = true;
  }
}
