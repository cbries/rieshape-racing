import { createWriteStream } from 'node:fs';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { replayExtension, replayInterval, replayLimit, writeReplayFrame, writeReplayHeader } from '../src/net/replay.ts';
import type { Grid, Snapshot } from '../src/net/protocol.ts';

export class ReplayStore {
  private readonly directory: string;
  private readonly age: number;
  private pruning = false;
  constructor(data: string, days: number) {
    this.directory = resolve(data, 'replays'); this.age = days * 86_400_000;
  }
  async initialize() {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    for (const file of await readdir(this.directory)) {
      if (/^[\da-f-]{36}\.part$/.test(file)) await rm(resolve(this.directory, file), { force: true });
    }
    await this.prune();
  }
  path(id: string) { return resolve(this.directory, `${id}${replayExtension}`); }
  record(grid: Grid, state: Omit<Snapshot, 'ack'>, seconds: number) {
    return new Recording(resolve(this.directory, `${grid.id}.part`), this.path(grid.id), grid, state, seconds);
  }
  async prune() {
    if (this.pruning) return;
    this.pruning = true;
    try {
      const entries = await Promise.all((await readdir(this.directory))
        .filter(file => /^[\da-f-]{36}\.apex-replay\.gz$/.test(file))
        .map(async name => ({ name, info: await stat(resolve(this.directory, name)) })));
      entries.sort((a, b) => b.info.mtimeMs - a.info.mtimeMs);
      let total = 0;
      for (const [index, { name, info }] of entries.entries()) {
        total += info.size;
        if (index >= 256 || Date.now() - info.mtimeMs > this.age || total > 1024 ** 3)
          await rm(resolve(this.directory, name), { force: true });
      }
    } finally { this.pruning = false; }
  }
}

export class Recording {
  private readonly output = createGzip({ level: 1 });
  private readonly done: Promise<boolean>;
  private readonly partial: string;
  private readonly target: string;
  private readonly zero: number;
  private readonly interval: number;
  private total: number;
  private last = -Infinity;
  private failed = false;
  constructor(partial: string, target: string, grid: Grid, state: Omit<Snapshot, 'ack'>, seconds: number) {
    this.partial = partial; this.target = target; this.zero = state.tick;
    this.interval = replayInterval(grid.count, seconds);
    this.done = pipeline(this.output, createWriteStream(partial, { mode: 0o600, flags: 'wx' })).then(() => !this.failed, err => {
      if (!this.failed) console.error('Replay konnte nicht geschrieben werden:', err);
      this.failed = true;
      return false;
    });
    const header = writeReplayHeader(grid, state.cars);
    this.total = header.length;
    this.output.write(header);
  }

  frame(state: Omit<Snapshot, 'ack'>) {
    if (this.failed || !state.finished && state.tick - this.last < this.interval) return;
    const bytes = writeReplayFrame(state, this.zero);
    this.total += bytes.length;
    if (this.total > replayLimit || this.output.writableLength > 256 * 1024) {
      console.warn('Replay verworfen: Aufzeichnungs- oder Pufferlimit.');
      this.failed = true;
      this.output.destroy();
      return;
    }
    this.last = state.tick;
    this.output.write(bytes);
  }

  async finish() {
    this.output.end();
    if (await this.done) {
      try { await rename(this.partial, this.target); return true; }
      catch (error) { console.error('Replay konnte nicht veröffentlicht werden:', error); }
    }
    await rm(this.partial, { force: true });
    return false;
  }

  async cancel() {
    this.failed = true;
    this.output.destroy();
    await this.done;
    await rm(this.partial, { force: true });
  }
}
