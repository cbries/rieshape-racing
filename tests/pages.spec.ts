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
  await expect(page.getByRole('heading', { name: 'Rieshape Racing' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Spiel öffnen' })).toHaveAttribute('href', 'http://37.120.186.227:11337/');
  await expect(page.locator('.app-image')).toHaveJSProperty('complete', true);
  expect(await page.locator('.app-image').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);

  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByRole('link', { name: 'Spiel öffnen' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
