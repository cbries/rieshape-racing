import { parseServer, protocolVersion, simulationVersion, socketPath, validToken } from './protocol.ts';
import type { ClientMessage, ServerMessage } from './protocol.ts';
import { replayLimit } from './replay.ts';

const key = 'apex-online-v1';
export class Connection {
  connected = false;
  snapshotHz = 20;
  remembered = false;
  private token: string | undefined;
  private socket: WebSocket | undefined;
  private attempts = 0;
  private retry = 0;
  private pulse = 0;
  private seq = 0;
  private lastPong = 0;
  private rtt = 0;
  private jitter = 0;
  private requested = false;
  readonly notify: (message: string) => void;
  readonly event: (value: ServerMessage) => void;
  readonly status: (label: string) => void;
  readonly lost: () => void;

  constructor(event: (value: ServerMessage) => void, status: (label: string) => void, lost: () => void, notify: (text: string) => void) {
    this.event = event; this.status = status; this.lost = lost; this.notify = notify;
    try {
      const current = sessionStorage.getItem(key);
      if (current && validToken.test(current)) this.token = current;
      const saved = localStorage.getItem(key);
      if (saved && validToken.test(saved)) {
        this.token ??= saved;
        this.remembered = this.token === saved;
      }
    } catch (error) {
      console.warn('Sitzungsspeicher nicht verfügbar:', error);
    }
  }

  connect() {
    if (this.socket) return;
    this.requested = true;
    clearTimeout(this.retry);
    this.status(this.attempts ? 'Verbindung wird wiederhergestellt …' : 'Verbindung wird aufgebaut …');
    const url = new URL(socketPath, location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = this.socket = new WebSocket(url);
    const deadline = window.setTimeout(() => socket.close(), 5500);
    socket.onopen = () => this.send({
      type: 'hello', protocol: protocolVersion, simulation: simulationVersion, token: this.token,
    });
    socket.onmessage = ({ data }) => {
      if (this.socket !== socket) return;
      let parsed: unknown;
      try { parsed = typeof data === 'string' && data.length <= 64 * 1024 ? JSON.parse(data) : null; }
      catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        console.warn('Server-JSON:', error);
      }
      const msg = parseServer(parsed);
      if (!msg) {
        this.notify('Ungültige Servernachricht. Verbindung getrennt.');
        socket.close(4002, 'Ungültiges Protokoll');
        return;
      }
      if (msg.type === 'welcome') {
        clearTimeout(deadline);
        this.token = msg.token; this.seq = msg.seq; this.snapshotHz = msg.snapshotHz;
        try { sessionStorage.setItem(key, msg.token); }
        catch (error) { console.warn('Sitzung kann nicht gespeichert werden:', error); }
        if (this.remembered) this.remember(true);
        this.connected = true; this.attempts = 0; this.lastPong = performance.now(); this.rtt = this.jitter = 0;
        this.status('Verbunden');
        this.send({ type: 'ping', time: this.lastPong });
        this.pulse = window.setInterval(() => {
          const now = performance.now();
          if (now - this.lastPong > 10_000) socket.close(4000, 'Heartbeat');
          else this.send({ type: 'ping', time: now });
        }, 2000);
      } else if (msg.type === 'pong') {
        this.lastPong = performance.now();
        const rtt = Math.max(0, this.lastPong - msg.time);
        this.jitter += (Math.abs(rtt - (this.rtt || rtt)) - this.jitter) / 8;
        this.rtt += this.rtt ? (rtt - this.rtt) / 4 : rtt;
        this.status(`Verbunden · ${Math.round(this.rtt)} ms · Jitter ${Math.round(this.jitter)} ms`);
      }
      this.event(msg);
    };
    socket.onclose = ({ code }) => {
      clearTimeout(deadline);
      if (this.socket !== socket) return;
      clearInterval(this.pulse); this.socket = undefined; this.connected = false; this.lost();
      if (!this.requested) return;
      if (code === 1008 || code === 4002 || this.attempts >= 8) { this.status('Getrennt · Neu verbinden'); return; }
      this.status('Getrennt · Wiederverbindung läuft …');
      const delay = Math.min(8000, 350 * 2 ** this.attempts++) * (0.8 + Math.random() * 0.4);
      this.retry = window.setTimeout(() => this.connect(), delay);
    };
  }

  retryNow() { this.attempts = 0; this.connect(); }
  remember(enabled: boolean) {
    try {
      if (enabled && this.token) localStorage.setItem(key, this.token);
      else if (!enabled) localStorage.removeItem(key);
      this.remembered = enabled;
    } catch (error) {
      console.warn('Gastprofil-Speicherung:', error);
      this.notify('Gastprofil-Einstellung konnte nicht gespeichert werden.');
    }
    return this.remembered;
  }

  stop() {
    this.requested = false;
    clearInterval(this.pulse); clearTimeout(this.retry);
    this.socket?.close(); this.socket = undefined; this.connected = false;
    this.status('Nicht verbunden'); this.lost();
  }

  send(msg: ClientMessage) {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN || !this.connected && msg.type !== 'hello') return false;
    if (socket.bufferedAmount >= 16 * 1024) return false;
    socket.send(JSON.stringify(msg));
    return true;
  }

  steer(msg: Omit<Extract<ClientMessage, { type: 'input' }>, 'seq'>) {
    const seq = this.seq + 1;
    if (!this.send({ ...msg, seq })) return 0;
    this.seq = seq;
    return seq;
  }

  async downloadReplay(id: string) {
    if (!this.token) throw new Error('Gastprofil fehlt.');
    const response = await fetch(`/replays/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${this.token}` }, redirect: 'error', signal: AbortSignal.timeout(45_000),
    });
    const bytes = Number(response.headers.get('content-length'));
    if (!response.ok || !(bytes > 0 && bytes <= replayLimit)) throw new Error('Replay ist nicht verfügbar.');
    return response.blob();
  }
}
