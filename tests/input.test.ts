import { afterEach, expect, it, vi } from 'vitest';
import { angle } from '../src/core/math.ts';
import { defaultOptions, Race } from '../src/game/race.ts';
import { Input } from '../src/input/input.ts';
import { STEP } from '../src/physics/physics.ts';
import { Track } from '../src/track/track.ts';

afterEach(() => vi.unstubAllGlobals());

it('lenkt mit Pfeiltasten und WASD in die Richtung des Fahrers', () => {
  const keyboard = new EventTarget();
  vi.stubGlobal('window', keyboard);
  vi.stubGlobal('HTMLInputElement', class {});
  vi.stubGlobal('HTMLSelectElement', class {});
  const input = new Input(documentlessTouch(), () => {});
  input.active = true;
  const track = new Track();
  function key(type: 'keydown' | 'keyup', code: string) {
    keyboard.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code }));
  }
  for (const [code, direction] of [['ArrowLeft', 1], ['ArrowRight', -1], ['KeyA', 1], ['KeyD', -1]] as const) {
    const race = new Race(track, { ...defaultOptions, mode: 'time' }, 0);
    const forward = race.player.h;
    key('keydown', 'ArrowUp');
    for (let i = 0; i < 120; i++) race.step(input.sample(STEP));
    key('keydown', code);
    for (let i = 0; i < 36; i++) race.step(input.sample(STEP));
    expect(angle(race.player.h - forward) * direction).toBeGreaterThan(0.05);
    key('keyup', code);
    key('keyup', 'ArrowUp');
    for (let i = 0; i < 120; i++) input.sample(STEP);
  }
});

it('unterbricht automatisches Gas mit der Gamepad-Bremse', () => {
  vi.stubGlobal('window', new EventTarget());
  const buttons = Array.from({ length: 10 }, () => ({ value: 0, pressed: false }));
  vi.stubGlobal('navigator', { getGamepads: () => [{ connected: true, axes: [0], buttons }] });
  const input = new Input(documentlessTouch(), () => {});
  input.assist = true;
  input.poll();
  expect(input.sample(STEP).throttle).toBe(1);
  buttons[6].value = 0.7;
  expect(input.sample(STEP)).toMatchObject({ throttle: 0, brake: 0.7 });
});

function documentlessTouch(): HTMLElement {
  return Object.create(null, { addEventListener: { value: () => {} } });
}
