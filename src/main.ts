import './ui/style.css';
import './ui/gtk.css';
import { Sound } from './audio/engine.ts';
import { blend } from './core/math.ts';
import { layers } from './debug/overlay.ts';
import { Race, defaultOptions } from './game/race.ts';
import { LapGhost } from './game/ghost.ts';
import { validAvatar, validDriverName } from './game/identity.ts';
import type { RaceOptions } from './game/race.ts';
import { environmentNames, environments, stageNames, teamNames } from './game/rules.ts';
import { Input } from './input/input.ts';
import { childAssist } from './input/child-assist.ts';
import { RemoteRace } from './net/remote-race.ts';
import { Playback } from './net/replay-player.ts';
import { readReplay, replayExtension } from './net/replay.ts';
import { checkVideoExport, recordCanvas, saveVideo } from './net/video.ts';
import { videoFps, videoSeconds } from './net/video-format.ts';
import type { Grid } from './net/protocol.ts';
import { STEP } from './physics/physics.ts';
import { View, qualities } from './rendering/view.ts';
import { startCue } from './rendering/start-lights.ts';
import { isTrack, layouts, Track, trackIds } from './track/track.ts';
import type { TrackId } from './track/track.ts';
import { updateAvatar } from './ui/avatar.ts';
import { byId, element, formatTime, Hud } from './ui/hud.ts';
import { Online } from './ui/online.ts';
import { load, save, themes } from './ui/storage.ts';
import { previewMap, profile } from './ui/track-map.ts';
import { controls, liveries } from './vehicles/car.ts';

function boot() {
  const menu = byId('menu'), raceHud = byId('hud'), pause = byId('pause'), settings = byId('settings');
  const cinema = byId('cinema'), openCinema = byId('openCinema'), closeCinema = byId('closeCinema');
  const results = byId('results'), unlock = byId('unlock'), debugPanel = byId('debug'), notice = byId('notice');
  const videoDialog = element('videoDialog', HTMLDialogElement), videoStatus = byId('videoStatus');
  const videoProgress = element('videoProgress', HTMLProgressElement), videoLink = element('videoDownload', HTMLAnchorElement);
  const videoClose = byId('videoClose');
  const select = (id: string) => element(id, HTMLSelectElement);
  const field = (id: string) => element(id, HTMLInputElement);
  const mode = select('mode'), difficulty = select('difficulty'), laps = select('laps'), opponents = select('opponents');
  const trackSelect = select('track');
  let noticeTimer: number | undefined, color = 0, debug = false;
  let scene: 'menu' | 'race' | 'pause' | 'results' = 'menu';
  let previous = 0, accumulator = 0, hudTimer = 0, frameMs = 16.67, seed = 0, savedLaps = 0;

  function notify(message: string) {
    notice.hidden = false; notice.textContent = message;
    clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => { notice.hidden = true; }, 4300);
  }
  const saved = load(notify);
  const ridge = new Track();
  let selectedTrack = saved.track === 'ridge' ? ridge : new Track(saved.track);
  const gridTrack = (id: TrackId = 'ridge') => id === 'ridge' ? ridge : id === selectedTrack.id ? selectedTrack : new Track(id);
  let race = new Race(selectedTrack, { ...defaultOptions, environment: saved.settings.environment });
  const canvas = element('world', HTMLCanvasElement), view = new View(canvas, selectedTrack);
  const hud = new Hud(selectedTrack, (subject, slot) => {
    if (!remote && !playback && slot === 0 && subject.options.mode !== 'watch') return saved.driver.avatar;
    const ownAvatar = remote && !subject.spectating && slot === subject.playerSlot && subject.avatars[slot] === saved.driver.avatar;
    return ownAvatar || saved.driver.externalAvatars ? subject.avatars[slot] ?? undefined : undefined;
  }), sound = new Sound();
  const input = new Input(byId('touch'), action);
  const idle = controls();
  let remote: RemoteRace | undefined;
  let playback: Playback | undefined, replayAvailable = false;
  let videoJob: AbortController | undefined, videoPreparing = false;
  let recording: { started: number; stop: () => void; slot: number; frames: number } | undefined;
  const online = new Online(enterGrid, state => remote?.receive(state, performance.now()), () => {
    input.clear();
  }, () => {
    if (!remote) return;
    remote = undefined;
    home(); online.open();
    notify('Dieses Online-Rennen ist nicht mehr verfügbar.');
  }, (id, ok) => {
    if (remote?.id !== id) return;
    replayAvailable = ok;
    byId('replayStatus').textContent = ok ? 'Replay gespeichert. Es kann ohne Server abgespielt werden.' : 'Replay konnte nicht gespeichert werden.';
    byId('downloadReplay').hidden = !ok || scene !== 'results';
  }, notify, view.assetsReady, () => input.clear(), saved.driver);
  const driverName = field('driverName'), driverAvatar = field('driverAvatar'), externalAvatars = field('externalAvatars');
  const avatarPreview = byId('avatarPreview'), avatarPreviewError = byId('avatarPreviewError');
  const refreshAvatarPreview = () => updateAvatar(avatarPreview, saved.driver.name || 'PLAYER', saved.driver.avatar,
    failed => { avatarPreviewError.hidden = !failed; });
  driverName.value = saved.driver.name; driverAvatar.value = saved.driver.avatar ?? '';
  externalAvatars.checked = saved.driver.externalAvatars;
  refreshAvatarPreview();
  driverName.onchange = () => {
    const name = driverName.value.trim();
    if (name && !validDriverName(name)) {
      notify('Der Fahrername darf höchstens 24 Zeichen und keine Steuerzeichen enthalten.');
      driverName.value = saved.driver.name; return;
    }
    saved.driver.name = driverName.value = name;
    field('onlineName').value = name || 'Gast';
    refreshAvatarPreview();
    applyDriver(race);
    save(saved, notify);
  };
  field('onlineName').onchange = () => {
    const name = field('onlineName').value.trim();
    if (!validDriverName(name)) return;
    saved.driver.name = driverName.value = name;
    refreshAvatarPreview();
    applyDriver(race);
    save(saved, notify);
  };
  driverAvatar.onchange = () => {
    const avatar = driverAvatar.value.trim() || undefined;
    if (!validAvatar(avatar)) {
      notify('Das Profilbild benötigt eine HTTPS-URL ohne Anmeldedaten.');
      driverAvatar.value = saved.driver.avatar ?? ''; return;
    }
    saved.driver.avatar = avatar;
    refreshAvatarPreview();
    save(saved, notify);
  };
  externalAvatars.onchange = () => {
    saved.driver.externalAvatars = externalAvatars.checked;
    save(saved, notify);
  };
  function applyDriver(subject: Race) {
    if (!remote && !playback && subject.options.mode !== 'watch') subject.cars[0].name = saved.driver.name || 'PLAYER';
  }
  function applySettings() {
    if (select('quality').value !== saved.settings.quality) select('quality').value = saved.settings.quality;
    if (select('environment').value !== saved.settings.environment) select('environment').value = saved.settings.environment;
    select('theme').value = saved.settings.theme;
    document.documentElement.dataset.theme = saved.settings.theme;
    sound.volume = saved.settings.volume; sound.effects = saved.settings.effects;
    input.sensitivity = saved.settings.sensitivity; input.assist = saved.settings.assist;
  }
  view.quality(saved.settings.quality);
  view.environment(saved.settings.environment);
  for (const environment of environments) select('environment').add(new Option(environmentNames[environment], environment));
  applySettings();
  field('volume').value = String(saved.settings.volume); field('audioFx').checked = saved.settings.effects;
  field('sensitivity').value = String(saved.settings.sensitivity); field('assist').checked = saved.settings.assist;
  field('childMode').checked = saved.settings.childMode;
  for (const id of ['quality', 'environment', 'theme', 'volume', 'audioFx', 'sensitivity', 'assist', 'childMode']) byId(id).addEventListener('change', () => {
    const quality = qualities.find(v => v === select('quality').value);
    if (!quality) { notify('Ungültige Grafikqualität.'); return; }
    const environment = environments.find(v => v === select('environment').value);
    if (!environment) { notify('Ungültige Umgebungsstimmung.'); return; }
    const theme = themes.find(v => v === select('theme').value);
    if (!theme) { notify('Ungültiges Design.'); return; }
    if (quality !== saved.settings.quality) view.quality(quality);
    if (environment !== saved.settings.environment && !remote && !playback) {
      race.options.environment = environment;
      view.environment(environment);
    }
    saved.settings = {
      quality, environment, theme, volume: field('volume').valueAsNumber, effects: field('audioFx').checked,
      sensitivity: field('sensitivity').valueAsNumber, assist: field('assist').checked, childMode: field('childMode').checked,
    };
    applySettings(); save(saved, notify);
  });
  for (const id of trackIds) trackSelect.add(new Option(layouts[id].name, id));
  const trackData = element('trackData', HTMLAnchorElement);
  const setTrackData = () => {
    const dataFile = selectedTrack.id === 'monaco' ? 'monaco.json' : 'nordschleife.json';
    trackData.href = new URL(`./track/${dataFile}`, import.meta.url).href;
    trackData.download = dataFile;
  };
  setTrackData();
  trackSelect.value = saved.track;
  trackSelect.addEventListener('change', () => {
    const id = trackSelect.value;
    if (!isTrack(id)) { notify('Ungültige Rennstrecke.'); trackSelect.value = saved.track; return; }
    if (id === selectedTrack.id) return;
    selectedTrack = id === 'ridge' ? ridge : new Track(id);
    saved.track = id;
    setTrackData(); preview(); trackSummary(); save(saved, notify);
  });
  function preview() {
    race = new Race(selectedTrack, { ...defaultOptions, color, environment: saved.settings.environment });
    hud.setTrack(selectedTrack);
    view.reset(race);
  }
  function trackSummary() {
    byId('trackName').textContent = selectedTrack.name.toUpperCase();
    const ring = selectedTrack.id === 'nordschleife';
    const monaco = selectedTrack.id === 'monaco';
    byId('distance').textContent = ring || monaco ? (selectedTrack.length / 1000).toFixed(3).replace('.', ',') :
      (selectedTrack.length / 1000).toFixed(2);
    byId('record').textContent = formatTime(saved.bestByTrack[selectedTrack.id] ?? Infinity);
    byId('ringCard').hidden = !ring;
    byId('monacoCard').hidden = !monaco;
    if (ring) {
      previewMap(selectedTrack, element('ringPreview', HTMLCanvasElement));
      profile(selectedTrack, element('ringProfile', HTMLCanvasElement));
      byId('ringBest').textContent = byId('record').textContent;
    }
    if (monaco) {
      previewMap(selectedTrack, element('monacoPreview', HTMLCanvasElement));
      profile(selectedTrack, element('monacoProfile', HTMLCanvasElement));
      byId('monacoBest').textContent = byId('record').textContent;
    }
  }
  for (let n = 0; n < 8; n++) opponents.add(new Option(String(n), String(n)));
  opponents.value = '7';
  mode.addEventListener('change', syncForm);
  function syncForm() {
    laps.disabled = mode.value === 'practice';
    opponents.disabled = mode.value === 'time' || mode.value === 'watch';
    const text = mode.value === 'watch' ? 'ÜBERTRAGUNG STARTEN' : mode.value === 'practice' ? 'TRAINING STARTEN' :
      mode.value === 'time' ? 'ZEITRENNEN STARTEN' : 'RENNEN STARTEN';
    byId('start').firstChild!.textContent = `${text} `;
  }
  function swatches() {
    const list = byId('swatches'); list.replaceChildren();
    for (const [i, [name, hex]] of liveries.entries()) {
      const b = document.createElement('button'); b.type = 'button';
      b.style.setProperty('--swatch', hex); b.setAttribute('aria-label', name);
      b.setAttribute('aria-pressed', String(i === color)); b.disabled = !saved.unlocked.includes(i);
      if (b.disabled) {
        b.textContent = '×';
        b.title = i === 6 ? 'Ein Menschenrennen oder Zeitrennen abschließen' : 'Ein Menschenrennen mit Gegnern gewinnen';
      }
      b.onclick = () => {
        color = i;
        preview(); swatches();
        byId('swatches').querySelectorAll('button')[i]?.focus();
      };
      list.append(b);
    }
    byId('liveryName').textContent = liveries[color][0];
  }
  function switchScene(next: typeof scene) {
    scene = next;
    cinema.hidden = true; debugPanel.hidden = !debug;
    menu.hidden = scene !== 'menu'; raceHud.hidden = scene === 'menu';
    pause.hidden = scene !== 'pause'; results.hidden = scene !== 'results';
    input.active = scene === 'race'; input.clear();
    byId('touch').hidden = race.options.mode === 'watch' || race.autoplay || race.spectating;
    byId('autoBtn').hidden = !race.spectating && (!!remote || race.options.mode === 'watch');
    byId('autoBtn').textContent = race.spectating ? 'REGIE' : 'AUTO';
    byId('autoBtn').setAttribute('aria-label', race.spectating ? 'Automatische Regie umschalten' : 'Autopilot umschalten');
    byId('spectateNext').hidden = !race.spectating || scene !== 'race';
    byId('onlineIndicator').hidden = !remote || scene === 'menu';
    online.chat.inRace(!!remote && scene === 'race');
    byId('onlinePause').hidden = !remote;
    byId('restart').hidden = !!remote || !!playback;
    byId('onlineSaved').hidden = !remote || remote.grid.stage === 'training' || online.room?.format === 'showcase';
    byId('replayStatus').hidden = !remote || !online.room?.recording;
    byId('downloadReplay').hidden = !remote || !replayAvailable || scene !== 'results';
    byId('replayControls').hidden = !playback || scene !== 'race';
    byId('exportVideo').hidden = import.meta.env.MODE === 'pages';
    byId('exportResultVideo').hidden = import.meta.env.MODE === 'pages' || !playback || scene !== 'results';
    byId('again').textContent = remote ? 'ZURÜCK ZUM RENNERAUM' : playback ? 'REPLAY ERNEUT ABSPIELEN' : 'NOCH EIN RENNEN';
    byId('pausing').setAttribute('aria-label', remote ? 'Rennmenü' : 'Pause');
    byId('autoBtn').setAttribute('aria-pressed', String(race.spectating ? view.director.auto : race.autoplay));
    if (scene === 'menu') {
      trackSummary();
      byId('speedfx').style.opacity = '0';
    }
  }
  function start(options: RaceOptions, track = selectedTrack) {
    const next = new Race(track, { ...options, environment: saved.settings.environment });
    if (track.id === 'nordschleife' && options.mode !== 'watch') next.ghost = new LapGhost(saved.ghost);
    begin(next);
  }
  function enterGrid(grid: Grid) {
    if (remote?.id === grid.id) { remote.resync(); return; }
    if (!settings.hidden) settingsOpen(false);
    playback = undefined; replayAvailable = false;
    remote = new RemoteRace(gridTrack(grid.track), grid);
    byId('onlineSaved').textContent = 'Noch nicht gespeichert.';
    byId('replayStatus').textContent = 'Aufzeichnung läuft.';
    begin(remote.race);
    if (grid.stage) notify(stageNames[grid.stage]);
  }
  function begin(next: Race) {
    applyDriver(next);
    race = next;
    hud.setTrack(race.track);
    view.environment(next.options.environment ?? saved.settings.environment);
    view.reset(race); sound.reset();
    accumulator = savedLaps = 0;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    switchScene('race');
    hud.startSignal(startCue(race));
    hud.update(race, view, frameMs, debug, false);
    void sound.unlock().catch(error => {
      console.warn('Web Audio konnte nicht aktiviert werden.', error);
      notify('Sound konnte nicht aktiviert werden. Das Rennen läuft ohne Ton.');
    });
  }
  function home() {
    if (remote) online.leave();
    remote = undefined; playback = undefined;
    view.environment(saved.settings.environment);
    preview(); swatches(); switchScene('menu');
  }
  function settingsOpen(toggle: boolean) {
    settings.hidden = !toggle;
    if (toggle) {
      menu.inert = true; pause.inert = true;
      byId('settingsTitle').focus();
    } else {
      menu.inert = false; pause.inert = false;
      (scene === 'menu' ? byId('openSettings') : byId('pauseSettings')).focus();
    }
  }
  function cinemaOpen(open: boolean) {
    cinema.hidden = !open; menu.hidden = open;
    debugPanel.hidden = open || !debug;
    byId('cinemaTrack').textContent = selectedTrack.name;
    view.environment(open ? 'Sunset' : saved.settings.environment);
    view.director.reset();
    (open ? closeCinema : openCinema).focus();
  }
  openCinema.onclick = () => cinemaOpen(true);
  closeCinema.onclick = () => cinemaOpen(false);

  function action(name: 'pause' | 'camera' | 'reset' | 'auto' | 'debug') {
    if (videoDialog.open) return;
    if (!cinema.hidden) {
      if (name === 'pause') cinemaOpen(false);
      return;
    }
    if (name === 'pause') {
      if (!settings.hidden) settingsOpen(false);
      else if (online.visible) return;
      else if (scene === 'race') { switchScene('pause'); byId('resume').focus(); }
      else if (scene === 'pause') {
        switchScene('race');
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      }
    }
    if (name === 'debug') {
      debug = !debug; debugPanel.hidden = !debug;
      if (!debug) document.activeElement instanceof HTMLElement && document.activeElement.blur();
    }
    if (scene !== 'race') return;
    if (name === 'camera') {
      if (race.spectating) race.playerSlot = view.director.focus;
      view.director.cycle(); notify(perspectivesLabel());
    }
    if (name === 'auto' && (race.options.mode === 'watch' || race.spectating)) {
      if (race.spectating) race.playerSlot = view.director.focus;
      view.director.auto = !view.director.auto; view.director.reset();
      byId('autoBtn').setAttribute('aria-pressed', String(view.director.auto));
      notify(view.director.auto ? 'Automatische Regie' : 'Manuelle Kamera');
      return;
    }
    if (remote || playback) return;
    if (name === 'reset' && race.options.mode !== 'watch') race.reset();
    if (name === 'auto') {
      race.autoplay = !race.autoplay;
      if (race.autoplay) race.assisted = true;
      byId('touch').hidden = race.autoplay; input.clear();
      byId('autoBtn').setAttribute('aria-pressed', String(race.autoplay));
      notify(race.autoplay ? 'Autopilot aktiviert' : 'Manuelle Steuerung');
    }
  }
  function perspectivesLabel() { return `Kameraperspektive ${view.director.index + 1} / 6`; }
  function updateRecords() {
    if (race.player.laps === savedLaps) return;
    savedLaps = race.player.laps;
    const id = race.track.id;
    if (!race.assisted && race.options.mode !== 'watch' && race.player.best < (saved.bestByTrack[id] ?? Infinity)) {
      if (race.ghost) saved.ghost = race.ghost.best = race.ghost.completed;
      saved.bestByTrack[id] = race.player.best; save(saved, notify);
    }
  }
  function finish() {
    const pos = race.order.indexOf(race.player) + 1;
    const body = byId('resultsBody'); body.replaceChildren();
    for (const [index, car] of race.order.entries()) {
      const tr = document.createElement('tr');
      for (const label of [String(index + 1), car.name,
        Number.isFinite(car.finish) ? formatTime(car.finish) : remote || playback ? 'Nicht im Ziel' : `Runde ${car.laps + 1} · läuft`, formatTime(car.best)]) {
        const td = document.createElement('td'); td.textContent = label; tr.append(td);
      }
      body.append(tr);
    }
    unlock.textContent = '';
    byId('challengeResult').hidden = !race.options.challenge;
    if (race.options.challenge) byId('challengeResult').textContent = pos === 1 && !race.assisted && !race.player.resets
      ? 'Green Hell: Challenge bestanden!' : 'Challenge verpasst: Gewinne ohne Autopilot, Kindermodus oder Zurücksetzen.';
    const teamGrid = (remote ?? playback?.presenter)?.grid;
    const teamResult = byId('teamResult');
    teamResult.hidden = !teamGrid?.teams;
    if (teamGrid?.teams) {
      const points = [0, 0];
      for (const [index, car] of race.order.entries())
        if (Number.isFinite(car.finish)) points[teamGrid.teams[car.id]] += race.cars.length - index;
      teamResult.textContent = `${teamNames[0]} ${points[0]} : ${points[1]} ${teamNames[1]} · ` +
        (points[0] === points[1] ? 'Unentschieden' : `Team ${teamNames[points[0] > points[1] ? 0 : 1]} gewinnt`);
    }
    if (!remote && !playback && race.options.mode !== 'watch' && Number.isFinite(race.player.best)) {
      saved.results.unshift({ track: race.track.id, mode: race.options.mode, position: pos, time: race.player.finish,
        best: race.player.best, date: Date.now() });
      saved.results.length = Math.min(saved.results.length, 20);
      if (!race.assisted && !saved.unlocked.includes(6)) { saved.unlocked.push(6); unlock.textContent = 'Lagoon freigeschaltet.'; }
      if (!race.assisted && pos === 1 && race.cars.length > 1 && !saved.unlocked.includes(7)) {
        saved.unlocked.push(7); unlock.textContent += ' Ember freigeschaltet.';
      }
      save(saved, notify);
    }
    switchScene('results'); byId('again').focus();
  }
  swatches(); syncForm(); switchScene('menu'); view.reset(race);
  byId('ringChallenge').onclick = () => {
    if (selectedTrack.id === 'nordschleife')
      start({ mode: 'race', difficulty: 'Expert', laps: 1, opponents: 7, seed: ++seed, color, challenge: true });
  };
  element('setup', HTMLFormElement).addEventListener('submit', event => {
    event.preventDefault();
    const chosen = mode.value, grade = difficulty.value;
    if ((chosen !== 'race' && chosen !== 'time' && chosen !== 'practice' && chosen !== 'watch') ||
      (grade !== 'Rookie' && grade !== 'Professional' && grade !== 'Expert')) {
      notify('Ungültiger Spielmodus oder Schwierigkeitsgrad.'); return;
    }
    start({ mode: chosen, difficulty: grade, laps: Number(laps.value), opponents: Number(opponents.value), seed: ++seed, color });
  });
  for (const [id, handler] of [
    ['openSettings', () => settingsOpen(true)], ['pauseSettings', () => settingsOpen(true)],
    ['closeSettings', () => settingsOpen(false)], ['restart', () => { if (!remote && !playback) start(race.options, race.track); }],
    ['again', () => {
      if (playback) { playback.draw(0); begin(playback.presenter.race); return; }
      if (!remote) { start(race.options, race.track); return; }
      remote = undefined;
      home(); online.open();
    }], ['leave', home], ['home', home],
    ['resume', () => action('pause')], ['pausing', () => action('pause')],
    ['cam', () => { byId('cam').blur(); action('camera'); }],
    ['spectateNext', () => {
      byId('spectateNext').blur();
      const next = race.cars.find(car => !car.retired && car.id > view.director.focus) ?? race.cars.find(car => !car.retired);
      if (next) race.playerSlot = next.id;
      view.director.auto = false;
      view.director.reset();
      byId('autoBtn').setAttribute('aria-pressed', 'false');
    }],
    ['autoBtn', () => { byId('autoBtn').blur(); action('auto'); }],
  ] as const) byId(id).addEventListener('click', handler);
  const seek = field('replaySeek'), file = field('replayFile');
  const credits = element('credits', HTMLDialogElement);
  credits.addEventListener('keydown', event => event.stopPropagation());
  byId('openCredits').onclick = () => credits.showModal();
  videoDialog.addEventListener('keydown', event => event.stopPropagation());
  videoClose.onclick = () => {
    if (videoJob && !videoJob.signal.aborted) {
      videoJob.abort(new Error('Videoexport abgebrochen.'));
    } else if (!videoJob) videoDialog.close();
  };
  videoDialog.addEventListener('cancel', event => { event.preventDefault(); videoClose.click(); });
  byId('exportVideo').onclick = byId('exportResultVideo').onclick = async () => {
    if (!playback || videoDialog.open) return;
    const replay = playback, job = new AbortController();
    videoJob = job;
    videoPreparing = true;
    videoStatus.textContent = 'Videoexport wird vorbereitet …';
    videoProgress.hidden = videoLink.hidden = true;
    videoClose.textContent = 'ABBRECHEN';
    input.clear();
    videoDialog.showModal();
    try {
      if (replay.duration > videoSeconds) throw new Error('Das Replay ist zu lang. Der Videoexport unterstützt bis zu 15 Minuten.');
      const file = await captureReplay(replay, job.signal);
      videoPreparing = false;
      videoProgress.removeAttribute('value');
      videoStatus.textContent = 'Aufnahme wird gespeichert und mit FFmpeg in MP4 umgewandelt …';
      const name = await saveVideo(file, job.signal);
      videoLink.href = `/videos/${name}`;
      videoLink.download = name;
      videoLink.hidden = false;
      videoStatus.textContent = `Gespeichert im Videoordner: ${name}`;
    } catch (error) {
      if (!job.signal.aborted) console.warn('Replay-Videoexport:', error);
      videoStatus.textContent = error instanceof Error ? error.message : 'Das Replay konnte nicht als MP4 gespeichert werden.';
    } finally {
      videoPreparing = false;
      videoJob = undefined;
      videoProgress.hidden = true;
      videoClose.textContent = 'SCHLIESSEN';
    }
  };

  async function captureReplay(replay: Playback, signal: AbortSignal) {
    const originalTime = replay.time;
    const audio = await sound.capture();
    let resized = false;
    try {
      signal.throwIfAborted();
      await checkVideoExport(signal);
      const ready = await Promise.race([view.assetsReady, new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      })]);
      signal.throwIfAborted();
      if (!ready) throw new Error('Für die Aufnahme konnten nicht alle Streckenressourcen geladen werden.');
      if (document.hidden) throw new Error('Der Spieltab muss für die Aufnahme sichtbar sein.');
      resized = true;
      view.captureSize(true);
      replay.draw(0);
      view.effects.reset(); view.director.reset(); sound.reset();
      view.render(race, 1, 0, 'race', false, false);
      const recorder = recordCanvas(canvas, audio.stream, signal);
      recording = { started: performance.now(), stop: recorder.stop, slot: -1, frames: 0 };
      videoStatus.textContent = 'Replay wird in Echtzeit aufgenommen. Bitte den Spieltab sichtbar lassen.';
      videoProgress.max = replay.duration;
      videoProgress.value = 0;
      videoProgress.hidden = false;
      return await recorder.file;
    } finally {
      recording = undefined;
      audio.release();
      if (resized) {
        view.captureSize(false);
        replay.draw(originalTime);
        seek.value = String(replay.time);
        view.effects.reset(); view.director.reset(); sound.reset();
      }
    }
  }

  seek.oninput = () => { playback?.draw(seek.valueAsNumber); view.director.reset(); };
  byId('openReplay').onclick = () => file.click();
  file.onchange = async () => {
    const replay = file.files?.[0];
    file.value = '';
    if (!replay) return;
    const open = element('openReplay', HTMLButtonElement);
    open.disabled = true;
    try {
      const reader = await readReplay(replay);
      if (scene !== 'menu' || online.visible || remote) { notify('Zum Öffnen eines Replays ins Hauptmenü wechseln.'); return; }
      playback = new Playback(gridTrack(reader.grid.track), reader);
      seek.max = String(playback.duration);
      playback.draw(0); begin(playback.presenter.race);
    } catch (error) {
      console.warn('Replay konnte nicht geöffnet werden:', error);
      notify(error instanceof Error ? `Replay: ${error.message}` : 'Replay konnte nicht geöffnet werden.');
    } finally { open.disabled = false; }
  };
  byId('downloadReplay').onclick = async () => {
    if (!remote || !replayAvailable) return;
    const id = remote.id, button = element('downloadReplay', HTMLButtonElement);
    button.disabled = true;
    try {
      const blob = await online.connection.downloadReplay(id);
      const url = URL.createObjectURL(blob), link = document.createElement('a');
      link.href = url; link.download = `${id}${replayExtension}`;
      document.body.append(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      console.warn('Replay-Download:', error);
      notify('Replay konnte nicht heruntergeladen werden.');
    } finally { button.disabled = false; }
  };
  byId('fullscreen').addEventListener('click', () => {
    const result = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
    if (!result) { notify('Vollbild wird von diesem Browser nicht unterstützt.'); return; }
    void result.catch(error => { console.warn('Vollbild fehlgeschlagen.', error); notify('Vollbild konnte nicht umgeschaltet werden.'); });
  });
  for (const [i, name] of layers.entries()) {
    const label = document.createElement('label'), box = document.createElement('input');
    box.type = 'checkbox'; box.checked = view.debug.enabled[i];
    box.addEventListener('change', () => { view.debug.enabled[i] = box.checked; });
    label.append(box, name); byId('debugLayers').append(label);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && videoPreparing) videoJob?.abort(new Error('Aufnahme abgebrochen: Der Spieltab wurde ausgeblendet.'));
    if (document.hidden && scene === 'race' && !videoDialog.open) switchScene('pause');
    previous = 0; accumulator = 0;
  });

  function frame(now: number) {
    const gap = previous ? (now - previous) / 1000 : 1 / 60;
    const dt = Math.min(0.1, gap); previous = now;
    frameMs += (gap * 1000 - frameMs) * blend(4, dt);
    input.poll();
    const running = (scene === 'race' && !videoDialog.open) || !!recording;
    if (playback) {
      if (recording) {
        playback.draw(Math.max(0, now - recording.started) / 1000);
        videoProgress.value = playback.time;
      } else if (running) {
        playback.draw(playback.time + dt);
        seek.value = String(playback.time);
        if (race.finished) finish();
      }
    } else if (remote) {
      const { connection } = online;
      remote.present(now, dt, connection.connected, car => {
        if (!running || byId('raceChat').contains(document.activeElement) || race.spectating) return idle;
        const sampled = input.sample(STEP);
        return saved.settings.childMode ? childAssist(sampled, car, race.track, race.gripAt(car.projection.s)) : sampled;
      },
        message => connection.steer(message), connection.snapshotHz);
      if (race.finished && scene !== 'results') {
        if (!settings.hidden) settingsOpen(false);
        finish();
      }
    } else if (running) {
      race.profile = debug;
      accumulator += dt;
      while (accumulator >= STEP) {
        const sampled = input.sample(STEP);
        const helping = saved.settings.childMode && !race.autoplay && race.options.mode !== 'watch';
        if (helping && race.countdown === 0 && !race.finished) race.assisted = true;
        race.step(helping ? childAssist(sampled, race.player, race.track, race.gripAt(race.player.projection.s)) : sampled); accumulator -= STEP;
      }
      updateRecords();
      if (race.finished) finish();
    }
    // Keep the lobby backdrop still so loading a grid does not compete with rendering it.
    if (scene !== 'menu' || !online.visible) {
      const presentation = scene !== 'menu' ? 'race' : cinema.hidden ? 'menu' : 'grid';
      view.render(race, running && !remote && !playback ? accumulator / STEP : 1, gap, presentation,
        debug && presentation !== 'grid' && !recording, running);
    }
    if (scene !== 'menu') {
      hud.startSignal(scene === 'race' ? startCue(race) : undefined);
      hud.updateLap(race, view.director.focus);
    }
    hudTimer += dt;
    if (hudTimer >= 0.09) {
      if (scene !== 'menu') hud.update(race, view, frameMs, debug, !running, !!playback, remote?.gaps);
      else if (debug && cinema.hidden) hud.debug(race, view, frameMs);
      sound.update(race.cars[view.director.focus], race.cars, running, race.countdown);
      hudTimer = 0;
    }
    if (recording && playback) {
      const slot = Math.floor(playback.time * videoFps);
      if (slot !== recording.slot) { recording.slot = slot; recording.frames++; }
      if (playback.time >= playback.duration) {
        if (recording.frames < playback.duration * 12)
          videoJob?.abort(new Error('Zu wenige Bilder für ein flüssiges Video. Aktiviere die Hardwarebeschleunigung im Browser oder wähle eine niedrigere Grafikqualität.'));
        else recording.stop();
        recording = undefined;
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

try { boot(); }
catch (error) {
  console.error(error);
  byId('start').setAttribute('disabled', '');
  const notice = byId('notice');
  notice.hidden = false;
  notice.textContent = error instanceof Error ? `Spiel konnte nicht gestartet werden: ${error.message}` : 'Spiel konnte nicht gestartet werden.';
}
