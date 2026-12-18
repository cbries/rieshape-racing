import { chatChannels, validChannel } from '../net/protocol.ts';
import type { Channel, ChatLine, ClientMessage, RoomState } from '../net/protocol.ts';
import { byId, element } from './hud.ts';

const names: Record<Channel, string> = { server: 'Server', lobby: 'Lobby', room: 'Rennraum', team: 'Team', spectators: 'Zuschauer' };
const select = (id: string) => element(id, HTMLSelectElement);

export class Chat {
  private readonly panel = element('chatPanel', HTMLDetailsElement);
  private readonly log = byId('onlineChat');
  private readonly lines = new Map<Channel, ChatLine[]>();
  private readonly unread = new Map<Channel, number>();
  private readonly send: (msg: ClientMessage) => boolean;
  private channel: Channel = 'lobby';
  private racing = false;
  private room: string | undefined;
  private wasWatching = false;
  private request = 0;

  constructor(send: (msg: ClientMessage) => boolean, name: () => string, clearInput: () => void) {
    this.send = send;
    const channel = select('chatChannel');
    channel.onchange = () => {
      if (!validChannel(channel.value)) return;
      this.channel = channel.value;
      this.markRead(); this.render(); this.refresh();
    };
    this.panel.ontoggle = () => {
      if (this.panel.open) this.reveal();
    };
    this.panel.addEventListener('focusin', clearInput);
    const post = (text: string) => {
      const nick = name();
      return !!nick && this.send({ type: 'chat', channel: this.channel, text, name: nick });
    };
    const input = element('chatMessage', HTMLInputElement);
    element('chatForm', HTMLFormElement).onsubmit = event => {
      event.preventDefault();
      const text = input.value.trim();
      if (text && post(text)) input.value = '';
    };
    byId('sendQuickChat').onclick = () => post(select('quickChat').value);
    this.setRoom(null, true);
  }

  setRoom(room: RoomState | null, initial = false) {
    if (initial || this.room !== room?.id || this.wasWatching !== !!room?.watching) {
      for (const scope of ['lobby', 'room', 'team', 'spectators'] as const) {
        this.lines.delete(scope); this.unread.delete(scope);
      }
      this.channel = room ? room.watching ? 'spectators' : 'room' : 'lobby';
      this.room = room?.id;
      this.wasWatching = !!room?.watching;
      select('chatChannel').replaceChildren(...chatChannels
        .filter(scope => scope === 'server' || (room ? scope === 'room' || room.watching && scope === 'spectators' ||
          room.team !== undefined && scope === 'team' : scope === 'lobby'))
        .map(scope => new Option(names[scope], scope, false, scope === this.channel)));
      this.render();
      if (!initial) this.refresh();
    }
  }

  inRace(racing: boolean) {
    byId('raceChat').hidden = !racing;
    if (this.racing === racing) return;
    this.racing = racing;
    this.panel.open = !racing;
    byId(racing ? 'raceChat' : 'lobbyChat').append(this.panel);
  }

  refresh() {
    window.clearTimeout(this.request);
    this.request = window.setTimeout(() => this.send({ type: 'history', channel: this.channel }), 275);
  }

  reveal() {
    this.panel.open = true;
    this.markRead();
    this.log.scrollTop = this.log.scrollHeight;
  }

  add(line: ChatLine) {
    const log = this.lines.get(line.channel) ?? [];
    log.push(line);
    if (log.length > 40) log.shift();
    this.lines.set(line.channel, log);
    if (this.channel === line.channel && this.panel.open && this.panel.getClientRects().length) this.render();
    else {
      this.unread.set(line.channel, Math.min(99, (this.unread.get(line.channel) ?? 0) + 1));
      this.updateTitle();
      if (this.channel === line.channel) this.render();
    }
  }

  history(channel: Channel, lines: ChatLine[]) {
    this.lines.set(channel, lines);
    if (channel === this.channel) this.render();
  }

  clear() {
    this.lines.clear(); this.unread.clear(); this.render();
  }

  private markRead() {
    this.unread.delete(this.channel); this.updateTitle();
  }

  private updateTitle() {
    const count = this.unread.get(this.channel);
    byId('chatTitle').textContent = `Chat · ${names[this.channel]}${count ? ` (${count})` : ''}`;
    for (const option of select('chatChannel').options) if (validChannel(option.value)) {
      const unread = this.unread.get(option.value);
      option.textContent = `${names[option.value]}${unread ? ` (${unread})` : ''}`;
    }
  }

  private render() {
    this.log.replaceChildren(...(this.lines.get(this.channel) ?? []).map(line => {
      const item = document.createElement('li');
      item.textContent = `${new Date(line.time).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} · ${line.name}: ${line.text}`;
      return item;
    }));
    this.log.scrollTop = this.log.scrollHeight;
    this.updateTitle();
  }
}
