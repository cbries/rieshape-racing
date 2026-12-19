import { mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? 'http://127.0.0.1:4179';
const track = process.env.RACE_TRACK ?? 'ridge';
const quality = process.env.RACE_QUALITY ?? 'Medium';
const headed = process.env.HEADED === '1';
const vulkan = process.env.ANGLE_VULKAN === '1';
const debug = process.env.MEASURE_DEBUG === '1';
const artifactDirectory = process.env.ARTIFACT_DIR ?? 'artifacts';
const backend = vulkan ? ['--use-gl=angle', '--use-angle=vulkan', '--disable-vulkan-surface', '--disable-gpu-compositing']
  : headed || process.env.ANGLE_GL === '1' ? ['--use-gl=angle', '--use-angle=gl', '--enable-unsafe-swiftshader'] : ['--enable-unsafe-swiftshader'];
const browser = await chromium.launch({
  headless: !headed,
  args: backend,
});
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  await page.addInitScript(saved => localStorage.setItem('apex-ridge-v1', JSON.stringify(saved)), { track, settings: { quality } });
  await page.goto(url);
  const start = page.getByRole('button', { name: 'RENNEN STARTEN' });
  await start.waitFor();
  if (!(await start.isEnabled())) throw new Error(await page.locator('#notice').innerText());
  if (await page.locator('#track').inputValue() !== track || await page.locator('#quality').inputValue() !== quality)
    throw new Error(`Unbekannte Strecke oder Grafikstufe: ${track}, ${quality}`);
  const loading = await page.evaluate(() => {
    const [navigation] = performance.getEntriesByType('navigation');
    return { menuMs: performance.now(), firstPaintMs: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
      domReadyMs: navigation instanceof PerformanceNavigationTiming ? navigation.domContentLoadedEventEnd : undefined };
  });
  await mkdir(artifactDirectory, { recursive: true });
  await page.screenshot({ path: `${artifactDirectory}/startmenue.png` });
  await page.locator('#mode').selectOption('watch');
  await page.getByRole('button', { name: 'ÜBERTRAGUNG STARTEN' }).click();
  await page.locator('#countdown').waitFor({ state: 'hidden', timeout: 60_000 });
  if (debug) await page.keyboard.press('F3');
  await page.waitForTimeout(1000);
  const measurement = await page.evaluate(async () => {
    const canvas = document.querySelector('#world');
    const gl = canvas instanceof HTMLCanvasElement ? canvas.getContext('webgl2') : null;
    if (!gl) throw new Error('Kein WebGL2-Kontext');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer: string = gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    const frames: number[] = [], wall: number[] = [];
    const sizes = new Set<string>();
    const position = () => document.querySelector('#sectorTime')?.textContent;
    const startPosition = position();
    let first = 0, last = 0;
    let previous = 0;
    await new Promise<void>(resolve => {
      function frame(t: number) {
        const now = performance.now();
        if (!first) first = t;
        if (last) frames.push(t - last);
        if (previous) wall.push(now - previous);
        previous = now;
        last = t;
        if (frames.length % 20 === 0) sizes.add(`${gl?.drawingBufferWidth}×${gl?.drawingBufferHeight}`);
        if (t - first >= 20_000) resolve();
        else requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
    const average = frames.reduce((sum, n) => sum + n, 0) / frames.length;
    frames.sort((a, b) => a - b);
    wall.sort((a, b) => a - b);
    return { renderer, viewport: `${innerWidth}×${innerHeight}`, renderSizes: [...sizes], startPosition, endPosition: position(),
      maxFrameMs: frames.at(-1), over33ms: frames.filter(n => n > 1000 / 30 + 0.1).length,
      p95WallMs: wall[Math.floor(wall.length * 0.95)], maxWallMs: wall.at(-1),
      samples: frames.length, durationMs: last - first, fps: 1000 / average,
      meanFrameMs: average, p95FrameMs: frames[Math.floor(frames.length * 0.95)] };
  });
  if (!debug) await page.keyboard.press('F3');
  await page.waitForFunction(() => document.querySelector('#stats')?.textContent?.includes('Draw Calls'));
  const initialStats = await page.locator('#stats').textContent();
  if (!debug) await page.waitForTimeout(1500);
  const stats = await page.locator('#stats').textContent();
  await page.keyboard.press('F3');
  const session = await page.context().newCDPSession(page);
  const heap = await session.send('Runtime.getHeapUsage');
  const heapMiB = heap.usedSize / 2 ** 20;
  await page.screenshot({ path: `${artifactDirectory}/rennen.png` });
  console.log(JSON.stringify({ track, quality, headed, debug, browser: browser.version(), ...loading, heapMiB, ...measurement,
    initialStats: initialStats?.split('\n')[0], stats, errors }, null, 2));
  if (errors.length) process.exitCode = 1;
} finally { await browser.close(); }
