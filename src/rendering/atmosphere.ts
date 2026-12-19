import * as T from 'three';
import { PMREMGenerator } from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { random } from '../core/math.ts';
import type { Environment } from '../game/rules.ts';

const presets: Record<Environment, {
  horizon: number; zenith: number; cloud: number; fog: number; fogDensity: number;
  skyClouds: number; cloudCover: number; sunElevation: number; sunAzimuth: number;
  sunColor: number; sunIntensity: number; ambientColor: number; groundColor: number;
  ambientIntensity: number; environmentIntensity: number; exposure: number;
}> = {
  Clear: {
    horizon: 0xbad2e2, zenith: 0x2773a7, cloud: 0xeff4f4, fog: 0xb6cbd0, fogDensity: 0.0016,
    skyClouds: 0.76, cloudCover: 0.57, sunElevation: 0.77, sunAzimuth: -2.13,
    sunColor: 0xffe6c6, sunIntensity: 2.45, ambientColor: 0xbce7ff, groundColor: 0x62584a,
    ambientIntensity: 1.65, environmentIntensity: 0.78, exposure: 1.12,
  },
  Dawn: {
    horizon: 0xf0a276, zenith: 0x526d92, cloud: 0xffc19b, fog: 0xe9a17c, fogDensity: 0.0028,
    skyClouds: 0.46, cloudCover: 0.63, sunElevation: 0.16, sunAzimuth: -1.62,
    sunColor: 0xffae6d, sunIntensity: 1.48, ambientColor: 0xf4c0a3, groundColor: 0x55494a,
    ambientIntensity: 1.23, environmentIntensity: 0.53, exposure: 1.1,
  },
  Sunset: {
    horizon: 0xe7c2a2, zenith: 0x176da6, cloud: 0xffeedc, fog: 0x9ca5af, fogDensity: 0.00155,
    skyClouds: 0.83, cloudCover: 0.58, sunElevation: 0.255, sunAzimuth: -1.20,
    sunColor: 0xffb476, sunIntensity: 2.9, ambientColor: 0xb6cef1, groundColor: 0x75664d,
    ambientIntensity: 1.50, environmentIntensity: 0.68, exposure: 1.07,
  },
  Night: {
    horizon: 0x26344b, zenith: 0x080f22, cloud: 0x65738a, fog: 0x182338, fogDensity: 0.0025,
    skyClouds: 0.2, cloudCover: 0.73, sunElevation: -0.035, sunAzimuth: -2,
    sunColor: 0x8597cc, sunIntensity: 0.05, ambientColor: 0x7087c2, groundColor: 0x181a24,
    ambientIntensity: 0.63, environmentIntensity: 0.2, exposure: 1.05,
  },
  Overcast: {
    horizon: 0xb2b9b7, zenith: 0x718295, cloud: 0xe0e2de, fog: 0xa2adb0, fogDensity: 0.0034,
    skyClouds: 0.94, cloudCover: 0.52, sunElevation: 0.57, sunAzimuth: -1.8,
    sunColor: 0xe0e5e3, sunIntensity: 0.82, ambientColor: 0xcbd8df, groundColor: 0x5b5d55,
    ambientIntensity: 1.7, environmentIntensity: 0.64, exposure: 1.08,
  },
  Rain: {
    horizon: 0x8c9da7, zenith: 0x3c5264, cloud: 0xb3c0c6, fog: 0x8597a1, fogDensity: 0.0043,
    skyClouds: 1, cloudCover: 0.42, sunElevation: 0.38, sunAzimuth: -1.9,
    sunColor: 0xc0ccd0, sunIntensity: 0.48, ambientColor: 0xaec5d0, groundColor: 0x4a4b49,
    ambientIntensity: 1.35, environmentIntensity: 0.45, exposure: 1.05,
  },
  Fog: {
    horizon: 0xb7c1c3, zenith: 0x919fa8, cloud: 0xc3cbcd, fog: 0xb7c1c3, fogDensity: 0.0105,
    skyClouds: 0.85, cloudCover: 0.43, sunElevation: 0.19, sunAzimuth: -1.25,
    sunColor: 0xffefdb, sunIntensity: 0.32, ambientColor: 0xdce5e8, groundColor: 0x4d554b,
    ambientIntensity: 1.34, environmentIntensity: 0.53, exposure: 1.08,
  },
};

function cloudTexture() {
  const width = 512, height = 256, output = new Uint8Array(width * height);
  const rng = random(7481);
  const octaves = [4, 8, 16, 32, 64, 128].map(size =>
    Array.from({ length: size * (size / 2) }, rng));
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let value = 0, weight = 0;
    for (let octave = 0; octave < octaves.length; octave++) {
      const grid = 4 << octave, rows = grid / 2, data = octaves[octave];
      const fx = x / width * grid, fy = y / height * rows;
      const ix = Math.floor(fx), iy = Math.floor(fy), tx = smooth(fx - ix), ty = smooth(fy - iy);
      const cell = (cx: number, cy: number) => data[(cy % rows) * grid + (cx % grid)];
      const a = T.MathUtils.lerp(cell(ix, iy), cell(ix + 1, iy), tx);
      const b = T.MathUtils.lerp(cell(ix, iy + 1), cell(ix + 1, iy + 1), tx);
      const w = 1 / (octave + 1);
      value += T.MathUtils.lerp(a, b, ty) * w;
      weight += w;
    }
    output[y * width + x] = Math.round(value / weight * 255);
  }
  const texture = new T.DataTexture(output, width, height, T.RedFormat);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter; texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true; texture.needsUpdate = true;
  return texture;
}

export class Atmosphere {
  readonly sun = new T.DirectionalLight(0xffe6cc, 2.45);
  readonly sunDirection = new T.Vector3();
  private readonly sky: T.Mesh;
  private readonly skyMaterial: T.ShaderMaterial;
  private readonly ambient: T.HemisphereLight;
  private readonly pmrem: PMREMGenerator;
  private readonly scene: T.Scene;
  private readonly renderer: T.WebGLRenderer;
  private environmentTarget?: T.WebGLRenderTarget;
  private level = 1;
  private preset: Environment = 'Clear';

  constructor(scene: T.Scene, renderer: T.WebGLRenderer, manager?: T.LoadingManager) {
    this.scene = scene;
    this.renderer = renderer;
    this.scene.fog = new T.FogExp2(0xb6cbd0, 0.00205);
    this.ambient = new T.HemisphereLight(0xbce7ff, 0x62584a, 1.65);
    this.sun.shadow.normalBias = 0.045; this.sun.shadow.bias = -0.0002;
    const shadow = this.sun.shadow.camera;
    shadow.left = shadow.bottom = -44; shadow.right = shadow.top = 44;
    shadow.near = 8; shadow.far = 240; shadow.updateProjectionMatrix();
    this.skyMaterial = new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, uniforms: {
        horizon: { value: new T.Color() }, zenith: { value: new T.Color() },
        cloudColor: { value: new T.Color() }, sunColor: { value: new T.Color() }, sunDirection: { value: this.sunDirection },
        clouds: { value: cloudTexture() }, cloudCover: { value: 0.6 }, cloudDensity: { value: 0.2 },
        sunGlow: { value: 1 }, time: { value: 0 },
      },
      vertexShader: `varying vec3 p; void main(){
        p=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_Position.z=gl_Position.w;
      }`,
      fragmentShader: `varying vec3 p; uniform vec3 horizon; uniform vec3 zenith; uniform vec3 cloudColor; uniform vec3 sunColor;
        uniform vec3 sunDirection; uniform sampler2D clouds; uniform float cloudCover; uniform float cloudDensity;
        uniform float sunGlow; uniform float time;
        float cloudField(vec2 p) {
          return .72 * texture2D(clouds, p).r + .28 * texture2D(clouds, p * 3.37 + .31).r;
        }
        void main(){
          vec3 d=normalize(p);
          float facing=max(0.,dot(d,sunDirection));
          float glow=pow(facing,22.)*.28 + pow(facing,140.)*.69 + pow(facing,1600.)*.85;
          float disk=smoothstep(.99978,.99991,facing);
          vec3 col=mix(horizon,zenith,pow(clamp(d.y*2.33,0.,1.),.52));
          col+=sunColor*sunGlow*(glow+3.*disk);

          vec2 uv=d.xz/(.20+max(0.,d.y))*.30+vec2(.365+time*.00095,.76);
          float n=cloudField(uv);
          float thickness=smoothstep(cloudCover-.08,cloudCover+.06,n);
          float horizonFade=smoothstep(.027,.22,d.y);
          float lit=clamp((n-cloudField(uv + sunDirection.xz*.019))*3.8+.49,.18,1.);
          vec3 cloudShadow=mix(zenith,cloudColor,.39);
          vec3 cloudLight=cloudColor*(1.+sunGlow*pow(facing,10.)*.34);
          col=mix(col,mix(cloudShadow,cloudLight,lit + (1.-lit)*.45),thickness*horizonFade*cloudDensity);
          col+=sunColor*sunGlow*pow(facing,280.)*.24;
          gl_FragColor=vec4(col,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new T.Mesh(new T.SphereGeometry(860, 30, 18), this.skyMaterial);
    // At far depth, the opaque scene can reject covered sky pixels before shading.
    this.sky.renderOrder = 1; this.sky.frustumCulled = false;
    scene.add(this.sky, this.ambient, this.sun, this.sun.target);
    this.set('Clear');

    this.pmrem = new PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();
    const url = `${import.meta.env.BASE_URL}assets/hdri/kloofendal_48d_partly_cloudy_1k.hdr`;
    new RGBELoader(manager).load(url, texture => {
      try {
        this.environmentTarget?.dispose();
        this.environmentTarget = this.pmrem.fromEquirectangular(texture);
        this.scene.environment = this.environmentTarget.texture;
        this.updateIntensity();
      } catch (error) {
        manager?.itemError(url);
        console.error('Die lokale HDRI-Umgebung konnte nicht initialisiert werden.', error);
      } finally {
        texture.dispose();
        this.pmrem.dispose();
      }
    }, undefined, error => {
      this.pmrem.dispose();
      console.error('Die lokale HDRI-Umgebung konnte nicht geladen werden.', error);
    });
  }

  set(name: Environment) {
    this.preset = name;
    const settings = presets[name];
    this.skyMaterial.uniforms.horizon.value.setHex(settings.horizon);
    this.skyMaterial.uniforms.zenith.value.setHex(settings.zenith);
    this.skyMaterial.uniforms.cloudColor.value.setHex(settings.cloud);
    this.skyMaterial.uniforms.sunColor.value.setHex(settings.sunColor);
    this.skyMaterial.uniforms.sunGlow.value = name === 'Night' || name === 'Fog' ? 0 : name === 'Rain' || name === 'Overcast' ? 0.08 : 1;
    this.skyMaterial.uniforms.cloudCover.value = settings.cloudCover;
    this.skyMaterial.uniforms.cloudDensity.value = settings.skyClouds;
    this.sunDirection.set(Math.cos(settings.sunElevation) * Math.sin(settings.sunAzimuth),
      Math.sin(settings.sunElevation), Math.cos(settings.sunElevation) * Math.cos(settings.sunAzimuth)).normalize();
    this.sun.color.setHex(settings.sunColor);
    this.sun.intensity = settings.sunIntensity;
    this.ambient.color.setHex(settings.ambientColor);
    this.ambient.groundColor.setHex(settings.groundColor);
    this.ambient.intensity = settings.ambientIntensity;
    this.scene.fog?.color.setHex(settings.fog);
    if (this.scene.fog instanceof T.FogExp2) this.scene.fog.density = settings.fogDensity;
    this.updateIntensity();
  }

  quality(level: number) {
    this.level = level;
    this.sun.castShadow = level > 0 && this.sunDirection.y > 0.04;
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.sun.shadow.mapSize.setScalar([0, 1024, 1536, 2048, 4096][level]);
  }

  update(subject: T.Vector3, cameraPosition: T.Vector3, time: number) {
    this.sky.position.copy(cameraPosition);
    this.skyMaterial.uniforms.time.value = time;
    this.sun.target.position.copy(subject);
    this.sun.position.copy(subject).addScaledVector(this.sunDirection, 125);
  }

  private updateIntensity() {
    const settings = presets[this.preset];
    this.scene.environmentIntensity = settings.environmentIntensity;
    this.renderer.toneMappingExposure = settings.exposure;
    this.sun.castShadow = this.level > 0 && this.sunDirection.y > 0.04;
  }
}
