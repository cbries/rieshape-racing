import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';

test('RiesApps presents the game and links to the test server', async ({ page }) => {
  await page.route('http://riesapps.test/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') await route.fulfill({ path: resolve('pages/index.html'), contentType: 'text/html' });
    else if (path === '/social-preview.png') await route.fulfill({ path: resolve('public/social-preview.png'), contentType: 'image/png' });
    else if (path === '/favicon.svg') await route.fulfill({ path: resolve('public/favicon.svg'), contentType: 'image/svg+xml' });
    else await route.abort();
  });
  await page.goto('http://riesapps.test/');
  await expect(page).toHaveTitle('RiesApps | Rieshape Racing');
  await expect(page.locator('meta[name="author"]')).toHaveAttribute('content', 'Christian Benjamin Ries');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://riesapps.de/');
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', 'https://riesapps.de/');
  await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute('content', 'https://riesapps.de/social-preview.png');
  const structuredData = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent() ?? '');
  expect(structuredData).toMatchObject({
    '@type': 'WebSite',
    url: 'https://riesapps.de/',
    author: { '@type': 'Person', name: 'Christian Benjamin Ries' },
  });
  await expect(page.getByRole('heading', { name: 'Rieshape Racing' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Spiel öffnen' })).toHaveAttribute('href', 'http://37.120.186.227:11337/');
  await expect(page.locator('.app-image')).toHaveJSProperty('complete', true);
  expect(await page.locator('.app-image').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);

  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByRole('link', { name: 'Spiel öffnen' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
