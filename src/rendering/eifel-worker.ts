import { Track } from '../track/track.ts';
import { EifelTerrain } from './eifel-terrain.ts';
import type { TileRequest } from './eifel-terrain.ts';

const terrain = new EifelTerrain(new Track('nordschleife'));
self.onmessage = ({ data }: MessageEvent<TileRequest>) => {
  const tile = terrain.build(data);
  self.postMessage(tile, { transfer: [tile.heights.buffer, tile.trees.buffer] });
};
