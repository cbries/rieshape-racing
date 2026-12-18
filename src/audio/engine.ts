import { random } from '../core/math.ts';
import type { Car } from '../vehicles/car.ts';

export class Sound {
  volume = 0.55;
  effects = true;
  private context?: AudioContext;
  private master?: GainNode;
  private motor?: OscillatorNode;
  private harmonic?: OscillatorNode;
  private drive?: GainNode;
  private wind?: GainNode;
  private skid?: GainNode;
  private opponentMotor?: OscillatorNode;
  private opponentGain?: GainNode;
  private opponentPan?: StereoPannerNode;
  private grit?: AudioBuffer;
  private gear = 1;
  private hit = false;
  private count = -1;

  async unlock() {
    if (!this.context) {
      const ctx = new AudioContext();
      this.context = ctx;
      this.master = ctx.createGain(); this.master.gain.value = 0; this.master.connect(ctx.destination);
      this.motor = ctx.createOscillator(); this.motor.type = 'triangle';
      this.harmonic = ctx.createOscillator(); this.harmonic.type = 'sawtooth';
      const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 510;
      const partial = ctx.createGain(); partial.gain.value = 0.22;
      this.drive = ctx.createGain(); this.drive.gain.value = 0;
      this.motor.connect(filter); this.harmonic.connect(partial).connect(filter); filter.connect(this.drive).connect(this.master);
      this.motor.start(); this.harmonic.start();
      this.opponentMotor = ctx.createOscillator(); this.opponentMotor.type = 'triangle';
      this.opponentGain = ctx.createGain(); this.opponentGain.gain.value = 0;
      this.opponentPan = ctx.createStereoPanner();
      this.opponentMotor.connect(this.opponentGain).connect(this.opponentPan).connect(this.master);
      this.opponentMotor.start();
      const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), data = noise.getChannelData(0), rng = random(174);
      for (let i = 0; i < data.length; i++) data[i] = rng() * 2 - 1;
      this.grit = noise;
      const source = ctx.createBufferSource(); source.buffer = noise; source.loop = true;
      this.wind = ctx.createGain(); this.skid = ctx.createGain();
      this.wind.gain.value = this.skid.gain.value = 0;
      const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 450;
      const tire = ctx.createBiquadFilter(); tire.type = 'bandpass'; tire.frequency.value = 1760; tire.Q.value = 4;
      source.connect(air).connect(this.wind).connect(this.master);
      source.connect(tire).connect(this.skid).connect(this.master); source.start();
    }
    await this.context.resume();
  }

  async capture() {
    await this.unlock();
    if (!this.context || !this.master) throw new Error('Der Spielton ist nicht für die Aufnahme verfügbar.');
    const destination = this.context.createMediaStreamDestination(), master = this.master;
    master.connect(destination);
    return {
      stream: destination.stream,
      release() {
        master.disconnect(destination);
        destination.stream.getTracks().forEach(track => track.stop());
      },
    };
  }

  private tone(freq: number, end: number, seconds: number, volume: number, type: OscillatorType) {
    if (!this.effects || !this.context || !this.master) return;
    const ctx = this.context, t = ctx.currentTime;
    const oscillator = ctx.createOscillator(), gain = ctx.createGain();
    oscillator.type = type; oscillator.frequency.setValueAtTime(freq, t); oscillator.frequency.exponentialRampToValueAtTime(end, t + seconds);
    gain.gain.setValueAtTime(volume, t); gain.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    oscillator.connect(gain).connect(this.master); oscillator.start(t); oscillator.stop(t + seconds);
  }
  reset() { this.gear = 1; this.count = -1; this.hit = false; }

  update(car: Car, cars: Car[], running: boolean, countdown: number) {
    const ctx = this.context;
    if (!ctx || !this.master || !this.motor || !this.harmonic || !this.drive || !this.skid || !this.wind) return;
    const t = ctx.currentTime;
    this.master.gain.setTargetAtTime(running ? this.volume * 0.68 : 0, t, 0.055);
    const frequency = 38 + car.rpm * 122 + Math.abs(car.speed) * 0.29;
    this.motor.frequency.setTargetAtTime(frequency, t, 0.052);
    this.harmonic.frequency.setTargetAtTime(frequency * 2.013, t, 0.052);
    this.drive.gain.setTargetAtTime(0.15 + car.input.throttle * 0.19, t, 0.075);
    this.wind.gain.setTargetAtTime(this.effects ? 0.024 + Math.abs(car.speed) / 195 : 0, t, 0.12);
    this.skid.gain.setTargetAtTime(this.effects ? Math.min(0.48, Math.max(0, Math.abs(car.slip) - 0.58) * 0.085) : 0, t, 0.08);
    if (this.opponentMotor && this.opponentGain && this.opponentPan) {
      let nearest: Car | undefined, distance = 24;
      for (const other of cars) {
        if (other === car) continue;
        const d = Math.hypot(car.x - other.x, car.z - other.z);
        if (d < distance) { nearest = other; distance = d; }
      }
      if (nearest) {
        const lateral = (nearest.x - car.x) * Math.cos(car.h) - (nearest.z - car.z) * Math.sin(car.h);
        this.opponentPan.pan.setTargetAtTime(Math.max(-1, Math.min(1, lateral / 9)), t, 0.16);
        this.opponentMotor.frequency.setTargetAtTime(39 + nearest.rpm * 105 + Math.abs(nearest.speed) * 0.4, t, 0.11);
      }
      this.opponentGain.gain.setTargetAtTime(this.effects ? (1 - distance / 24) ** 2 * 0.12 : 0, t, 0.14);
    }
    if (!running) return;
    const next = Math.ceil(countdown);
    if (next !== this.count && (next > 0 || this.count > 0)) this.tone(next ? 468 : 820, next ? 468 : 990, next ? 0.15 : 0.56, 0.4, 'sine');
    this.count = next;
    if (car.gear !== this.gear) this.tone(140, 62, 0.1, 0.21, 'triangle');
    this.gear = car.gear;
    if (car.collision && !this.hit && this.effects && this.grit) {
      this.tone(92, 26, 0.23, 0.49, 'triangle');
      const source = ctx.createBufferSource(), gain = ctx.createGain(), low = ctx.createBiquadFilter();
      source.buffer = this.grit; low.type = 'lowpass'; low.frequency.value = 360;
      gain.gain.setValueAtTime(0.32, t); gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      source.connect(low).connect(gain).connect(this.master); source.start(t); source.stop(t + 0.27);
    }
    this.hit = car.collision > 0;
  }
}
