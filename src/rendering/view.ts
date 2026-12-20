import * as T from 'three';
import { Director } from '../cameras/director.ts';
import type { Presentation } from '../cameras/director.ts';
import { videoHeight, videoWidth } from '../net/video-format.ts';
import { blend, clamp } from '../core/math.ts';
import { Overlay } from '../debug/overlay.ts';
import type { Race } from '../game/race.ts';
import type { Track } from '../track/track.ts';
import { Atmosphere } from './atmosphere.ts';
import { environments, shower } from '../game/rules.ts';
import type { Environment } from '../game/rules.ts';
import { circuit, circuitSurfaces } from './circuit.ts';
import { Effects } from './effects.ts';
import { showFinishFlag } from './finish-flag.ts';
import { Garage } from './garage.ts';
import { startCue } from './start-lights.ts';

export const qualities = ['Low', 'Medium', 'High', 'Ultra', 'Cinematic'] as const;
export type Quality = typeof qualities[number];

export class View {
  readonly renderer: T.WebGLRenderer;
  readonly scene = new T.Scene();
  readonly camera = new T.PerspectiveCamera(63, 1, 0.13, 930);
  readonly garage = new Garage();
  readonly director = new Director(this.camera);
  readonly effects = new Effects();
  readonly atmosphere: Atmosphere;
  debug: Overlay;
  readonly assetsReady: Promise<boolean>;
  private readonly screen: HTMLCanvasElement;
  private readonly circuitMaterials: ReturnType<typeof circuitSurfaces>;
  private readonly terrain = new T.Group();
  private circuit: ReturnType<typeof circuit>;
  private track: Track;
  private readonly frustum = new T.Frustum();
  private readonly matrix = new T.Matrix4();
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private level = 1;
  private width = 0;
  private height = 0;
  private cooldown = 0;
  private smoothFrame = 1000 / 60;
  private ratio = 1;
  private scale = 1;
  private total = 0;
  private recording = false;
  visible = 0;

  constructor(screen: HTMLCanvasElement, track: Track) {
    this.screen = screen;
    const context = screen.getContext('webgl2');
    if (!context) throw new Error('Diese Anwendung benötigt aktives WebGL 2.');
    this.renderer = new T.WebGLRenderer({ canvas: screen, context });
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    const manager = new T.LoadingManager();
    this.assetsReady = new Promise(resolve => {
      let failed = false;
      manager.onError = () => { failed = true; };
      manager.onLoad = () => resolve(!failed);
    });
    this.atmosphere = new Atmosphere(this.scene, this.renderer, manager);
    this.circuitMaterials = circuitSurfaces(Math.min(8, this.renderer.capabilities.getMaxAnisotropy()), manager);
    this.track = track;
    this.circuit = circuit(track, this.terrain, this.circuitMaterials);
    this.director.setObstacles(this.circuit.obstacles);
    this.debug = new Overlay(track);
    this.scene.add(this.terrain, this.garage.group, this.effects.group, this.debug.root);
    this.quality('Medium');
  }

  quality(quality: Quality) {
    this.level = qualities.indexOf(quality);
    this.ratio = Math.min(window.devicePixelRatio || 1, [1, 1.25, 1.55, 1.85, 2][this.level]);
    this.scale = [0.85, 1, 1, 1, 1.12][this.level];
    this.renderer.shadowMap.enabled = this.level > 0;
    this.atmosphere.quality(this.level);
    this.width = 0;
    this.resize();
  }

  captureSize(enabled: boolean) {
    this.recording = enabled;
    this.screen.classList.toggle('video-capture', enabled);
    this.width = 0;
    this.resize();
  }

  reset(race: Race) {
    if (this.track.id !== race.track.id) {
      this.circuit.stream?.dispose();
      this.circuit.scenery?.dispose();
      const geometries = new Set<T.BufferGeometry>(), materials = new Set<T.Material>(), textures = new Set<T.Texture>();
      const shared = new Set<T.Material>(Object.values(this.circuitMaterials));
      for (const root of [this.terrain, this.debug.root]) root.traverse(object => {
        if (object instanceof T.InstancedMesh) object.dispose();
        if (!(object instanceof T.Mesh || object instanceof T.Line || object instanceof T.Points)) return;
        geometries.add(object.geometry);
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          if (shared.has(material) || materials.has(material)) continue;
          materials.add(material);
          if ('map' in material && material.map instanceof T.Texture) textures.add(material.map);
        }
      });
      for (const resource of [...geometries, ...materials, ...textures]) resource.dispose();
      this.terrain.clear();
      this.scene.remove(this.debug.root);
      const { enabled } = this.debug;
      this.track = race.track;
      this.circuit = circuit(this.track, this.terrain, this.circuitMaterials);
      this.director.setObstacles(this.circuit.obstacles);
      this.environment(race.options.environment ?? 'Clear');
      this.debug = new Overlay(this.track);
      this.debug.enabled.splice(0, enabled.length, ...enabled);
      this.scene.add(this.debug.root);
    }
    this.garage.setup(race.cars); this.effects.reset(); this.director.auto = true; this.director.reset();
  }

  environment(environment: Environment) {
    if (!environments.includes(environment)) throw new Error(`Unbekannte Umgebungsstimmung: ${environment}`);
    this.atmosphere.set(environment);
    this.effects.setRain(environment === 'Rain');
    this.garage.setNight(environment === 'Night');
    this.circuit.scenery?.night(environment === 'Night');
    const wet = environment === 'Rain';
    this.circuitMaterials.asphalt.roughness = wet ? 0.3 : 0.8;
    this.circuitMaterials.asphalt.clearcoat = wet ? 0.82 : 0.08;
    this.circuitMaterials.asphalt.clearcoatRoughness = wet ? 0.12 : 0.45;
    this.circuitMaterials.gravel.roughness = wet ? 0.76 : 0.94;
    this.circuitMaterials.grass.roughness = this.circuitMaterials.sideMaterial.roughness = wet ? 0.92 : 0.98;
  }

  render(race: Race, alpha: number, frameGap: number, presentation: Presentation, debug: boolean, advanceEffects: boolean) {
    const dt = Math.min(0.1, frameGap);
    const frameTime = Math.min(0.5, frameGap);
    this.total += dt;
    if (!this.recording) {
      this.cooldown += frameTime;
      this.smoothFrame += (frameTime * 1000 - this.smoothFrame) * blend(2.5, frameTime);
    }
    if (!this.recording && this.cooldown > 1.65) {
      this.cooldown = 0;
      const maximum = [0.85, 1, 1, 1, 1.12][this.level];
      const next = clamp(this.scale + (this.smoothFrame > 17.2 ? -0.08 : this.smoothFrame < 16.6 ? 0.04 : 0),
        this.level ? 0.66 : 0.52, maximum);
      if (next !== this.scale) { this.scale = next; this.width = 0; }
    }
    this.resize();
    this.garage.update(race.cars, alpha, presentation === 'grid' ? race.track : undefined, race.track);
    const ghost = race.options.mode === 'time' && race.player.lapStart >= 0
      ? race.ghost?.pose(race.track, race.clock - race.player.lapStart) : undefined;
    this.garage.ghost.visible = !!ghost;
    if (ghost) {
      this.garage.ghost.position.set(ghost.x, ghost.y + 0.035, ghost.z);
      this.garage.ghost.rotation.set(ghost.pitch, ghost.h, ghost.roll, 'YXZ');
    }
    const reducedMotion = this.reducedMotion.matches;
    this.director.update(race, this.garage, dt, presentation, this.total, reducedMotion);
    const subject = race.cars[this.director.focus];
    this.debug.update(race, debug);
    this.circuit.stream?.update(subject, this.camera.position, this.level, this.debug.chunks);
    this.circuit.scenery?.update(reducedMotion ? 0 : this.total);
    let wet = 1;
    if (this.circuit.stream && race.options.environment === 'Rain') {
      wet = shower(subject.projection.s, race.track.length, race.clock);
      this.circuitMaterials.asphalt.roughness = 0.79 - 0.55 * wet;
      this.circuitMaterials.asphalt.clearcoat = 0.08 + 0.8 * wet;
      if (this.scene.fog instanceof T.FogExp2) this.scene.fog.density = 0.0026 + 0.0031 * wet;
    }
    this.atmosphere.update(this.garage.views[this.director.focus].root.position, this.camera.position, reducedMotion ? 0 : this.total);
    this.effects.update(race.cars, race.track, alpha, dt, this.level, this.camera.position, advanceEffects, wet);
    this.circuit.startLights.update(presentation === 'race' ? startCue(race) : undefined);
    this.circuit.finishFlag.update(presentation === 'race' && showFinishFlag(race, race.cars[this.director.focus]),
      race.clock, reducedMotion);
    this.renderer.render(this.scene, this.camera);
  }

  sampleVisible() {
    this.matrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix);
    this.visible = 0;
    this.scene.traverseVisible(obj => {
      if ((obj instanceof T.Mesh || obj instanceof T.Line || obj instanceof T.Points) &&
          (!obj.frustumCulled || this.frustum.intersectsObject(obj))) this.visible++;
    });
  }

  get renderScale() { return this.recording ? 1 : this.ratio * this.scale; }
  get chunks() { return this.circuit.stream?.chunks; }
  private resize() {
    const width = this.recording ? videoWidth : this.screen.clientWidth;
    const height = this.recording ? videoHeight : this.screen.clientHeight;
    if (!width || !height || this.width === width && this.height === height) return;
    this.width = width; this.height = height;
    this.camera.aspect = width / height; this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.renderScale); this.renderer.setSize(width, height, false);
  }
}
