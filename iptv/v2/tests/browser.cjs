const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = 'http://127.0.0.1:8765';
const url = base + '/iptv/v2/';
const out = process.env.EVIDENCE || '../../../iptv-v2-handoff/M6';
fs.mkdirSync(out, { recursive: true });
const appErrors = [],
  requests = [],
  log = [];
const channel = (page, text) => page.locator('.tune').filter({ hasText: text }).first();
const click = async (page, name) => page.getByRole('button', { name, exact: true }).last().click();
const run = async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  console.log('Chromium', browser.version());
  const profile = async (lists = ['catalogue'], width = 1440, height = 900) => {
    const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
    const initial = lists.map((name, i) => ({
      id: ['CA', 'Sports', 'UK', 'US'][i],
      namespace: 'test',
      label: ['Canada', 'Sports', 'UK', 'USA'][i],
      builtin: true,
      remember: true,
      enabled: true,
      url: base + '/fixtures/' + name + '.m3u',
    }));
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror', (error) => {
      appErrors.push(error.message);
      console.log('PAGE ERROR', error.message);
    });
    page.on('console', (msg) => {
      if (msg.type() !== 'error' || !msg.text().startsWith('Failed to load resource'))
        log.push(msg.text());
    });
    page.on('request', (r) => requests.push({ url: r.url(), method: r.method() }));
    await page.route('**/*', (route) => {
      const req = route.request().url();
      if (req === url + 'src/config.js')
        return route.fulfill({
          contentType: 'text/javascript',
          body: 'export const initial=' + JSON.stringify(initial) + '; export const metadata=null;',
        });
      if (req.startsWith(base + '/')) return route.continue();
      return route.abort();
    });
    return page;
  };
  const open = async (page) => {
    await page.goto(url);
    await page.locator('.tune').first().waitFor();
  };
  const stored = (page) =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          const req = indexedDB.open('toasted.iptv.v2');
          req.onsuccess = () => {
            const db = req.result,
              all = db.transaction('library').objectStore('library').getAll();
            all.onsuccess = () => {
              db.close();
              resolve(JSON.stringify(all.result));
            };
          };
        }),
    );
  const add = async (page, label, path, remember) => {
    await click(page, 'Add playlist');
    await page.getByLabel('Playlist name').fill(label);
    await page.getByLabel('HTTPS URL').fill(base + '/fixtures/' + path);
    await click(page, 'Preview');
    await page.locator('#actions .primary', { hasText: 'Add playlist' }).waitFor();
    if (remember) await page.getByLabel('Remember on this browser').check();
    else if (await page.getByLabel('Remember on this browser').count())
      assert.equal(await page.getByLabel('Remember on this browser').isChecked(), false);
    await click(page, 'Add playlist');
  };
  try {
    const p = await profile();
    await open(p);
    assert.equal(await p.locator('#count').innerText(), '8 stations · 9 streams');
    for (const name of ['Metro News, Toronto', 'Independent']) await click(p, 'Add favourite · ' + name);
    await p.route('**/fixtures/catalogue.m3u', (r) =>
      r.continue({ url: base + '/fixtures/reordered.m3u' }),
    );
    await click(p, 'Refresh playlists');
    await p.locator('#refresh:enabled').waitFor();
    await p.reload();
    await click(p, 'Favourites');
    assert.deepEqual(await p.locator('.tune strong').allTextContents(), [
      'Metro News, Toronto',
      'Independent',
    ]);
    await click(p, 'Filters');
    await p.getByLabel('News', { exact: true }).check();
    await p.getByLabel('English', { exact: true }).check();
    await click(p, 'Show 1 channel');
    assert.deepEqual(await p.locator('.tune strong').allTextContents(), ['Metro News, Toronto']);
    await p.locator('#search').fill('none here');
    await p.locator('#empty').waitFor();
    await p.locator('#empty button').first().click();
    assert.equal(await p.locator('.tune').count(), 8);
    await p.unroute('**/fixtures/catalogue.m3u');
    await click(p, 'Refresh playlists');
    await p.locator('#refresh:enabled').waitFor();
    const old = encodeURIComponent(JSON.stringify(['CA_0', 'CA_2', 'Custom_0', 'CA_99999']));
    await p.context().addCookies([{ name: 'favorites', value: old, url: base }]);
    for (let i = 0; i < 2; i++) {
      await click(p, 'Settings');
      await click(p, 'Review old favourites');
      await p.getByText(/CA_0 · Metro News/).waitFor();
      await p.getByLabel(/CA_2 · Arena East/).check();
      await click(p, 'Add selected');
    }
    await click(p, 'Favourites');
    assert.equal(await p.locator('.tune').count(), 3);
    assert.equal((await p.context().cookies())[0].value, old);
    await add(p, 'Saved', 'catalogue.m3u', true);
    await click(p, 'Add favourite · Café Focus');
    await click(p, 'Sources');
    await click(p, 'Rename');
    await p.getByLabel('Playlist name').fill('Renamed');
    await click(p, 'Save');
    await click(p, 'Close');
    await add(p, 'Transient', 'rejects.m3u', false);
    await p.getByText('A <b>literal</b> & B', { exact: true }).first().waitFor();
    assert.equal(await p.locator('#list b').count(), 0);
    await p.reload();
    await p.locator('.tune').first().waitFor();
    assert.doesNotMatch(await stored(p), /Transient/);
    assert.doesNotMatch(await p.locator('#source').innerText(), /Transient/);
    await p.locator('#source').selectOption({ label: 'Renamed' });
    await click(p, 'Favourites');
    assert.deepEqual(await p.locator('.tune strong').allTextContents(), ['Café Focus']);
    await click(p, 'Add playlist');
    await p.getByLabel('Playlist name').fill('File example');
    await p.locator('input[type=file]').setInputFiles({
      name: 'local.m3u',
      mimeType: 'text/plain',
      buffer: Buffer.from('#EXTM3U\n#EXTINF:-1,From file\n' + base + '/fixtures/media/demo.m3u8'),
    });
    await click(p, 'Preview');
    await p.getByText('From file', { exact: true }).waitFor();
    await click(p, 'Add playlist');
    await channel(p, 'From file').waitFor();
    console.log(
      'PASS D01 D02 D04 D06 D07 D08 · browser filters, reload, reorder, migration, import, rename, literal markup',
    );
    await p.context().close();
    const mixed = await profile(['catalogue', 'slow', 'down', 'invalid']);
    await open(mixed);
    assert.ok(await mixed.locator('#refresh').isDisabled());
    await mixed.locator('#refresh:enabled').waitFor();
    await mixed.locator('#updated.error').waitFor();
    await mixed.route('**/fixtures/catalogue.m3u', (r) => r.abort());
    await click(mixed, 'Refresh playlists');
    await mixed.locator('#refresh:enabled').waitFor();
    assert.equal(await mixed.locator('.tune').count(), 8);
    await click(mixed, 'Sources');
    await mixed.getByText(/Stale/).first().waitFor();
    await mixed.context().close();
    const failed = await profile(['down', 'invalid']);
    await failed.addInitScript(() =>
      Object.defineProperty(window, 'indexedDB', {
        get() {
          throw Error('denied');
        },
      }),
    );
    await failed.goto(url);
    await failed.locator('#warning').waitFor();
    await failed.getByText('Retry', { exact: true }).waitFor();
    await failed.locator('#empty').getByText('Add playlist').waitFor();
    await add(failed, 'Temporary', 'catalogue.m3u', false);
    assert.equal(await failed.locator('.tune').count(), 8);
    await failed.context().close();
    assert.deepEqual(appErrors, []);
    assert.ok(!requests.some((r) => r.method === 'HEAD' || r.url.includes('/media/')));
    console.log(
      'PASS D05 D08 · independent loads and stale recovery, blocked storage, failed first start, no probes',
    );
    // Playback cases
    const phase = async (page, state) =>
      page.waitForFunction((s) => document.querySelector('#phase').textContent === s, state);
    const playing = async (page) => {
      await phase(page, 'Playing');
      await page.waitForFunction(() => document.querySelector('video').currentTime > 0.4);
      const [w, h] = await page.locator('video').evaluate((v) => [v.videoWidth, v.videoHeight]);
      assert.deepEqual([w, h], [320, 180]);
    };
    const page = await profile();
    await open(page);
    await page.evaluate(() => {
      window.stats = { active: 0, peak: 0 };
      const original = Hls.prototype.attachMedia,
        destroy = Hls.prototype.destroy;
      Hls.prototype.attachMedia = function (...args) {
        stats.peak = Math.max(stats.peak, ++stats.active);
        return original.apply(this, args);
      };
      Hls.prototype.destroy = function (...args) {
        stats.active--;
        return destroy.apply(this, args);
      };
    });
    await channel(page, 'Metro').click();
    await playing(page);
    await click(page, 'Stream info');
    await page.getByText('320 × 180').waitFor();
    await page.getByText('720p', { exact: true }).waitFor();
    await click(page, 'Close');
    await page.locator('#play').click();
    await phase(page, 'Paused');
    await page.locator('#play').click();
    await playing(page);
    await channel(page, 'Arena East').click();
    await playing(page);
    assert.ok(requests.some((r) => r.url.includes('/media/master.m3u8')));
    await page.waitForFunction(() => document.querySelector('#phase').textContent === 'Ended', null, {
      timeout: 18000,
    });
    assert.equal(await page.evaluate(() => stats.active), 0);
    console.log(
      'PASS P01 · direct and master HLS, 320 × 180 advancing playback, pause/resume, finite end',
    );
    await channel(page, 'Manifest Missing').click();
    await phase(page, 'Failed');
    await page.getByText('Playlist unavailable (HTTP 404).').waitFor();
    await click(page, 'Return');
    await playing(page);
    assert.equal(await page.locator('#title').innerText(), 'Arena East');
    await channel(page, 'Try Another Feed').click();
    await phase(page, 'Failed');
    await page.getByText('Media segment unavailable (HTTP 404).').waitFor();
    await page.screenshot({ path: out + '/recovery.png' });
    await click(page, 'Recent');
    assert.deepEqual(await page.locator('.tune strong').allTextContents(), [
      'Arena East',
      'Metro News, Toronto',
    ]);
    await click(page, 'Another feed');
    await playing(page);
    await click(page, 'Previous station');
    await playing(page);
    assert.equal(await page.locator('#title').innerText(), 'Arena East');
    await click(page, 'Previous station');
    await playing(page);
    assert.equal(await page.locator('#title').innerText(), 'Try Another Feed');
    console.log('PASS P03 · missing manifest, missing segment, alternative, return, previous toggle');
    await click(page, 'All');
    await channel(page, 'Metro').click();
    await playing(page);
    const start = await page.locator('video').evaluate((v) => v.currentTime);
    await page.locator('#search').fill('Nord');
    await page.locator('.tune').filter({ hasText: 'Metro' }).waitFor({ state: 'detached' });
    await click(page, 'Add favourite · Nouvelles du Nord');
    await click(page, 'Favourites');
    await click(page, 'Filters');
    await click(page, 'Close');
    await page.setViewportSize({ width: 360, height: 800 });
    await page.setViewportSize({ width: 800, height: 360 });
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.ok((await page.locator('video').evaluate((v) => v.currentTime)) > start);
    assert.equal(await page.evaluate(() => stats.active), 1);
    await page.route('**/fixtures/catalogue.m3u', (r) => r.abort());
    await click(page, 'Refresh playlists');
    await page.locator('#updated.error').waitFor();
    assert.equal(await page.evaluate(() => stats.active), 1);
    assert.equal(await page.locator('#phase').innerText(), 'Playing');
    await page.unroute('**/fixtures/catalogue.m3u');
    await page.reload();
    await phase(page, 'Ready');
    assert.equal(await page.locator('#title').innerText(), 'Metro News, Toronto');
    assert.ok(await page.locator('video').evaluate((v) => v.paused && !v.src));
    await click(page, 'Settings');
    await click(page, 'Clear history');
    await page.getByLabel('Remember recent stations').uncheck();
    await click(page, 'Close');
    await click(page, 'All');
    await channel(page, 'Arena East').click();
    await playing(page);
    await click(page, 'Recent');
    await page.locator('#empty').waitFor();
    assert.equal(await page.locator('.tune').count(), 0);
    await click(page, 'Settings');
    await page.getByLabel('Remember recent stations').check();
    await click(page, 'Close');
    await page.locator('#stop').click();
    await phase(page, 'Stopped');
    console.log('PASS P05 · browse while playing, rotate, last selection, clear and disable');
    await page.context().close();
    const rapid = await profile();
    await open(rapid);
    await rapid.evaluate(() => {
      window.counts = { active: 0, max: 0 };
      const attach = Hls.prototype.attachMedia,
        destroy = Hls.prototype.destroy;
      Hls.prototype.attachMedia = function (...args) {
        counts.max = Math.max(++counts.active, counts.max);
        return attach.apply(this, args);
      };
      Hls.prototype.destroy = function (...args) {
        counts.active--;
        return destroy.apply(this, args);
      };
    });
    await rapid.evaluate(async () => {
      for (let i = 0; i < 30; i++) {
        const buttons = [...document.querySelectorAll('.tune')];
        buttons.find((b) => b.textContent.includes(i % 2 ? 'Metro' : 'Arena East')).click();
        await new Promise((resolve) => setTimeout(resolve, 18));
      }
    });
    await playing(rapid);
    assert.equal(await rapid.locator('#title').innerText(), 'Metro News, Toronto');
    assert.equal(await rapid.locator('video').count(), 1);
    await rapid.locator('#stop').click();
    assert.deepEqual(await rapid.evaluate(() => counts), { active: 0, max: 1 });
    const count = requests.length;
    await rapid.waitForTimeout(1200);
    assert.equal(requests.length, count);
    await rapid.context().close();
    console.log('PASS P02 · 30 real HLS engine switches, peak one, no activity after Stop');
    const phone = await profile(['catalogue'], 360, 800);
    await open(phone);
    for (const [width, height, file] of [
      [360, 800, 'phone'],
      [1440, 900, 'desktop'],
    ]) {
      await phone.setViewportSize({ width, height });
      await phone.evaluate(() => document.fonts.ready);
      await phone.waitForTimeout(200);
      assert.ok(await phone.evaluate(() => document.body.scrollWidth <= innerWidth));
      for (const control of [
        '#search',
        '#filters',
        '#bigPlay',
        '#info',
        '#full',
        '#add',
        '#stop',
        '.tune',
      ]) {
        const box = await phone.locator(control).first().boundingBox();
        assert.ok(
          box &&
            box.x >= 0 &&
            box.x + box.width <= width + 1 &&
            box.y >= 0 &&
            box.y + box.height <= height,
          control,
        );
      }
      await phone.screenshot({ path: out + '/' + file + '.png' });
      await phone.keyboard.press('Tab');
      assert.ok(
        await phone.evaluate(() => getComputedStyle(document.activeElement).outlineStyle === 'solid'),
      );
      await phone.locator('#filters').click();
      await phone.keyboard.press('Escape');
      await phone.waitForFunction(() => document.activeElement.id === 'filters');
      await phone.evaluate(() => document.activeElement.blur());
    }
    await phone.evaluate(() => {
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        HTMLMediaElement.prototype.play = play;
        return Promise.reject(new DOMException('blocked', 'NotAllowedError'));
      };
    });
    await channel(phone, 'Metro').click();
    await phase(phone, 'Press play');
    await phone.locator('#bigPlay').click();
    await playing(phone);
    await phone.locator('video').evaluate((v) => {
      v.dispatchEvent(new Event('waiting'));
      v.addEventListener('timeupdate', (e) => e.stopImmediatePropagation(), true);
    });
    await phase(phone, 'Buffering');
    await phone.locator('#stop').click();
    await phase(phone, 'Stopped');
    await phone.context().close();
    console.log('PASS P06 · real viewport and focus, injected autoplay rejection and waiting');
    const privatePage = await profile();
    await open(privatePage);
    await add(privatePage, 'PrivateLabelXYZ', 'media/demo.m3u8?token=DummyMarker123', false);
    await privatePage.locator('.tune').first().click();
    await playing(privatePage);
    await privatePage.locator('#favourite').click();
    await click(privatePage, 'Stream info');
    const sensitive = /PrivateLabelXYZ|DummyMarker123/;
    assert.doesNotMatch(await privatePage.locator('dialog').innerText(), sensitive);
    const noSecrets = async (button) => {
      const file = privatePage.waitForEvent('download');
      await click(privatePage, button);
      assert.doesNotMatch(fs.readFileSync(await (await file).path(), 'utf8'), sensitive);
    };
    await noSecrets('Save diagnostics');
    await click(privatePage, 'Close');
    await click(privatePage, 'Settings');
    await click(privatePage, 'Backup and restore');
    await privatePage.getByLabel('Include saved public playlist addresses').check();
    await noSecrets('Download backup');
    await click(privatePage, 'Close');
    assert.doesNotMatch(await stored(privatePage), sensitive);
    assert.doesNotMatch(log.join(' '), sensitive);
    assert.equal(privatePage.url(), url);
    await privatePage.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide')));
    assert.ok(await privatePage.locator('video').evaluate((v) => !v.src && v.paused));
    await privatePage.reload();
    await privatePage.locator('.tune').first().waitFor();
    assert.doesNotMatch(await privatePage.locator('body').innerText(), sensitive);
    await privatePage.evaluate(() => localStorage.setItem('sibling', 'unchanged'));
    await click(privatePage, 'Settings');
    await click(privatePage, 'Reset v2 data');
    await Promise.all([privatePage.waitForEvent('load'), click(privatePage, 'Reset v2 data')]);
    assert.equal(await privatePage.evaluate(() => localStorage.getItem('sibling')), 'unchanged');
    await privatePage.context().close();
    const bad = await profile();
    await open(bad);
    await add(bad, 'PrivateLabelXYZ', 'catalogue.m3u?token=DummyMarker123', false);
    await channel(bad, 'Manifest Missing').click();
    await phase(bad, 'Failed');
    assert.doesNotMatch(await bad.locator('#message').innerText(), sensitive);
    await click(bad, 'Stream info');
    assert.doesNotMatch(await bad.locator('dialog').innerText(), sensitive);
    assert.doesNotMatch(await stored(bad), sensitive);
    assert.doesNotMatch(log.join(' '), sensitive);
    assert.deepEqual(appErrors, []);
    assert.ok(!requests.some((r) => r.method === 'HEAD' || !r.url.startsWith(base + '/')));
    console.log(
      'PASS P07 · private label/query excluded from diagnostics, app logs and IndexedDB, pagehide releases media, scoped reset',
    );
  } finally {
    await browser.close();
  }
};
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
