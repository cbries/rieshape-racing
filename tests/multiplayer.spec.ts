import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { gzipSync } from 'node:zlib';
import { Race, defaultOptions } from '../src/game/race.ts';
import { snapshotCar } from '../src/net/protocol.ts';
import type { Grid, Snapshot } from '../src/net/protocol.ts';
import { writeReplayFrame, writeReplayHeader } from '../src/net/replay.ts';
import { videoEndpoint, videoUploadLimit } from '../src/net/video-format.ts';
import { STEP } from '../src/physics/physics.ts';
import { Track, trackVersion } from '../src/track/track.ts';
import { controls } from '../src/vehicles/car.ts';

function replayFile(seconds: number, track = new Track()) {
  const grid: Grid = { type: 'grid', id: '00c1d000-eeee-4444-8444-0123456789ab', slot: 0, count: 2, laps: 1, seed: 1,
    watching: true, track: track.id, revision: trackVersion(track.id) };
  const race = new Race(track, { ...defaultOptions, opponents: 1, laps: 1 }, 0);
  race.cars[0].name = 'Aufzeichnung';
  const frames = [writeReplayHeader(grid, race.cars.map(snapshotCar))];
  const last = Math.round(seconds / STEP), input = { ...controls(), throttle: 1 };
  for (let tick = 4; tick <= last; tick += 4) {
    for (let part = 0; part < 4; part++) race.step(input);
    const state: Snapshot = { type: 'state', id: grid.id, tick, ack: 0, countdown: 0, clock: tick * STEP, finished: tick === last,
      cars: race.cars.map(snapshotCar), order: race.order.map(car => car.id) };
    frames.push(writeReplayFrame(state, 4));
  }
  return { name: 'rennen.apex-replay.gz', mimeType: 'application/gzip', buffer: gzipSync(Buffer.concat(frames)) };
}

test('zwei Browser-Kontexte fahren im privaten Raum, chatten und verbinden sich erneut', async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  const options = { baseURL, viewport: { width: 900, height: 620 } };
  const [first, second] = await Promise.all([browser.newContext(options), browser.newContext(options)]);
  try {
    const [host, guest] = await Promise.all([first.newPage(), second.newPage()]);
    const errors: string[] = [];
    for (const page of [host, guest]) page.on('pageerror', err => errors.push(err.message));
    await host.goto('/');
    await host.locator('#openSettings').click();
    await host.locator('#theme').selectOption('gtk');
    await host.locator('#quality').selectOption('Low');
    await host.locator('#assist').uncheck();
    await host.locator('#closeSettings').click();
    await host.locator('#track').selectOption('pine');
    await host.locator('#openOnline').click();
    await expect(host.locator('#network')).toContainText('Verbunden');
    await expect(host.locator('#createRoom')).toBeHidden();
    await expect(host.locator('#onlineJoin')).toBeHidden();
    await host.locator('#chooseJoin').click();
    await expect(host.locator('#onlineJoin')).toBeVisible();
    await expect(host.locator('#createRoom')).toBeHidden();
    await host.locator('#onlineBack').click();
    await host.locator('#chooseCreate').click();
    await expect(host.locator('#onlineJoin')).toBeHidden();
    await expect(host.locator('#createSummary')).toContainText('Sprint · 1 Runde · 0 KI · bis zu 8 Fahrzeuge');
    await expect(host.locator('#createSummary')).toContainText('Öffentliches Rangrennen · Replay mit Fahrernamen');
    const ranked = host.locator('#roomRanked'), invitationOnly = host.locator('#roomPrivate');
    await expect(ranked).toBeChecked();
    await expect(invitationOnly).not.toBeChecked();
    await expect(invitationOnly).toBeEnabled();
    await invitationOnly.check();
    await expect(ranked).not.toBeChecked();
    await expect(host.locator('#createSummary')).toContainText('Nur per Einladung · Replay mit Fahrernamen');
    await ranked.check();
    await expect(invitationOnly).not.toBeChecked();
    await expect(host.locator('#createAdvanced')).toBeHidden();
    await host.locator('#createRoom button[type=submit]').click();
    await expect(host.locator('#onlineTitle')).toContainText('Ridge Cup');
    await expect(host.locator('#onlineTitle')).toContainText('Rangrennen · 1 R. · 0 KI');
    await expect(host.locator('#onlineTitle')).toContainText('Replay-Aufzeichnung');
    await host.locator('#leaveRoom').click();
    await expect(host.locator('#onlineJoin')).toBeVisible();
    await host.locator('#onlineBack').click();
    await host.locator('#chooseCreate').click();
    await host.locator('#onlineName').fill('Nora');
    await host.locator('#roomTitle').fill('Test am Berg');
    await host.locator('#roomReplay').uncheck();
    await invitationOnly.check();
    await host.locator('#createRules').click();
    await expect(host.locator('#createBasics')).toBeHidden();
    await host.locator('#roomBots').fill('1');
    const password = 'Test-only 456';
    await host.locator('#roomPassword').fill(password);
    await host.locator('#onlineBack').click();
    await expect(host.locator('#createSummary')).toContainText('1 KI');
    await host.getByRole('button', { name: 'RAUM ERSTELLEN' }).click();
    await expect(host.locator('#onlineTitle')).toContainText('Test am Berg');
    await expect(host.locator('#onlineTitle')).not.toContainText('Replay-Aufzeichnung');
    const invite = await host.locator('#inviteUrl').inputValue();
    expect(invite).not.toContain(password);
    let releaseAssets = () => {};
    const assetDelay = new Promise<void>(resolve => { releaseAssets = resolve; });
    await guest.addInitScript(() => {
      if (!localStorage.getItem('apex-ridge-v1'))
        localStorage.setItem('apex-ridge-v1', JSON.stringify({ settings: { assist: false } }));
    });
    await guest.route('**/assets/materials/grass-normal.jpg', async route => { await assetDelay; await route.continue(); });
    await guest.goto(invite, { waitUntil: 'domcontentloaded' });
    await expect(guest.locator('#network')).toContainText('Verbunden');
    await expect(guest.locator('#onlineJoin')).toBeVisible();
    await expect(guest.locator('#createRoom')).toBeHidden();
    await guest.locator('#rememberGuest').check();
    expect(await guest.evaluate(() => localStorage.getItem('apex-online-v1')?.length)).toBe(64);
    await expect(guest.locator('#rooms')).not.toContainText('Test am Berg');
    await guest.locator('#onlineName').fill('Kai');
    await guest.locator('#joinForm button[type=submit]').click();
    await expect(guest.locator('#notice')).toContainText('benötigt ein Passwort');
    await guest.locator('#joinPassword').fill(password);
    await guest.locator('#joinForm button[type=submit]').click();
    await expect(host.locator('#onlineMembers')).toContainText('Kai');
    const message = '<b>Gutes Rennen!</b>';
    await guest.locator('#chatMessage').fill(message);
    await guest.locator('#chatForm button').click();
    await expect(host.locator('#onlineChat')).toContainText(message);
    await expect(host.locator('#onlineChat').getByRole('button')).toHaveCount(0);
    await expect(host.locator('#onlineChat b')).toHaveCount(0);
    await expect(host.locator('#startRoom')).toBeDisabled();
    await Promise.all([host.locator('#readyRoom').click(), guest.locator('#readyRoom').click()]);
    await expect(guest.locator('#readyRoom')).toHaveText('STRECKE WIRD GELADEN …');
    await expect(host.locator('#startRoom')).toBeDisabled();
    releaseAssets();
    await host.locator('#startRoom').click();
    await Promise.all([host, guest].map(async page => {
      await expect(page.locator('#countdown')).toBeVisible();
      await expect(page.locator('#mapTrack')).toHaveText('RIDGE CIRCUIT');
      await expect(page.locator('#standings')).toContainText('Kai');
      await expect(page.locator('#standings li:visible')).toHaveCount(3);
      await expect(page.locator('#countdown')).toBeHidden({ timeout: 25_000 });
      await expect(page.locator('#autoBtn')).toBeHidden();
    }));
    await host.keyboard.down('ArrowUp');
    await expect.poll(async () => Number(await host.locator('#speed').textContent())).toBeGreaterThan(20);
    await host.keyboard.up('ArrowUp');
    await expect(guest.locator('#speed')).toHaveText('000');
    await guest.keyboard.down('ArrowUp');
    await expect.poll(async () => Number(await guest.locator('#speed').textContent())).toBeGreaterThan(20);
    await guest.keyboard.up('ArrowUp');
    await guest.reload();
    await expect(guest.locator('#hud')).toBeVisible({ timeout: 20_000 });
    await expect(guest.locator('#standings li.focused')).toContainText('Kai');
    await expect(guest.locator('#countdown')).toBeHidden();
    await guest.keyboard.press('Escape');
    await expect(guest.locator('#onlinePause')).toBeVisible();
    await expect(guest.locator('#restart')).toBeHidden();
    await guest.locator('#leave').click();
    await guest.locator('#openOnline').click();
    await expect(guest.locator('#onlineBrowser')).toBeVisible();
    await guest.locator('#joinPassword').fill(password);
    await guest.locator('#watchCode').click();
    await expect(guest.locator('#spectateNext')).toBeVisible();
    await expect(guest.locator('#focus')).toContainText('LIVE /');
    const firstView = await guest.locator('#focus').textContent();
    await guest.locator('#spectateNext').click();
    await expect(guest.locator('#focus')).not.toHaveText(firstView ?? 'LIVE /');
    await guest.locator('#chatTitle').click();
    await guest.locator('#sendQuickChat').click();
    await expect(guest.locator('#onlineChat')).toContainText('Viel Glück!');
    await expect(guest.locator('#onlineChat').getByRole('button')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally { await Promise.all([first.close(), second.close()]); }
});

test('zentriert Gastprofil behalten vertikal in der Fahrerzeile', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 620 });
  await page.goto('/');
  await page.locator('#openSettings').click();
  await page.locator('#theme').selectOption('gtk');
  await page.locator('#closeSettings').click();
  await page.locator('#openOnline').click();
  await page.locator('#chooseCreate').click();
  const offset = await page.locator('#rememberGuest').evaluate(checkbox => {
    const row = checkbox.closest('#onlineIdentity');
    if (!row) throw new Error('Gastprofil steht nicht in der Fahrerzeile.');
    const center = (element: Element) => {
      const { top, height } = element.getBoundingClientRect();
      return top + height / 2;
    };
    return Math.abs(center(checkbox) - center(row));
  });
  expect(offset).toBeLessThan(1);
});

test('zeigt Mehrspieler-Extras als tastaturbedienbare Registerkarten ohne horizontales Scrollen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  let withResults = false;
  await page.routeWebSocket('**/race-socket', socket => {
    const server = socket.connectToServer();
    server.onMessage(message => {
      const reply = withResults && typeof message === 'string' ? JSON.parse(message) : undefined;
      if (reply?.type === 'profile') {
        socket.send(JSON.stringify({ ...reply, profile: {
          races: 1, finishes: 1, wins: 1, podiums: 1, best: 59.2, rating: 1516, seconds: 62, metres: 1280, average: 1,
          history: [{ ended: 1_798_000_000_000, ranked: true, place: 1, time: 62, best: 59.2 }],
        } }));
      } else socket.send(message);
    });
  });
  await page.goto('/');
  await page.locator('#openOnline').click();
  await expect(page.locator('#network')).toContainText('Verbunden');
  const tabs = page.getByRole('tablist');
  await expect(tabs.getByRole('tab')).toHaveCount(4);
  const server = tabs.getByRole('tab', { name: 'Server' });
  await expect(server).toHaveAttribute('aria-selected', 'true');
  await server.focus();
  await server.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: 'Chat' })).toBeFocused();
  await expect(page.locator('#onlineChatTab #chatForm')).toBeVisible();
  await page.getByRole('tab', { name: 'Rangliste' }).click();
  await expect(page.locator('#rankLabel')).toContainText('Freie Rennen');
  await expect(page.locator('#onlineChatTab')).toBeHidden();
  await page.getByRole('tab', { name: 'Profil' }).click();
  await expect(page.locator('#profileText')).toContainText('Noch keine Online-Rennen');
  await expect(page.getByRole('table', { name: 'Meine Online-Rennen' })).toBeHidden();
  const fits = () => page.locator('.online-dialog').evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth + 1);
  expect(await fits()).toBe(true);
  withResults = true;
  await page.locator('#loadProfile').click();
  await expect(page.locator('#profileStats')).toContainText('1516');
  await expect(page.getByRole('table', { name: 'Meine Online-Rennen' })).toContainText('Rang');
  await expect(page.locator('#profileText')).toBeHidden();
  expect(await fits()).toBe(true);
  await page.locator('#chooseJoin').click();
  await expect(tabs).toBeHidden();
  await expect(page.locator('#onlineInvite')).toBeVisible();
  expect(await fits()).toBe(true);
  await page.locator('#onlineBack').click();
  await page.locator('#chooseCreate').click();
  await expect(page.locator('#roomTrack')).toHaveValue('nordschleife');
  await expect(page.locator('#roomRanked')).toBeVisible();
  expect(await fits()).toBe(true);
});

test('aktualisiert die Zahl verbundener Gäste nach einem Reload im anderen Browser', async ({ page, browser, baseURL }) => {
  const second = await browser.newContext({ baseURL });
  try {
    const guest = await second.newPage();
    await page.goto('/');
    await page.locator('#openOnline').click();
    await expect(page.locator('#onlineCount')).toContainText('1 online');
    await guest.goto('/');
    await guest.locator('#openOnline').click();
    await expect(page.locator('#onlineCount')).toContainText('2 online');
    await guest.reload();
    await expect(guest.locator('#online')).toBeHidden();
    await expect(page.locator('#onlineCount')).toContainText('1 online');
  } finally { await second.close(); }
});

test('öffnet die Nordschleifen-Rangliste einmal und übernimmt den Online-Kurs unabhängig von der Offline-Wahl', async ({ page }) => {
  const requests: string[] = [];
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    const message = JSON.parse(payload.toString());
    if (message.type === 'ranks') requests.push(message.track);
  }));
  await page.goto('/');
  await page.locator('#track').selectOption('nordschleife');
  await page.locator('#ringRanks').click();
  await expect(page.locator('#rankLabel')).toContainText('Nürburgring Nordschleife · Freie Rennen');
  expect(requests).toEqual(['nordschleife']);
  await page.locator('#rankTrack').evaluate(select => {
    if (!(select instanceof HTMLSelectElement)) throw new Error('Streckenwahl fehlt');
    for (const track of ['pine', 'summit']) {
      select.value = track;
      select.dispatchEvent(new Event('change'));
    }
  });
  await expect(page.locator('#rankLabel')).toContainText('Summit Run · Freie Rennen');
  await expect(page.locator('#notice')).not.toContainText('Abfrage läuft noch');
  await page.locator('#onlineClose').click();
  await page.locator('#track').selectOption('ridge');
  await page.locator('#openOnline').click();
  await expect(page.locator('#network')).toContainText('Verbunden');
  await page.locator('#chooseCreate').click();
  await page.locator('#roomTrack').selectOption('nordschleife');
  await page.locator('#roomPrivate').check();
  await page.locator('#createRules').click();
  await page.locator('#roomBots').fill('1');
  await page.locator('#roomEnvironment').selectOption('Rain');
  await page.locator('#createRoom button[type=submit]').click();
  await expect(page.locator('#onlineTitle')).toHaveText(/Nürburgring Nordschleife .* Regen/);
  await page.locator('#readyRoom').click();
  await page.locator('#startRoom').click();
  await expect(page.locator('#mapTrack')).toHaveText('NÜRBURGRING NORDSCHLEIFE');
  await expect(page.locator('#sectionName')).toHaveText('T13');
  await expect(page.locator('#standings li:visible')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await page.locator('#leave').click();
  await expect(page.locator('#track')).toHaveValue('ridge');
  await page.locator('#track').selectOption('nordschleife');
  await page.locator('#ringRanks').click();
  await expect(page.locator('#onlineRanks')).toBeVisible();
  await expect(page.locator('#rankLabel')).toContainText('Nürburgring Nordschleife');
});

for (const id of ['ridge', 'nordschleife'] as const) test(`spielt ein exportiertes Rennen ohne Verbindung zum Server ab: ${id}`, async ({ page }) => {
  if (id === 'nordschleife')
    await page.addInitScript(() => localStorage.setItem('apex-ridge-v1', JSON.stringify({ settings: {}, track: 'ridge' })));
  await page.goto('/');
  await expect(page.locator('#openReplay')).toBeEnabled();
  await page.context().setOffline(true);
  const track = new Track(id);
  if (id === 'nordschleife') await page.setViewportSize({ width: 320, height: 640 });
  await page.locator('#replayFile').setInputFiles(replayFile(id === 'nordschleife' ? 4 : 2, track));
  await expect(page.locator('#focus')).toHaveText(/^REPLAY \//);
  await expect(page.locator('#mapTrack')).toHaveText(track.name.toUpperCase());
  if (id === 'nordschleife') {
    const map = await page.locator('.map').boundingBox(), controls = await page.locator('#replayControls').boundingBox();
    expect(map!.y + map!.height).toBeLessThan(controls!.y);
    const time = await page.locator('.timing').boundingBox(), actions = await page.locator('.hud-actions').boundingBox();
    expect(time!.y + time!.height).toBeLessThan(actions!.y);
    await page.keyboard.press('KeyT');
    await expect(page.locator('#notice')).toHaveText('Manuelle Kamera');
    const notice = await page.locator('#notice').boundingBox();
    expect(notice!.y + notice!.height).toBeLessThan(map!.y);
    await page.keyboard.press('F3');
    await expect(page.locator('#stats')).toHaveText(/Straße · ([1-9]\d*)\/\1 Gelände/, { timeout: 15_000 });
    await page.keyboard.press('F3');
  }
  await expect(page.locator('#resultsBody')).toContainText('Aufzeichnung', { timeout: 15_000 });
  await expect(page.locator('#again')).toHaveText('REPLAY ERNEUT ABSPIELEN');
});

test('Videoexport begrenzt Uploads und gibt einen abgebrochenen Platz frei', async ({ request, baseURL }) => {
  test.skip(process.env.RACE_TEST_VIDEO !== '1', 'Benötigt lokales FFmpeg (RACE_TEST_VIDEO=1).');
  expect((await request.head(videoEndpoint, { headers: { Origin: 'https://other.invalid' } })).status()).toBe(404);
  expect((await request.post(videoEndpoint, { data: 'no video', headers: { Origin: baseURL! } })).status()).toBe(415);
  const endpoint = new URL(videoEndpoint, baseURL);
  function upload(size: number) {
    return httpRequest(endpoint, { method: 'POST', headers: {
      Origin: endpoint.origin, 'Content-Type': 'video/webm', 'Content-Length': size,
    } });
  }
  const oversized = upload(videoUploadLimit + 1);
  try {
    const status = new Promise<number | undefined>((resolve, reject) => {
      oversized.once('response', response => { response.resume(); resolve(response.statusCode); }).once('error', reject);
    });
    oversized.flushHeaders();
    expect(await status).toBe(413);
  } finally { oversized.destroy(); }

  const partial = upload(10_000);
  const closed = new Promise<void>(resolve => partial.once('close', resolve));
  partial.on('error', error => { if (!partial.destroyed) throw error; });
  try {
    partial.write(Buffer.alloc(16));
    await expect.poll(async () => (await request.head(videoEndpoint)).status()).toBe(409);
  } finally { partial.destroy(); await closed; }
  await expect.poll(async () => (await request.head(videoEndpoint)).status()).toBe(204);
});

test('speichert ein Replay als Web-MP4 mit Spielton und stellt danach die Ansicht wieder her', async ({ page }) => {
  test.skip(process.env.RACE_TEST_VIDEO !== '1', 'Benötigt lokales FFmpeg (RACE_TEST_VIDEO=1).');
  await page.goto('/');
  await page.locator('#openSettings').click();
  await page.locator('#quality').selectOption('Low');
  await page.locator('#theme').selectOption('gtk');
  await page.locator('#closeSettings').click();
  await page.locator('#replayFile').setInputFiles(replayFile(4));
  const exportVideo = page.locator('#exportResultVideo'), status = page.locator('#videoStatus');
  const canvas = page.locator('#world');
  await expect(exportVideo).toBeVisible({ timeout: 20_000 });
  await exportVideo.click();
  await expect(status).toContainText('in Echtzeit');
  await expect(canvas).toHaveAttribute('width', '1920');
  await page.keyboard.press('Escape');
  await expect(status).toHaveText('Videoexport abgebrochen.');
  await expect(canvas).not.toHaveAttribute('width', '1920');
  await page.locator('#videoClose').click();
  await expect(exportVideo).toBeVisible();
  await exportVideo.click();
  await expect(status).toContainText('Gespeichert im Videoordner:', { timeout: 30_000 });
  await expect(canvas).not.toHaveAttribute('width', '1920');
  const downloadEvent = page.waitForEvent('download');
  await page.locator('#videoDownload').click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toMatch(/^rieshape-.*\.mp4$/);
  const file = await download.path();
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { encoding: 'utf8' }));
  expect(probe.streams).toEqual([
    expect.objectContaining({ codec_name: 'h264', width: 1920, height: 1080, pix_fmt: 'yuv420p', avg_frame_rate: '30/1' }),
    expect.objectContaining({ codec_name: 'aac', sample_rate: '48000', channels: 2 }),
  ]);
  expect(Number(probe.format.duration)).toBeGreaterThan(3.5);
  expect(Number(probe.format.duration)).toBeLessThan(4.75);
  const data = readFileSync(file);
  expect(data.indexOf('moov')).toBeGreaterThan(0);
  expect(data.indexOf('moov')).toBeLessThan(data.indexOf('mdat'));
  const frame = execFileSync('ffmpeg', ['-v', 'error', '-ss', '2', '-i', file, '-frames:v', '1',
    '-vf', 'scale=64:36,format=gray', '-f', 'rawvideo', 'pipe:1']);
  expect(frame.filter(pixel => pixel > 40).length).toBeGreaterThan(frame.length / 3);
  const hashes = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-an', '-vf', 'scale=320:180,mpdecimate',
    '-fps_mode', 'passthrough', '-f', 'framemd5', 'pipe:1'], { encoding: 'utf8' });
  expect(hashes.match(/^0,/gm)?.length ?? 0).toBeGreaterThan(40);
  const sound = execFileSync('ffmpeg', ['-v', 'error', '-ss', '2', '-i', file, '-t', '0.25', '-map', '0:a:0', '-f', 's16le', 'pipe:1']);
  const samples = new Int16Array(sound.buffer, sound.byteOffset, sound.length / 2);
  expect(samples.some(sample => Math.abs(sample) > 256)).toBe(true);
  await page.locator('#videoClose').click();
  await expect(page.locator('#resultsBody')).toContainText('Aufzeichnung');
});

test('Videoexport meldet eine zu langsame Aufnahme, statt ein Standbild zu speichern', async ({ page }) => {
  test.skip(process.env.RACE_TEST_VIDEO !== '1', 'Benötigt lokales FFmpeg (RACE_TEST_VIDEO=1).');
  await page.addInitScript(() => {
    const requestFrame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = callback => document.querySelector('#world.video-capture') ?
      window.setTimeout(() => callback(performance.now()), 220) : requestFrame(callback);
  });
  await page.goto('/');
  await page.locator('#replayFile').setInputFiles(replayFile(2));
  await page.locator('#exportResultVideo').click({ timeout: 20_000 });
  await expect(page.locator('#videoStatus')).toContainText('Zu wenige Bilder');
  await expect(page.locator('#videoDownload')).toBeHidden();
  await expect(page.locator('#world')).not.toHaveClass(/video-capture/);
});
