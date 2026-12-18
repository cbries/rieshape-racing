import { blend, clamp } from '../core/math.ts';
import { controls } from '../vehicles/car.ts';

const drivingKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);
type Action = 'pause' | 'camera' | 'reset' | 'auto' | 'debug';
const shortcuts = new Map<string, Action>([
  ['KeyP', 'pause'], ['Escape', 'pause'], ['KeyC', 'camera'], ['KeyR', 'reset'], ['KeyT', 'auto'], ['F3', 'debug'],
]);

export class Input {
  private readonly keys = new Set<string>();
  private readonly touches = new Map<number, string>();
  private gamepad: Gamepad | null = null;
  private readonly gamepadPrevious = new Set<number>();
  readonly value = controls();
  sensitivity = 1;
  assist = false;
  active = false;

  constructor(container: HTMLElement, action: (name: Action) => void) {
    window.addEventListener('keydown', e => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) {
        if (e.code !== 'Escape') return;
      }
      const shortcut = shortcuts.get(e.code);
      if (shortcut && (this.active || shortcut === 'pause' || shortcut === 'debug')) {
        e.preventDefault();
        if (!e.repeat) action(shortcut);
      }
      if (this.active && drivingKeys.has(e.code)) {
        if (e.code === 'Space' && e.target instanceof HTMLButtonElement) return;
        e.preventDefault();
        this.keys.add(e.code);
      }
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.clear());
    container.addEventListener('pointerdown', e => {
      if (!(e.target instanceof HTMLElement)) return;
      const name = e.target.dataset.touch;
      if (!name || !this.active) return;
      e.preventDefault();
      e.target.setPointerCapture(e.pointerId);
      this.touches.set(e.pointerId, name);
      e.target.classList.add('pressed');
    });
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) container.addEventListener(event, e => {
      if (e instanceof PointerEvent) this.touches.delete(e.pointerId);
      if (e.target instanceof HTMLElement) e.target.classList.remove('pressed');
    });
    this.poll = () => {
      this.gamepad = navigator.getGamepads?.().find(g => g?.connected) ?? null;
      const buttons = [[9, 'pause'], [3, 'camera'], [2, 'reset'], [8, 'auto']] as const;
      for (const [id, name] of buttons) {
        if (this.gamepad?.buttons[id]?.pressed) {
          if (!this.gamepadPrevious.has(id) && (this.active || name === 'pause')) action(name);
          this.gamepadPrevious.add(id);
        } else this.gamepadPrevious.delete(id);
      }
    };
  }
  readonly poll: () => void;

  clear() {
    this.keys.clear(); this.touches.clear();
    this.value.steer = this.value.throttle = this.value.brake = 0;
    this.value.handbrake = false;
    document.querySelectorAll('.pressed').forEach(node => node.classList.remove('pressed'));
  }

  sample(dt: number) {
    const pad = this.gamepad;
    let left = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    let right = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    let up = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    let down = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    let handbrake = this.keys.has('Space') || !!pad?.buttons[0]?.pressed;
    for (const touch of this.touches.values()) {
      if (touch === 'left') left = true; if (touch === 'right') right = true;
      if (touch === 'up') up = true; if (touch === 'down') down = true;
      if (touch === 'hand') handbrake = true;
    }
    const axis = pad?.axes[0] ?? 0;
    const stick = Math.abs(axis) > 0.14 ? Math.sign(axis) * (Math.abs(axis) - 0.14) / 0.86 : 0;
    // Cars face +Z, so positive yaw turns to the driver's left (+X).
    const steer = clamp((Number(left) - Number(right) - stick) * this.sensitivity, -1, 1);
    this.value.steer += (steer - this.value.steer) * blend(steer === 0 ? 13 : 7.8, dt);
    this.value.brake = Math.max(Number(down), pad?.buttons[6]?.value ?? 0);
    this.value.throttle = Math.max(Number(up || this.assist && this.value.brake <= 0.05), pad?.buttons[7]?.value ?? 0);
    this.value.handbrake = handbrake;
    return this.value;
  }
}
