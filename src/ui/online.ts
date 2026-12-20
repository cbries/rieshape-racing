import { Connection } from '../net/connection.ts';
import { environmentNames, environments, isEnvironment, isFormat, isTeamMode, stageNames, teamNames } from '../game/rules.ts';
import { maxCars, roomCode, validBoard } from '../net/protocol.ts';
import type { Board, ClientMessage, Grid, RoomInfo, RoomState, ServerMessage, Snapshot } from '../net/protocol.ts';
import { isTrack, layouts, trackIds } from '../track/track.ts';
import { byId, element, formatTime } from './hud.ts';
import { Chat } from './chat.ts';
import { ServerAddresses } from './servers.ts';
import { updateAvatar } from './avatar.ts';
import type { DriverProfile } from './storage.ts';

const field = (id: string) => element(id, HTMLInputElement);
const button = (id: string) => element(id, HTMLButtonElement);
const form = (id: string) => element(id, HTMLFormElement);
const select = (id: string) => element(id, HTMLSelectElement);
const phase = { lobby: 'Lobby', race: 'Rennen', results: 'Ergebnis' };
const boardLabel: Record<Board, string> = { casual: 'Freie Rennen', elo: 'Elo · Gesamt', season: 'Elo · Saison' };
function row(values: (string | number | Node)[]) {
  const tr = document.createElement('tr');
  for (const value of values) {
    const cell = document.createElement('td'); cell.append(value instanceof Node ? value : String(value)); tr.append(cell);
  }
  return tr;
}

export class Online {
  readonly connection: Connection;
  readonly chat: Chat;
  private readonly addresses: ServerAddresses;
  room: RoomState | null = null;
  private rooms: RoomInfo[] = [];
  private leaving = false;
  private querying = false;
  private loadingRoom: string | undefined;
  private step: 'choice' | 'join' | 'create' | 'rules' = 'choice';
  private readonly panel = byId('online');
  private readonly notify: (message: string) => void;
  private readonly driver: DriverProfile;
  private readonly autoKey = 'apex-online-room';

  constructor(start: (grid: Grid) => void, state: (snapshot: Snapshot) => void, disconnected: () => void,
    reset: () => void, replay: (id: string, ok: boolean) => void, notify: (message: string) => void, assets: Promise<boolean>,
    clearInput: () => void, driver: DriverProfile) {
    this.notify = notify;
    this.driver = driver;
    for (const field of ['roomTrack', 'rankTrack', 'profileTrack'])
      for (const id of trackIds) select(field).add(new Option(layouts[id].name, id));
    field('onlineName').value = driver.name || 'Gast';
    this.connection = new Connection(msg => {
      if (msg.type === 'grid') { if (!this.leaving) { this.hide(); start(msg); } }
      else if (msg.type === 'state') { if (!this.leaving) state(msg); }
      else if (msg.type === 'replay') replay(msg.id, msg.ok);
      else {
        this.message(msg);
        if (msg.type === 'room' && msg.room === null) reset();
      }
    }, text => {
      byId('network').textContent = text; byId('onlineIndicator').textContent = text;
      if (!this.connection.connected) byId('onlineCount').textContent = '';
      button('onlineRetry').hidden = !text.startsWith('Getrennt');
    }, disconnected, notify);
    this.chat = new Chat(message => this.send(message), () => this.name(), clearInput);
    this.addresses = new ServerAddresses(notify);
    this.setupTabs();
    const invite = new URL(location.href).searchParams.get('room');
    const remember = field('rememberGuest');
    remember.checked = this.connection.remembered;
    remember.onchange = () => { remember.checked = this.connection.remember(remember.checked); };
    let resume: string | null = null;
    try { resume = sessionStorage.getItem(this.autoKey); }
    catch (error) { console.warn('Sitzung konnte nicht geladen werden:', error); }
    if (invite && roomCode.test(invite)) {
      field('joinCode').value = invite;
      element('onlineInvite', HTMLDetailsElement).open = true;
      this.showStep('join', false);
    }
    if (import.meta.env.MODE !== 'pages' && (invite && roomCode.test(invite) || resume)) this.open();
    const openBrowser = (ranks: boolean) => {
      const selected = select('track').value;
      const initial = selected === 'nordschleife' || selected === 'monaco' ? selected : 'ridge';
      select('roomTrack').value = select('rankTrack').value = select('profileTrack').value = initial;
      if (ranks) {
        this.step = 'choice';
        button('onlineTabRanks').click();
      }
      this.open();
      if (ranks && this.visible) select('rankTrack').focus();
    };
    button('openOnline').onclick = () => openBrowser(false);
    button('ringRanks').onclick = () => openBrowser(true);
    button('onlineClose').onclick = () => {
      if (this.room) { this.notify('Verlasse zuerst den aktuellen Raum.'); return; }
      this.connection.stop(); this.hide(); this.showStep('choice', false); button('openOnline').focus();
    };
    button('onlineRetry').onclick = () => this.connection.retryNow();
    button('chooseJoin').onclick = () => {
      this.showStep('join');
      if (this.connection.connected) this.send({ type: 'list' });
    };
    button('chooseCreate').onclick = () => this.showStep('create');
    button('onlineBack').onclick = () => this.showStep(this.step === 'rules' ? 'create' : 'choice');
    button('createRules').onclick = () => this.showStep('rules');
    button('quickMatch').onclick = () => { if (this.name()) this.send({ type: 'quick', name: this.name(), avatar: this.driver.avatar }); };
    button('refreshRooms').onclick = () => this.send({ type: 'list' });
    button('leaveRoom').onclick = () => this.leave();
    button('readyRoom').onclick = async () => {
      const current = this.room;
      if (!current) return;
      if (current.ready) { this.send({ type: 'ready', value: false }); return; }
      this.loadingRoom = current.id;
      this.showReady(current);
      const loaded = await assets;
      if (!loaded) this.notify('Streckenassets konnten nicht geladen werden. Lade die Seite neu.');
      if (this.loadingRoom === current.id) {
        this.loadingRoom = undefined;
        if (this.room?.id === current.id) {
          if (loaded && this.room.phase !== 'race') this.send({ type: 'ready', value: true });
          this.showReady(this.room);
        }
      }
    };
    button('startRoom').onclick = () => this.send({ type: 'start' });
    const loadRanks = () => {
      const board = element('rankBoard', HTMLSelectElement).value;
      const track = select('rankTrack').value;
      if (validBoard(board) && isTrack(track)) {
        byId('rankRows').replaceChildren();
        byId('rankLabel').textContent = 'Rangliste wird geladen …';
        if (!this.querying) this.querying = this.send({ type: 'ranks', board, track });
      }
    };
    button('loadRanks').onclick = select('rankBoard').onchange = select('rankTrack').onchange = loadRanks;
    select('profileTrack').onchange = () => button('loadProfile').click();
    button('loadProfile').onclick = () => {
      const track = select('profileTrack').value;
      if (isTrack(track)) {
        byId('profileStats').hidden = byId('profileHistory').hidden = true;
        byId('profileText').hidden = false;
        byId('profileText').textContent = 'Profil wird geladen …';
        if (!this.querying) this.querying = this.send({ type: 'profile', track });
      }
    };
    field('roomSearch').oninput = () => this.list();
    element('roomFilter', HTMLSelectElement).onchange = () => this.list();
    form('joinForm').onsubmit = event => {
      event.preventDefault();
      this.join(field('joinCode').value.trim().toUpperCase());
    };
    button('watchCode').onclick = () => this.join(field('joinCode').value.trim().toUpperCase(), true);
    for (const environment of environments) select('roomEnvironment').add(new Option(environmentNames[environment], environment));
    const rankedRoom = field('roomRanked'), privateRoom = field('roomPrivate');
    const syncRoomForm = () => {
      const ranked = rankedRoom.checked, format = select('roomFormat');
      if (ranked) {
        field('roomBots').value = '0'; privateRoom.checked = field('roomFill').checked = false;
        field('roomPassword').value = '';
        if (format.value === 'training' || format.value === 'showcase') format.value = 'sprint';
      }
      const contactlessTeams = ranked || format.value === 'showcase' || format.value === 'training';
      if (contactlessTeams) select('roomTeams').value = 'none';
      select('roomTeams').disabled = contactlessTeams;
      for (const option of format.options) option.disabled = ranked && (option.value === 'training' || option.value === 'showcase');
      for (const id of ['roomBots', 'roomPassword', 'roomFill']) field(id).disabled = ranked;
      field('roomBots').max = String(field('roomCapacity').valueAsNumber - 1);
      field('roomBots').min = format.value === 'showcase' ? '2' : '0';
    };
    rankedRoom.onchange = select('roomFormat').onchange = field('roomCapacity').oninput = syncRoomForm;
    privateRoom.onchange = () => {
      if (privateRoom.checked) rankedRoom.checked = false;
      syncRoomForm();
    };
    form('createRoom').addEventListener('change', () => this.updateCreateSummary());
    syncRoomForm();
    form('createRoom').onsubmit = event => {
      event.preventDefault();
      const invalid = form('createRoom').querySelector<HTMLInputElement>('input:invalid');
      if (invalid) {
        this.showStep(byId('createAdvanced').contains(invalid) ? 'rules' : 'create', false);
        invalid.reportValidity();
        return;
      }
      const name = this.name(), title = field('roomTitle').value.trim();
      const difficulty = select('roomDifficulty').value, track = select('roomTrack').value;
      const format = select('roomFormat').value, environment = select('roomEnvironment').value, teams = select('roomTeams').value;
      if (!name) return;
      if (!title || difficulty !== 'Rookie' && difficulty !== 'Professional' && difficulty !== 'Expert') {
        this.notify('Raumname und Schwierigkeitsgrad prüfen.'); return;
      }
      if (!isTrack(track) || !isFormat(format) || !isEnvironment(environment) || !isTeamMode(teams)) {
        this.notify('Ungültige Raumregeln.'); return;
      }
      this.send({ type: 'create', name, avatar: this.driver.avatar, title, laps: field('roomLaps').valueAsNumber, bots: field('roomBots').valueAsNumber,
        private: privateRoom.checked, difficulty, ranked: rankedRoom.checked, recording: field('roomReplay').checked,
        password: field('roomPassword').value || undefined, format, track, environment, teams,
        capacity: field('roomCapacity').valueAsNumber, fill: field('roomFill').checked, contact: field('roomContact').checked });
    };
    button('copyInvite').onclick = () => {
      const input = field('inviteUrl');
      input.focus(); input.select();
      if (!navigator.clipboard) { this.notify('Link markiert. Du kannst ihn jetzt kopieren.'); return; }
      void navigator.clipboard.writeText(input.value).then(() => this.notify('Einladungslink kopiert.'), error => {
        console.warn('Zwischenablage:', error); this.notify('Kopieren nicht möglich. Der Link ist markiert.');
      });
    };
  }

  get visible() { return !this.panel.hidden; }
  open() {
    if (import.meta.env.MODE === 'pages') {
      const value = import.meta.env.VITE_DEMO_URL?.trim();
      const url = value && URL.canParse(value) ? new URL(value) : undefined;
      if (url?.protocol === 'https:' && !url.username && !url.password) location.assign(url.href);
      else this.notify(value ? 'Der Beispieldienst braucht eine gültige HTTPS-Adresse.' : 'Ein öffentlicher Mehrspielerserver ist noch nicht verfügbar.');
      return;
    }
    this.panel.hidden = false; byId('menu').inert = true;
    if (this.connection.connected) this.send({ type: 'list' }); else this.connection.connect();
    this.showStep(this.step);
    if (this.step === 'join' && field('joinCode').value && !this.room &&
        element('onlineInvite', HTMLDetailsElement).open) field('joinCode').focus();
  }
  hide() { this.panel.hidden = true; byId('menu').inert = false; }

  leave() {
    this.leaving = true;
    if (this.connection.connected) this.send({ type: 'leave' });
    else this.connection.retryNow();
  }

  private send(msg: ClientMessage) {
    const sent = this.connection.send(msg);
    if (!sent) this.notify('Nicht verbunden oder Sendepuffer voll.');
    return sent;
  }
  private name() {
    const value = field('onlineName').value.trim();
    if (!value) this.notify('Gib zuerst einen Fahrernamen ein.');
    return value;
  }
  private setupTabs() {
    const tabs = [...byId('onlineTabs').querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const panels = tabs.map(tab => {
      const id = tab.getAttribute('aria-controls');
      if (!id) throw new Error('Registerkarte ohne zugeordneten Inhalt.');
      return byId(id);
    });
    const selectTab = (index: number) => {
      tabs.forEach((tab, i) => {
        tab.setAttribute('aria-selected', String(i === index));
        tab.tabIndex = i === index ? 0 : -1;
        panels[i].hidden = i !== index;
      });
      this.loadActiveTab();
    };
    tabs.forEach((tab, index) => {
      tab.onclick = () => selectTab(index);
      tab.onkeydown = event => {
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
          event.key === 'ArrowRight' ? (index + 1) % tabs.length :
          event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : undefined;
        if (next === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        selectTab(next);
        tabs[next].focus();
      };
    });
  }
  private loadActiveTab() {
    if (!this.visible || byId('onlineExtras').hidden) return;
    if (!byId('onlineChatTab').hidden) this.chat.reveal();
    if (this.connection.connected) {
      if (!byId('onlineRanks').hidden) button('loadRanks').click();
      if (!byId('onlineProfile').hidden) button('loadProfile').click();
    }
  }
  private updateCreateSummary() {
    const laps = field('roomLaps').value, bots = field('roomBots').value;
    const format = select('roomFormat'), weather = select('roomEnvironment');
    byId('createSummary').textContent = `${select('roomTrack').selectedOptions[0].text} · ${format.selectedOptions[0].text} · ${laps} ${laps === '1' ? 'Runde' : 'Runden'} · ` +
      `${bots} KI · bis zu ${field('roomCapacity').value} Fahrzeuge · ${weather.selectedOptions[0]?.text ?? 'Klarer Tag'}` +
      (field('roomRanked').checked ? ' · Öffentliches Rangrennen' : field('roomPrivate').checked ? ' · Nur per Einladung' : '') +
      (field('roomReplay').checked ? ' · Replay mit Fahrernamen' : '');
  }
  private showStep(step: typeof this.step, focus = true) {
    this.step = step;
    const creating = step === 'create' || step === 'rules';
    byId('onlineHeading').textContent = this.room ? 'Rennraum' : {
      choice: 'Mehrspieler', join: 'Rennraum beitreten', create: 'Rennraum erstellen', rules: 'Rennregeln anpassen',
    }[step];
    byId('onlineChoice').hidden = step !== 'choice';
    byId('onlineIdentity').hidden = step === 'choice';
    byId('onlineJoin').hidden = step !== 'join';
    byId('createRoom').hidden = !creating;
    byId('createBasics').hidden = step !== 'create';
    byId('createAdvanced').hidden = step !== 'rules';
    byId('onlineExtras').hidden = !!this.room || step !== 'choice';
    const lobbyChat = byId('lobbyChat'), chatParent = byId(this.room ? 'onlineRoomChat' : 'onlineChatTab');
    if (lobbyChat.parentElement !== chatParent) chatParent.append(lobbyChat);
    lobbyChat.hidden = !this.room && step !== 'choice';
    button('onlineBack').hidden = !!this.room || step === 'choice';
    button('onlineClose').hidden = !!this.room;
    if (step === 'create') this.updateCreateSummary();
    if (step === 'choice') this.loadActiveTab();
    if (focus) {
      byId('onlineHeading').focus({ preventScroll: true });
      this.panel.querySelector('.online-dialog')?.scrollTo(0, 0);
    }
  }
  private join(code: string, watch = false) {
    if (!roomCode.test(code)) { this.notify('Einladungscode muss aus zehn Hex-Zeichen bestehen.'); return; }
    const name = this.name();
    const input = field('joinPassword');
    if (!input.reportValidity()) return;
    if (name) this.send({ type: 'join', room: code, name, avatar: this.driver.avatar, watch, password: input.value || undefined });
  }
  private showRoom(room: RoomState | null) {
    const left = this.room !== null && room === null;
    const joined = room !== null && this.room?.id !== room.id;
    if (room?.id !== this.room?.id) this.loadingRoom = undefined;
    this.room = room;
    this.chat.setRoom(room);
    if (joined || left) element('chatPanel', HTMLDetailsElement).open = joined;
    try {
      if (room) sessionStorage.setItem(this.autoKey, room.id);
      else sessionStorage.removeItem(this.autoKey);
    } catch (error) { console.warn('Raum konnte nicht gespeichert werden:', error); }
    byId('onlineBrowser').hidden = !!room;
    byId('onlineRoom').hidden = !room;
    this.showStep(left ? 'join' : this.step, (left || joined) && this.visible);
    if (!room) return;
    field('joinPassword').value = field('roomPassword').value = '';
    byId('onlineTitle').textContent = `${room.title} · ${layouts[room.track].name} · ${room.phase === 'race' && room.stage ? stageNames[room.stage] : phase[room.phase]} · ` +
      `${room.ranked ? 'Rangrennen' : 'Frei'} · ${room.laps} R. · ${room.bots} KI${room.fill ? ' + Auffüllen' : ''} · ` +
      `${environmentNames[room.environment]} · ${room.spectators} Zuschauer${room.recording ? ' · Replay-Aufzeichnung' : ''}`;
    const invite = new URL('/', location.href);
    invite.searchParams.set('room', room.id);
    field('inviteUrl').value = invite.href;
    byId('onlineMembers').replaceChildren(...room.members.map((member, index) => {
      const item = document.createElement('li');
      const icon = document.createElement('span'), entry = document.createElement('span');
      updateAvatar(icon, member.name, this.driver.externalAvatars ? member.avatar : undefined);
      entry.textContent = `#${index + 1} ${member.name}${member.team === undefined ? '' : ` · Team ${teamNames[member.team]}`} · ` +
        `${!member.connected ? 'Verbindung verloren' : member.ready ? 'Bereit' : 'Verbunden'}`;
      item.append(icon, entry);
      return item;
    }));
    this.showReady(room);
    button('startRoom').hidden = !room.host;
    button('startRoom').disabled = room.phase === 'race' || room.members.some(member => !member.ready || !member.connected);
  }
  private showReady(room: RoomState) {
    const ready = button('readyRoom'), loading = this.loadingRoom === room.id;
    ready.disabled = loading || room.phase === 'race';
    ready.hidden = room.watching && !(room.host && room.format === 'showcase');
    ready.setAttribute('aria-pressed', String(room.ready));
    ready.textContent = loading ? 'STRECKE WIRD GELADEN …' : room.ready ? 'BEREITSCHAFT ZURÜCKZIEHEN' : 'BEREIT';
  }
  private list() {
    const list = byId('rooms'), query = field('roomSearch').value.trim().toLocaleLowerCase();
    const filter = element('roomFilter', HTMLSelectElement).value;
    const rooms = this.rooms.filter(room => room.title.toLocaleLowerCase().includes(query) && (!filter || room.ranked === (filter === 'ranked')));
    list.replaceChildren(...rooms.map(room => {
      const item = document.createElement('li'), join = document.createElement('button');
      const description = document.createElement('span'), title = document.createElement('strong'), meta = document.createElement('small');
      title.textContent = room.title;
      meta.textContent = `${layouts[room.track].name} · ${room.ranked ? 'Rangrennen' : 'Frei'} · ${room.difficulty} · ${room.players + room.bots}/${room.capacity} · ` +
        `${environmentNames[room.environment]} · ${room.phase === 'race' && room.stage ? stageNames[room.stage] : phase[room.phase]}` +
        `${room.locked ? ' · Passwort' : ''}`;
      join.type = 'button'; join.className = 'quiet'; join.textContent = 'BEITRETEN';
      join.disabled = room.phase !== 'lobby' || room.players + room.bots >= room.capacity || room.format === 'showcase' && room.players > 0;
      const enter = (watching: boolean) => {
        field('joinCode').value = room.id;
        if (room.locked && !field('joinPassword').value) {
          element('onlineInvite', HTMLDetailsElement).open = true;
          field('joinPassword').focus();
          this.notify('Dieser Raum benötigt ein Passwort.');
        } else this.join(room.id, watching);
      };
      join.onclick = () => enter(false);
      if (room.phase !== 'lobby') {
        join.textContent = 'ZUSCHAUEN';
        join.disabled = room.spectators >= maxCars;
        join.onclick = () => enter(true);
      }
      description.append(title, meta);
      item.append(description, join);
      return item;
    }));
    if (!rooms.length) {
      const empty = document.createElement('li'); empty.textContent = 'Keine passenden öffentlichen Räume.';
      list.append(empty);
    }
  }
  private message(msg: Exclude<ServerMessage, Grid | Snapshot | { type: 'replay' }>) {
    if (msg.type === 'welcome' || msg.type === 'ranks' || msg.type === 'profile' || msg.type === 'error') this.querying = false;
    switch (msg.type) {
      case 'welcome':
        this.addresses.visit(location.origin);
        this.send(this.leaving ? { type: 'leave' } : { type: 'list' });
        this.chat.refresh();
        break;
      case 'error': this.notify(msg.message); break;
      case 'room':
        if (this.leaving && msg.room) return;
        this.showRoom(msg.room);
        if (!msg.room) { this.leaving = false; this.send({ type: 'list' }); }
        break;
      case 'rooms':
        this.rooms = msg.rooms;
        byId('onlineServerName').textContent = msg.server;
        this.showOnlineCount(msg.online);
        this.list();
        break;
      case 'pong':
        if (msg.online !== undefined) this.showOnlineCount(msg.online);
        break;
      case 'saved':
        byId('onlineSaved').textContent = msg.ok ? 'Rennergebnis auf dem Server gespeichert.' : 'Rennergebnis nicht gespeichert.';
        break;
      case 'chat': this.chat.add(msg); break;
      case 'history': this.chat.history(msg.channel, msg.lines); break;
      case 'chatCleared': this.chat.clear(); break;
      case 'notice': this.notify(`Rennleitung: ${msg.text}`); break;
      case 'ranks':
        if (byId('onlineRanks').hidden || (msg.track ?? 'ridge') !== select('rankTrack').value || msg.board !== select('rankBoard').value) {
          this.loadActiveTab();
          break;
        }
        byId('rankLabel').textContent = `${layouts[msg.track ?? 'ridge'].name} · ${boardLabel[msg.board]}${msg.board === 'season' ? ` ${msg.season}` : ''}` +
          (msg.ranks.length ? '' : ' · Noch keine Ergebnisse.');
        byId('rankRows').replaceChildren(...msg.ranks.map(rank =>
          row([this.rankDriver(rank.name, rank.avatar), rank.races, rank.wins, formatTime(rank.best ?? Infinity), rank.rating === null ? '—' : Math.round(rank.rating)])));
        break;
      case 'profile': {
        if (byId('onlineProfile').hidden || (msg.track ?? 'ridge') !== select('profileTrack').value) {
          this.loadActiveTab();
          break;
        }
        const p = msg.profile;
        const status = byId('profileText'), stats = byId('profileStats');
        status.hidden = p.races > 0;
        status.textContent = p.races ? '' : 'Noch keine Online-Rennen. Nach deinem ersten abgeschlossenen Online-Rennen findest du hier deine Ergebnisse.';
        stats.hidden = !p.races;
        const metrics: [string, string | number][] = p.races ? [
          ['Rennen', p.races], ['Im Ziel', p.finishes], ['Ohne Zieleinlauf', p.races - p.finishes],
          ['Siege', p.wins], ['Podien', p.podiums], ['Ø Platz', p.average?.toLocaleString('de-DE', { maximumFractionDigits: 1 }) ?? '—'],
          ['Beste Runde', formatTime(p.best ?? Infinity)], ['Distanz', `${(p.metres / 1000).toLocaleString('de-DE', { maximumFractionDigits: 2 })} km`],
          ['Fahrzeit', formatTime(p.seconds)], ['Elo', p.rating === null ? '—' : Math.round(p.rating)],
        ] : [];
        stats.replaceChildren(...metrics.map(([label, value]) => {
          const metric = document.createElement('div'), term = document.createElement('dt'), data = document.createElement('dd');
          term.textContent = label;
          data.textContent = String(value);
          metric.append(term, data);
          return metric;
        }));
        byId('profileHistory').hidden = !p.history.length;
        byId('profileRows').replaceChildren(...p.history.map(race => row([
          new Date(race.ended * 1000).toLocaleDateString('de-DE'), race.ranked ? 'Rang' : 'Frei', race.place,
          race.time === null ? 'Nicht im Ziel' : formatTime(race.time), formatTime(race.best ?? Infinity),
        ])));
        break;
      }
    }
  }
  private showOnlineCount(online: number) {
    const separator = byId('onlineServerName').textContent ? ' · ' : '';
    byId('onlineCount').textContent = `${separator}${online} online`;
  }
  private rankDriver(name: string, avatar?: string) {
    const label = document.createElement('span'), icon = document.createElement('span');
    label.className = 'driver-label';
    updateAvatar(icon, name, this.driver.externalAvatars ? avatar : undefined);
    label.append(icon, name);
    return label;
  }
}
