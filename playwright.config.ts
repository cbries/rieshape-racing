import { defineConfig } from '@playwright/test';

const videoTestURL = process.env.RACE_TEST_VIDEO === '1' ? process.env.RACE_TEST_VIDEO_URL : undefined;
const chromiumArgs = process.env.RACE_TEST_VIDEO_GL === '1' ?
  ['--use-gl=angle', '--use-angle=gl'] : ['--enable-unsafe-swiftshader'];

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  use: { baseURL: videoTestURL ?? 'http://127.0.0.1:4180', viewport: { width: 1280, height: 800 }, screenshot: 'only-on-failure' },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium', launchOptions: { args: chromiumArgs } } },
    { name: 'firefox', use: { browserName: 'firefox', launchOptions: { firefoxUserPrefs: { 'webgl.force-enabled': true } } } },
  ],
  webServer: videoTestURL ? undefined : {
    command: 'node tests/serve.ts', env: { HOST: '127.0.0.1', PORT: '4180', PUBLIC_ORIGIN: '' },
    url: 'http://127.0.0.1:4180/healthz', reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
});
