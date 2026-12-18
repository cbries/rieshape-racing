import { clamp } from '../core/math.ts';
import { STEP } from '../physics/physics.ts';
import type { Track } from '../track/track.ts';
import { RemoteRace } from './remote-race.ts';
import type { ReplayReader } from './replay.ts';
import type { Snapshot } from './protocol.ts';

export class Playback {
  readonly presenter: RemoteRace;
  readonly reader: ReplayReader;
  time = 0;
  private readonly cache = new Map<number, Snapshot>();
  constructor(track: Track, reader: ReplayReader) {
    this.reader = reader;
    this.presenter = new RemoteRace(track, reader.grid);
  }
  get duration() { return this.reader.endTick * STEP; }
  draw(time: number) {
    this.time = clamp(time, 0, this.duration);
    const tick = time >= this.duration ? this.reader.endTick : this.time / STEP;
    const [a, b] = this.reader.bracket(tick);
    for (const index of this.cache.keys()) if (index !== a && index !== b) this.cache.delete(index);
    const previous = this.frame(a), next = this.frame(b);
    this.presenter.presentReplay(previous, next, (tick - previous.tick) / (next.tick - previous.tick));
  }
  private frame(index: number) {
    const frame = this.cache.get(index) ?? this.reader.frame(index);
    this.cache.set(index, frame);
    return frame;
  }
}
