import { perspectives } from '../cameras/director.ts';
import { clamp } from '../core/math.ts';
import type { Race } from '../game/race.ts';
import type { StartCue } from '../rendering/start-lights.ts';
import type { View } from '../rendering/view.ts';
import type { Track } from '../track/track.ts';
import { maxCars } from '../vehicles/car.ts';
import { updateAvatar } from './avatar.ts';
import { profile, route } from './track-map.ts';

export function element<T extends HTMLElement>(id: string, type: { new(): T }): T {
  const node = document.getElementById(id);
  if (!(node instanceof type)) throw new Error(`UI-Element fehlt: ${id}`);
  return node;
}
export const byId = (id: string) => element(id, HTMLElement);
export const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds)) return '—';
  const ms = Math.round(Math.max(0, seconds) * 1000);
  return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
};
const pad = (n: number) => String(n).padStart(2, '0');

export function lapLabel(race: Race, slot: number) {
  const laps = race.cars[slot].laps;
  const lap = race.options.mode === 'practice' ? laps + 1 : Math.min(laps + 1, race.options.laps);
  return `${pad(lap)} / ${race.options.mode === 'practice' ? '∞' : pad(race.options.laps)}`;
}

export class Hud {
  private readonly speed = byId('speed');
  private readonly gear = byId('gear');
  private readonly place = byId('place');
  private readonly lap = byId('lap');
  private readonly lapTime = byId('lapTime');
  private readonly best = byId('best');
  private readonly focus = byId('focus');
  private readonly camera = byId('cameraName');
  private readonly rpm = byId('rpm');
  private readonly count = byId('countdown');
  private readonly stat = byId('stats');
  private readonly fx = byId('speedfx');
  private readonly standings = byId('standings');
  private readonly map: CanvasRenderingContext2D;
  private route!: ReturnType<typeof route>;
  private readonly section = byId('sectionName');
  private readonly split = byId('sectionTime');
  private readonly sector = byId('sectorTime');
  private readonly graph = element('debugProfile', HTMLCanvasElement);
  private readonly rows: { li: HTMLLIElement; rank: HTMLElement; name: Text; icon: HTMLElement; gap: HTMLElement }[] = [];
  private readonly avatar: (race: Race, slot: number) => string | undefined;

  constructor(track: Track, avatar: (race: Race, slot: number) => string | undefined) {
    this.avatar = avatar;
    const ctx = element('map', HTMLCanvasElement).getContext('2d');
    if (!ctx) throw new Error('Canvas 2D für die Streckenkarte nicht verfügbar.');
    this.map = ctx;
    this.setTrack(track);
    for (let i = 0; i < maxCars; i++) {
      const li = document.createElement('li'), rank = document.createElement('b');
      const label = document.createElement('span'), icon = document.createElement('span'), gap = document.createElement('span');
      const name = document.createTextNode('');
      label.className = 'driver-label'; label.append(icon, name);
      li.append(rank, label, gap); this.standings.append(li);
      this.rows.push({ li, rank, name, icon, gap });
    }
  }
  setTrack(track: Track) {
    const { width, height } = this.map.canvas;
    this.route = route(track, width, height, track.sections.length ? 18 : 25);
    byId('sectionInfo').hidden = byId('mapCredit').hidden = !track.sections.length;
    byId('mapTrack').textContent = track.name.toUpperCase();
  }

  startSignal(cue: StartCue) {
    if (cue === undefined) {
      if (!this.count.hidden) this.count.hidden = true;
      return;
    }
    const text = cue === 'go' ? 'LOS!' : String(cue);
    if (this.count.textContent !== text) {
      this.count.textContent = text;
      this.count.classList.toggle('go', cue === 'go');
    }
    if (this.count.hidden) this.count.hidden = false;
  }

  updateLap(race: Race, focus: number) {
    const text = lapLabel(race, focus);
    if (this.lap.textContent !== text) this.lap.textContent = text;
  }

  update(race: Race, view: View, frame: number, debug: boolean, paused: boolean, replay = false,
    gaps?: readonly (number | null)[]) {
    const car = race.cars[view.director.focus];
    const ring = race.track.id === 'nordschleife';
    const hasSections = race.track.sections.length > 0;
    if (hasSections) {
      this.section.textContent = race.track.sectionAt(car.projection.s);
      const previous = race.track.sections.at(car.section - 1);
      this.split.textContent = previous && car.sectionTime ? `${previous.name} · ${formatTime(car.sectionTime)}` : '';
      this.sector.textContent = `${Math.round(car.y)} m · ` + (car.sector ? `S${car.sector} ${formatTime(car.sectorTime)}` :
        `${(car.projection.s / 1000).toFixed(2).replace('.', ',')} km`);
    }
    const kmh = Math.abs(car.speed) * 3.6;
    this.speed.textContent = String(Math.round(kmh)).padStart(3, '0');
    this.gear.textContent = car.gear === -1 ? 'R' : String(car.gear);
    this.place.textContent = `${pad(race.order.indexOf(car) + 1)} / ${pad(race.cars.length)}`;
    this.lapTime.textContent = formatTime(car.lapStart < 0 ? 0 : race.clock - car.lapStart);
    this.best.textContent = formatTime(car.best);
    this.focus.textContent = race.options.mode === 'watch' || race.spectating ? `${replay ? 'REPLAY' : 'LIVE'} / ${car.name}` :
      race.autoplay ? 'AUTOPILOT AKTIV' : 'RIESHAPE / TELEMETRIE';
    this.camera.textContent = perspectives[view.director.current].toUpperCase();
    this.rpm.style.transform = `scaleX(${car.rpm})`;
    this.fx.style.opacity = paused || view.director.current > 3 ? '0' : String(0.52 * clamp((kmh - 65) / 110, 0, 1));
    for (const [i, row] of this.rows.entries()) {
      const other = race.order[i];
      row.li.hidden = !other;
      if (!other) continue;
      row.li.classList.toggle('focused', car === other);
      row.li.style.setProperty('--marker', other.color);
      row.rank.textContent = pad(i + 1);
      if (row.name.data !== other.name) row.name.data = other.name;
      updateAvatar(row.icon, other.name, this.avatar(race, other.id));
      const gap = gaps ? gaps[i] ?? undefined : race.gap(race.order[0], other);
      row.gap.textContent = other.retired ? 'DNF' : i === 0 ? 'LEAD' : gap === undefined ? '—' : `+${gap.toFixed(1)} s`;
    }
    this.map.clearRect(0, 0, this.map.canvas.width, this.map.canvas.height);
    this.map.lineJoin = 'round';
    const { x, y, outline } = this.route;
    this.map.strokeStyle = '#819ba172'; this.map.lineWidth = ring ? 8 : 12; this.map.stroke(outline);
    this.map.strokeStyle = '#c9ebe9e3'; this.map.lineWidth = ring ? 3 : 4; this.map.stroke(outline);
    for (const c of race.cars) {
      if (c === car || c.retired) continue;
      this.map.beginPath(); this.map.arc(x(c.x), y(c.z), ring ? 5 : 6.4, 0, Math.PI * 2);
      this.map.fillStyle = c.color; this.map.fill();
    }
    this.map.beginPath(); this.map.arc(x(car.x), y(car.z), 9, 0, Math.PI * 2);
    this.map.fillStyle = '#dfff99'; this.map.fill();
    if (debug) this.debug(race, view, frame);
  }
  debug(race: Race, view: View, frame: number) {
    view.sampleVisible();
    const car = race.cars[view.director.focus], s = car.projection.s, p = race.track.at(s);
    this.graph.hidden = !view.chunks;
    if (!this.graph.hidden) profile(race.track, this.graph, s);
    this.stat.textContent = [
      `FPS ${(1000 / frame).toFixed(1)}  |  Frame ${frame.toFixed(2)} ms`,
      `Draw Calls ${view.renderer.info.render.calls}  |  Sichtbar ${view.visible}  |  Render ${view.renderScale.toFixed(2)}×`,
      `Physik ${race.physicsMs.toFixed(2)} ms  |  KI ${race.aiMs.toFixed(2)} ms (HUD-Intervall)`,
      `Geometrien ${view.renderer.info.memory.geometries} | Texturen ${view.renderer.info.memory.textures}`,
      ...(view.chunks ? [`Chunks ${view.chunks} | ${race.track.sectionAt(s)} · ${Math.round(s)} m`,
        `Steigung ${(p.grade * 100).toFixed(1)} % | Quer ${(race.track.crossfall(p, car.projection.lateral) * 100).toFixed(1)} % | KI-Ziel ${Math.round(p.speed * 3.6)} km/h`,
        `${car.surface} · Grip ${race.gripAt(s).toFixed(2)} | Federweg ${car.compression.toFixed(2)} | Flug ${car.air.toFixed(2)} s`] : []),
      ...race.cars.map(c => {
        const ai = race.drivers[c.id];
        return `#${c.id + 11}  ${Math.round(c.speed * 3.6)} km/h  ${!c.id && !race.autoplay ? 'manuell' :
          `${ai.state} → ${Math.round(ai.targetSpeed * 3.6)} km/h${ai.ttc < 3 ? ` / TTC ${ai.ttc.toFixed(1)}s` : ''}`}`;
      }),
    ].join('\n');
    race.aiMs = race.physicsMs = 0;
  }
}
