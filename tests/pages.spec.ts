import { expect, test } from '@playwright/test';
import { basename, resolve } from 'node:path';

test('RiesApps presents the game and links to the test server', async ({ page }) => {
  await page.route('http://pages.test/rieshape-racing/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/rieshape-racing/') await route.fulfill({ path: resolve('pages/index.html'), contentType: 'text/html' });
    else if (/^\/rieshape-racing\/nordschleife\/[\w-]+\.webp$/.test(path))
      await route.fulfill({ path: resolve('pages/nordschleife', basename(path)), contentType: 'image/webp' });
    else if (path === '/rieshape-racing/social-preview.png') await route.fulfill({ path: resolve('public/social-preview.png'), contentType: 'image/png' });
    else if (path === '/rieshape-racing/rieshape-trailer.mp4') await route.fulfill({ path: resolve('public/rieshape-trailer.mp4'), contentType: 'video/mp4' });
    else if (path === '/rieshape-racing/favicon.svg') await route.fulfill({ path: resolve('public/favicon.svg'), contentType: 'image/svg+xml' });
    else await route.abort();
  });
  await page.goto('http://pages.test/rieshape-racing/');
  await expect(page).toHaveTitle('RiesApps | Rieshape Racing');
  await expect(page.locator('meta[name="author"]')).toHaveAttribute('content', 'Christian Benjamin Ries');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://cbries.github.io/rieshape-racing/');
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', 'https://cbries.github.io/rieshape-racing/');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://cbries.github.io/rieshape-racing/social-preview.png');
  await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute('content', 'https://cbries.github.io/rieshape-racing/social-preview.png');
  const structuredData = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent() ?? '');
  expect(structuredData).toMatchObject({
    '@type': 'WebSite',
    url: 'https://cbries.github.io/rieshape-racing/',
    image: 'https://cbries.github.io/rieshape-racing/social-preview.png',
    author: { '@type': 'Person', name: 'Christian Benjamin Ries' },
  });
  await expect(page.getByRole('heading', { name: 'Rieshape Racing' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Spiel öffnen' })).toHaveAttribute('href', 'http://37.120.186.227:11337/');
  const trailer = page.getByLabel('Rieshape Racing: Gameplay-Trailer ohne Ton');
  await expect(trailer).toHaveAttribute('controls', '');
  await expect(trailer).toHaveAttribute('poster', 'social-preview.png');
  await expect(trailer).toHaveJSProperty('autoplay', true);
  await expect(trailer).toHaveJSProperty('muted', true);
  await expect(trailer).toHaveJSProperty('loop', true);
  await expect(trailer).toHaveAttribute('playsinline', '');
  const aspectRatio = () => trailer.evaluate(video => video.clientWidth / video.clientHeight);
  expect(await aspectRatio()).toBeCloseTo(16 / 9, 2);
  await expect.poll(() => trailer.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0);
  await trailer.evaluate((video: HTMLVideoElement) => { video.currentTime = video.duration - 0.3; });
  await expect.poll(() => trailer.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeLessThan(3);
  await trailer.evaluate((video: HTMLVideoElement) => video.pause());

  await page.getByRole('link', { name: 'Nürburgring-Nordschleife' }).click();
  const ring = page.getByRole('region', { name: 'Nürburgring Nordschleife' });
  await expect(ring.getByRole('heading')).toBeInViewport();
  const screenshots = ring.getByRole('img');
  await expect(screenshots).toHaveCount(3);
  for (const image of await screenshots.all()) {
    await expect(image).toHaveAccessibleName(/.+/);
    await image.evaluate((img: HTMLImageElement) => img.decode());
  }

  await page.setViewportSize({ width: 375, height: 812 });
  expect(await aspectRatio()).toBeCloseTo(16 / 9, 2);
  await expect(page.getByRole('link', { name: 'Spiel öffnen' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
