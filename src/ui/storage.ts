import { qualities } from '../rendering/view.ts';
import type { Quality } from '../rendering/view.ts';
import { environments } from '../game/rules.ts';
import type { Environment } from '../game/rules.ts';
import type { Mode } from '../game/race.ts';
import { isTrack, trackIds, trackVersion } from '../track/track.ts';
import { validTrace } from '../game/ghost.ts';
import type { TrackId } from '../track/track.ts';
import { validAvatar, validDriverName } from '../game/identity.ts';

export const themes = ['apex', 'gtk'] as const;
export type Theme = typeof themes[number];

export interface Result { track: TrackId; mode: Mode; position: number; time: number; best: number; date: number }
export interface DriverProfile { name: string; avatar?: string; externalAvatars: boolean }
export interface Saved {
  settings: { quality: Quality; environment: Environment; theme: Theme; volume: number; effects: boolean; sensitivity: number; assist: boolean; childMode: boolean };
  track: TrackId;
  ringRevision: string;
  monacoRevision: string;
  ghost?: number[];
  bestByTrack: Partial<Record<TrackId, number>>;
  results: Result[];
  unlocked: number[];
  driver: DriverProfile;
}
const key = 'apex-ridge-v1';
const defaultSaved = (): Saved => ({
  settings: { quality: 'Medium', environment: 'Clear', theme: 'apex', volume: 0.55, effects: true, sensitivity: 1, assist: true, childMode: false },
  track: 'nordschleife', ringRevision: trackVersion('nordschleife'), bestByTrack: {}, results: [], unlocked: [0, 1, 2, 3, 4, 5],
  monacoRevision: trackVersion('monaco'),
  driver: { name: '', externalAvatars: false },
});
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
const scalar = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const isResult = (v: unknown): v is Omit<Result, 'track'> & { track?: TrackId } => record(v) &&
  (v.track === undefined || isTrack(v.track)) &&
  (v.mode === 'race' || v.mode === 'time' || v.mode === 'practice' || v.mode === 'watch') &&
  scalar(v.position, 1, 8) && scalar(v.time, 0, Infinity) && scalar(v.best, 0, Infinity) && scalar(v.date, 0, Infinity);

export function load(notify: (message: string) => void): Saved {
  const saved = defaultSaved();
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return saved;
    const data: unknown = JSON.parse(raw);
    if (!record(data) || !record(data.settings)) throw new Error('Unbekanntes Speicherformat');
    if (record(data.driver)) {
      if (validDriverName(data.driver.name)) saved.driver.name = data.driver.name.trim();
      if (validAvatar(data.driver.avatar)) saved.driver.avatar = data.driver.avatar;
      saved.driver.externalAvatars = data.driver.externalAvatars === true;
    }
    const storedQuality = data.settings.quality;
    const q = qualities.find(q => q === storedQuality);
    if (q) saved.settings.quality = q;
    const storedEnvironment = data.settings.environment;
    const environment = environments.find(value => value === storedEnvironment);
    if (environment) saved.settings.environment = environment;
    const storedTheme = data.settings.theme;
    const theme = themes.find(value => value === storedTheme);
    if (theme) saved.settings.theme = theme;
    if (scalar(data.settings.volume, 0, 1)) saved.settings.volume = data.settings.volume;
    if (scalar(data.settings.sensitivity, 0.5, 1.5)) saved.settings.sensitivity = data.settings.sensitivity;
    if (typeof data.settings.effects === 'boolean') saved.settings.effects = data.settings.effects;
    if (typeof data.settings.assist === 'boolean') saved.settings.assist = data.settings.assist;
    if (typeof data.settings.childMode === 'boolean') saved.settings.childMode = data.settings.childMode;
    if (isTrack(data.track)) saved.track = data.track;
    if (scalar(data.best, 0, Infinity)) saved.bestByTrack.ridge = data.best;
    if (record(data.bestByTrack)) for (const id of trackIds) {
      const time = data.bestByTrack[id];
      if (scalar(time, 0, Infinity)) saved.bestByTrack[id] = time;
    }
    if (Array.isArray(data.results))
      saved.results = data.results.filter(isResult).slice(0, 20).map(result => ({ ...result, track: result.track ?? 'ridge' }));
    if (data.ringRevision !== saved.ringRevision) {
      delete saved.bestByTrack.nordschleife;
      saved.results = saved.results.filter(result => result.track !== 'nordschleife');
    } else if (validTrace(data.ghost)) saved.ghost = data.ghost;
    if (data.monacoRevision !== saved.monacoRevision) {
      delete saved.bestByTrack.monaco;
      saved.results = saved.results.filter(result => result.track !== 'monaco');
    }
    if (Array.isArray(data.unlocked)) for (const color of data.unlocked)
      if (scalar(color, 6, 7) && Number.isInteger(color) && !saved.unlocked.includes(color)) saved.unlocked.push(color);
  } catch (error) {
    console.warn('Lokale Spielstände konnten nicht geladen werden.', error);
    notify('Lokale Spielstände konnten nicht geladen werden.');
  }
  return saved;
}

export function save(saved: Saved, notify: (message: string) => void) {
  try { localStorage.setItem(key, JSON.stringify(saved)); }
  catch (error) {
    console.warn('Lokale Spielstände konnten nicht gespeichert werden.', error);
    notify('Lokale Spielstände konnten nicht gespeichert werden.');
  }
}
