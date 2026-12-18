import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants, createReadStream, createWriteStream } from 'node:fs';
import { access, chmod, mkdir, mkdtemp, rename, rm, stat, statfs } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { videoFps, videoHeight, videoName, videoSeconds, videoUploadLimit, videoWidth } from '../src/net/video-format.ts';

const execute = promisify(execFile);
const loopback = new Set(['127.0.0.1', 'localhost', '[::1]']);

function reply(res: ServerResponse, status: number, body: object) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
}

export class VideoExports {
  private readonly directory: string;
  private readonly origins: Set<string>;
  private job?: AbortController;

  private constructor(directory: string, url: URL) {
    this.directory = directory;
    this.origins = new Set([...loopback].map(host => `http://${host}${url.port ? `:${url.port}` : ''}`));
  }

  static async open(directory: string, address: string, host: string, port: number, compose: boolean) {
    const url = new URL(address);
    if (url.protocol !== 'http:' || !loopback.has(url.hostname) ||
      (!compose && (!loopback.has(host === '::1' ? '[::1]' : host) || Number(url.port || 80) !== port))) {
      console.info('Videoexport deaktiviert: Nur lokal gebundene Server sind erlaubt.');
      return;
    }
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash)
      throw new Error('VIDEO_ORIGIN muss eine lokale HTTP-Origin sein.');
    const { stdout } = await execute('ffmpeg', ['-hide_banner', '-encoders'], { timeout: 5000 });
    if (!/\blibx264\b/.test(stdout) || !/\baac\b/.test(stdout))
      throw new Error('Für den Videoexport benötigt FFmpeg die Encoder libx264 und AAC.');
    const target = resolve(directory);
    await mkdir(target, { recursive: true, mode: 0o700 });
    await access(target, constants.W_OK | constants.X_OK);
    return new VideoExports(target, url);
  }

  get busy() { return this.job !== undefined; }
  abort() { this.job?.abort(); }

  private local(req: IncomingMessage) {
    const base = `http://${req.headers.host}`;
    return this.origins.has(base) && req.headers.forwarded === undefined &&
      req.headers['x-forwarded-for'] === undefined && req.headers['x-forwarded-host'] === undefined &&
      (req.headers.origin === undefined || req.headers.origin === base) &&
      (req.headers['sec-fetch-site'] === undefined || req.headers['sec-fetch-site'] === 'same-origin' ||
        req.headers['sec-fetch-site'] === 'none');
  }

  async export(req: IncomingMessage, res: ServerResponse) {
    if (!this.local(req)) { res.writeHead(404).end(); return; }
    if (req.method !== 'HEAD' && req.method !== 'POST') { res.writeHead(405, { Allow: 'HEAD, POST' }).end(); return; }
    if (req.method === 'POST' && req.headers.origin !== `http://${req.headers.host}`) { res.writeHead(403).end(); return; }
    if (this.busy) { reply(res, 409, { error: 'Es läuft bereits ein Videoexport.' }); return; }
    if (req.method === 'HEAD') { res.writeHead(204, { 'Cache-Control': 'no-store' }).end(); return; }
    if (req.headers['content-type']?.split(';')[0].trim() !== 'video/webm') {
      reply(res, 415, { error: 'Für den Videoexport wird eine WebM-Aufnahme benötigt.' }); return;
    }
    const size = Number(req.headers['content-length']);
    if (!Number.isSafeInteger(size) || size <= 0 || size > videoUploadLimit) {
      reply(res, 413, { error: 'Die Aufnahme ist leer oder überschreitet das Limit von 1 GiB.' }); return;
    }

    const job = new AbortController();
    this.job = job;
    const onClose = () => { if (!res.writableEnded) job.abort(); };
    res.once('close', onClose);
    let staging: string | undefined;
    try {
      const disk = await statfs(this.directory);
      if (disk.bavail * disk.bsize < size + videoUploadLimit) {
        reply(res, 507, { error: 'Im Videoordner ist nicht genug freier Speicherplatz.' }); return;
      }
      job.signal.throwIfAborted();
      staging = await mkdtemp(resolve(this.directory, '.rieshape-export-'));
      const source = resolve(staging, 'capture.webm'), target = resolve(staging, 'video.mp4');
      await pipeline(req, createWriteStream(source, { flags: 'wx', mode: 0o600 }), { signal: job.signal });
      await execute('ffmpeg', [
        '-hide_banner', '-loglevel', 'error', '-nostdin', '-xerror', '-max_alloc', '67108864',
        '-threads', '2', '-max_pixels', String(videoWidth * videoHeight), '-max_streams', '2',
        '-protocol_whitelist', 'file', '-codec_whitelist', 'vp8,vp9,opus,vorbis',
        '-f', 'matroska', '-i', source, '-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1', '-map_chapters', '-1',
        '-filter_threads', '2', '-vf', `fps=${videoFps},scale=${videoWidth}:${videoHeight}:force_original_aspect_ratio=decrease,` +
          `pad=${videoWidth}:${videoHeight}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p`,
        '-t', String(videoSeconds), '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-crf', '20',
        '-maxrate', '8M', '-bufsize', '16M', '-g', String(videoFps * 2), '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '160k', '-movflags', '+faststart', target,
      ], { signal: job.signal, timeout: 20 * 60_000, killSignal: 'SIGKILL', maxBuffer: 128 * 1024 });
      job.signal.throwIfAborted();
      if (!(await stat(target)).size) throw new Error('FFmpeg hat kein Video geschrieben.');
      await chmod(target, 0o600);
      job.signal.throwIfAborted();
      const name = `rieshape-${randomUUID()}.mp4`;
      await rename(target, resolve(this.directory, name));
      reply(res, 201, { name });
    } catch (error) {
      if (job.signal.aborted) res.destroy();
      else {
        console.error('Videoexport fehlgeschlagen:', error);
        if (!res.destroyed) reply(res, 500, { error: 'FFmpeg konnte die Aufnahme nicht als MP4 speichern.' });
      }
    } finally {
      res.off('close', onClose);
      try { if (staging) await rm(staging, { recursive: true, force: true }); }
      catch (error) { console.error('Temporäre Videodateien konnten nicht entfernt werden:', error); }
      this.job = undefined;
    }
  }

  async download(req: IncomingMessage, res: ServerResponse, name: string) {
    if (!this.local(req) || !videoName.test(name)) { res.writeHead(404).end(); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return; }
    const file = resolve(this.directory, name), info = await stat(file);
    if (!info.isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, {
      'Content-Type': 'video/mp4', 'Content-Length': info.size, 'Cache-Control': 'private, no-store',
      'Content-Disposition': `attachment; filename="${name}"`,
    });
    if (req.method === 'HEAD') res.end();
    else {
      const stream = createReadStream(file);
      res.once('close', () => stream.destroy());
      stream.on('error', error => { console.error('Video konnte nicht gelesen werden:', error); res.destroy(error); }).pipe(res);
    }
  }
}
