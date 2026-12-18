import { mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? 'http://127.0.0.1:4179';
const headed = process.env.HEADED === '1';
const vulkan = process.env.ANGLE_VULKAN === '1';
const debug = process.env.MEASURE_DEBUG === '1';
const artifactDirectory = process.env.ARTIFACT_DIR ?? 'artifacts';
const backend = vulkan ? ['--use-gl=angle', '--use-angle=vulkan', '--disable-vulkan-surface', '--disable-gpu-compositing']
  : headed ? ['--use-gl=angle', '--use-angle=gl', '--enable-unsafe-swiftshader'] : ['--enable-unsafe-swiftshader'];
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
  await page.goto(url);
  const start = page.getByRole('button', { name: 'RENNEN STARTEN' });
  await start.waitFor();
  if (!(await start.isEnabled())) throw new Error(await page.locator('#notice').innerText());
  await mkdir(artifactDirectory, { recursive: true });
  await page.screenshot({ path: `${artifactDirectory}/startmenue.png` });
  await page.locator('#mode').selectOption('watch');
  await page.getByRole('button', { name: 'ÜBERTRAGUNG STARTEN' }).click();
  await page.locator('#countdown').waitFor({ state: 'hidden', timeout: 25_000 });
  if (debug) await page.keyboard.press('F3');
  await page.waitForTimeout(1000);
  const measurement = await page.evaluate(async () => {
    const canvas = document.querySelector('#world');
    const gl = canvas instanceof HTMLCanvasElement ? canvas.getContext('webgl2') : null;
    if (!gl) throw new Error('Kein WebGL2-Kontext');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer: string = gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    const frames: number[] = [];
    const sizes = new Set<string>();
    let first = 0, last = 0;
    await new Promise<void>(resolve => {
      function frame(t: number) {
        if (!first) first = t;
        if (last) frames.push(t - last);
        last = t;
        if (frames.length % 20 === 0) sizes.add(`${gl?.drawingBufferWidth}×${gl?.drawingBufferHeight}`);
        if (t - first >= 10_000) resolve();
        else requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
    const average = frames.reduce((sum, n) => sum + n, 0) / frames.length;
    frames.sort((a, b) => a - b);
    return { renderer, viewport: `${innerWidth}×${innerHeight}`, renderSizes: [...sizes],
      samples: frames.length, durationMs: last - first, fps: 1000 / average,
      meanFrameMs: average, p95FrameMs: frames[Math.floor(frames.length * 0.95)] };
  });
  if (!debug) await page.keyboard.press('F3');
  await page.waitForFunction(() => document.querySelector('#stats')?.textContent?.includes('Draw Calls'));
  const stats = await page.locator('#stats').textContent();
  await page.keyboard.press('F3');
  await page.screenshot({ path: `${artifactDirectory}/rennen.png` });
  console.log(JSON.stringify({ headed, debug, browser: browser.version(), ...measurement, stats, errors }, null, 2));
  if (errors.length) process.exitCode = 1;
} finally { await browser.close(); }
