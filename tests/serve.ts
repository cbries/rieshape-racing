import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const data = mkdtempSync(join(tmpdir(), 'apex-browser-'));
process.env.RACE_DATA = data;
if (process.env.RACE_TEST_VIDEO === '1') {
  process.env.VIDEO_DIR = join(data, 'videos');
  process.env.VIDEO_ORIGIN = `http://127.0.0.1:${process.env.PORT}`;
}
process.on('exit', () => rmSync(data, { force: true, recursive: true }));
await import('../server/index.ts');
