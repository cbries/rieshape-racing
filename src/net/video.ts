import { videoEndpoint, videoFps, videoName, videoUploadLimit } from './video-format.ts';

export async function checkVideoExport(signal: AbortSignal) {
  const response = await fetch(videoEndpoint, { method: 'HEAD', signal, cache: 'no-store' });
  if (response.status === 409) throw new Error('Es läuft bereits ein Videoexport.');
  if (response.status !== 204) throw new Error('Der MP4-Export ist nur am lokal eingebundenen FFmpeg-Server verfügbar.');
}

export function recordCanvas(canvas: HTMLCanvasElement, audio: MediaStream | undefined, signal: AbortSignal) {
  const mimeType = ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus']
    .find(type => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type));
  if (!mimeType || typeof canvas.captureStream !== 'function')
    throw new Error('Dieser Browser unterstützt keine WebM-Aufnahme. Verwende Firefox oder Chromium.');
  signal.throwIfAborted();
  const stream = canvas.captureStream(videoFps);
  const tracks = stream.getVideoTracks();
  const release = () => tracks.forEach(track => track.stop());
  for (const track of audio?.getAudioTracks() ?? []) stream.addTrack(track);
  const chunks: Blob[] = [];
  let bytes = 0;
  try {
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 7_000_000, audioBitsPerSecond: 160_000 });
    const stop = () => { if (recorder.state !== 'inactive') recorder.stop(); };
    recorder.start(1000);
    const file = new Promise<Blob>((resolve, reject) => {
      function cleanup() {
        signal.removeEventListener('abort', abort);
        release();
      }
      function fail(error: unknown) {
        reject(error);
        cleanup();
        stop();
      }
      const abort = () => fail(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      recorder.onerror = () => fail(new Error('Der Browser konnte das Replay nicht aufnehmen.'));
      recorder.ondataavailable = ({ data }) => {
        if (signal.aborted || !data.size) return;
        bytes += data.size;
        if (bytes > videoUploadLimit) fail(new Error('Die Aufnahme überschreitet das Limit von 1 GiB.'));
        else chunks.push(data);
      };
      recorder.onstop = () => {
        cleanup();
        if (!bytes) reject(new Error('Der Browser hat keine Videobilder aufgenommen.'));
        else resolve(new Blob(chunks, { type: 'video/webm' }));
        chunks.length = 0;
      };
    });
    return { file, stop };
  } catch (error) {
    release();
    throw error;
  }
}

export async function saveVideo(file: Blob, signal: AbortSignal) {
  const response = await fetch(videoEndpoint, { method: 'POST', body: file, signal });
  if (!response.headers.get('content-type')?.startsWith('application/json'))
    throw new Error(`Videoexport nicht verfügbar (HTTP ${response.status}).`);
  const data: unknown = await response.json();
  if (!response.ok) throw new Error(data && typeof data === 'object' && 'error' in data && typeof data.error === 'string' ?
    data.error : `Videoexport fehlgeschlagen (HTTP ${response.status}).`);
  if (!data || typeof data !== 'object' || !('name' in data) || typeof data.name !== 'string' || !videoName.test(data.name))
    throw new Error('Der Server hat keinen gültigen Videodateinamen zurückgegeben.');
  return data.name;
}
