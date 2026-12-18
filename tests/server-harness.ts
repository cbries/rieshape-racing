import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { parseServer, protocolVersion, simulationVersion, socketPath } from '../src/net/protocol.ts';
import type { ClientMessage, ServerMessage } from '../src/net/protocol.ts';

export async function server(data: string, env: NodeJS.ProcessEnv = {}) {
  const child = spawn(process.execPath, ['server/index.ts'], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0', RACE_DATA: data, PUBLIC_ORIGIN: '', ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = once(child, 'exit');
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    await exited;
  };
  try {
    const base = await new Promise<string>((resolve, reject) => {
      let output = '';
      const deadline = setTimeout(() => reject(new Error('Serverstart: Zeitlimit.')), 5000);
      child.once('error', reject);
      child.stdout.on('data', chunk => {
        output += String(chunk);
        const url = /http:\/\/127\.0\.0\.1:\d+/.exec(output)?.[0];
        if (url) { clearTimeout(deadline); resolve(url); }
      });
    });
    const health = async (): Promise<{ tick: number; rss: number; snapshots: number; rejected: number;
      skipped: number; overruns: number; rooms: number; clients: number }> => {
      const response = await fetch(`${base}/healthz`);
      if (!response.ok) throw new Error(`Healthcheck: ${response.status}`);
      return response.json();
    };
    for (let attempt = 0; attempt < 50; attempt++) {
      if ((await fetch(`${base}/healthz`)).ok) return { base, health, stop };
      await sleep(50);
    }
    throw new Error('Datenbank nicht bereit.');
  } catch (error) {
    await stop();
    throw error;
  }
}

export class TestPeer {
  readonly ws: WebSocket;
  readonly messages: ServerMessage[] = [];
  bytes = 0;
  private readonly origin: string;
  constructor(base: string, address = base) {
    this.origin = base;
    this.ws = new WebSocket(address.replace(/^http/, 'ws') + socketPath, { origin: this.origin });
    this.ws.on('message', raw => {
      const text = raw.toString();
      this.bytes += Buffer.byteLength(text);
      const parsed = parseServer(JSON.parse(text));
      if (!parsed) throw new Error(`Ungültige Testantwort: ${text.slice(0, 100)}`);
      this.messages.push(parsed);
      if (this.messages.length > 150) this.messages.shift();
    });
  }
  async hello(token?: string) {
    if (this.ws.readyState === WebSocket.CONNECTING) await once(this.ws, 'open', { signal: AbortSignal.timeout(7000) });
    if (this.ws.readyState !== WebSocket.OPEN) throw new Error('Testsocket konnte nicht geöffnet werden.');
    this.send({ type: 'hello', token, protocol: protocolVersion, simulation: simulationVersion });
    return this.wait('welcome');
  }
  send(message: ClientMessage) { this.ws.send(JSON.stringify(message)); }
  async wait<T extends ServerMessage['type']>(type: T,
    predicate?: (msg: Extract<ServerMessage, { type: T }>) => boolean, timeout = 5000) {
    const expires = performance.now() + timeout;
    while (performance.now() < expires) {
      const index = this.messages.findIndex((value): value is Extract<ServerMessage, { type: T }> =>
        value.type === type && (!predicate || predicate(value as Extract<ServerMessage, { type: T }>)));
      if (index >= 0) {
        const [message] = this.messages.splice(index, 1);
        return message as Extract<ServerMessage, { type: T }>;
      }
      await sleep(10);
    }
    const errors = this.messages.filter(message => message.type === 'error').map(message => message.message);
    throw new Error(`Nachricht ${type}: Zeitlimit. Socket ${this.ws.readyState}. ${errors.join(' ')}`);
  }
  close() { this.ws.terminate(); }
}
