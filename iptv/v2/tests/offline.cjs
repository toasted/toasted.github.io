const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.webmanifest': 'application/manifest+json',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.ts': 'video/mp2t',
  '.m3u8': 'application/vnd.apple.mpegurl',
};
let version = 1,
  origin,
  rollback = false;
const original = fs.readFileSync('sw.js', 'utf8');
const fixtures = process.env.FIXTURES || '../../../iptv-v2-handoff/fixtures';
const server = http.createServer((req, res) => {
  const url = new URL(req.url, origin);
  const route = decodeURIComponent(url.pathname);
  const file = route.endsWith('/') ? route + 'index.html' : route;
  if (
    route.includes('..') ||
    route.includes('\\') ||
    !/^\/(iptv\/v2\/|fixtures\/|iptv\/index.html$|pt2.html$)/.test(file)
  ) {
    res.writeHead(404);
    res.end();
    return;
  }
  const location =
    rollback && process.env.M2_ROOT && file.startsWith('/iptv/v2/') && !file.endsWith('/sw.js')
      ? path.join(process.env.M2_ROOT, file)
      : file.startsWith('/fixtures/')
        ? path.join(fixtures, file.slice(10))
        : path.join('../..', file);
  if (!fs.existsSync(location) || !fs.statSync(location).isFile()) {
    res.writeHead(404);
    res.end();
    return;
  }
  let data = fs.readFileSync(location);
  if (file.endsWith('/sw.js'))
    data = rollback
      ? fs.readFileSync('tests/cleanup-worker.js')
      : original.replace(/(const CACHE\s*=.*?)(['"])rc[.0-9]+['"]/, "$1'rc-test" + version + "'");
  if (file.endsWith('/src/config.js'))
    data =
      'export const metadata=null;export const initial=[{builtin:true,id:"CA",label:"Canada",enabled:true,remember:true,namespace:"test",url:"' +
      origin +
      '/fixtures/catalogue.m3u"}]';
  res.writeHead(200, {
    'Content-Type': mime[path.extname(file)] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  res.end(data);
});
async function main() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = 'http://127.0.0.1:' + server.address().port;
  const url = origin + '/iptv/v2/';
  const isolated = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'iptv-v2-chromium-'));
  const home = path.resolve(isolated);
  const c = await chromium.launchPersistentContext(path.join(home, 'profile'), {
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    // Exercise the full desktop browser with a virtual display on Linux.
    ...(process.env.VIRTUAL_DISPLAY ? { headless: false, args: ['--ozone-platform=headless'] } : {}),
    env: {
      ...process.env,
      HOME: home,
      XDG_CONFIG_HOME: path.join(home, 'config'),
      XDG_DATA_HOME: path.join(home, 'data'),
      XDG_CACHE_HOME: path.join(home, 'cache'),
    },
  });

  const p = await c.newPage();
  c.setDefaultTimeout(12000);
  p.on('pageerror', (e) => console.log('App error', e.message));
  p.on('console', (e) => {
    if (e.type() === 'error' && !e.text().includes('Failed to load resource'))
      console.log(e.text().slice(0, 160));
  });
  const click = (name) => p.getByRole('button', { name, exact: true }).last().click();
  p.setDefaultTimeout(9000);
  try {
    await p.goto(url);
    await p.locator('.tune').first().waitFor();
    await p.waitForFunction(() => !!navigator.serviceWorker.controller);
    assert.equal(await p.evaluate(async () => (await navigator.serviceWorker.ready).scope), url);
    const cdp = await c.newCDPSession(p);
    const manifest = await cdp.send('Page.getAppManifest');
    assert.equal(manifest.url, url + 'manifest.webmanifest');
    assert.equal(manifest.errors.length, 0);
    const icons = await p.evaluate(async () => {
      const manifest = await (await fetch('./manifest.webmanifest')).json();
      return await Promise.all(
        manifest.icons.map(async (icon) => {
          const image = new Image();
          image.src = icon.src;
          await image.decode();
          return [icon.purpose, image.naturalWidth, image.naturalHeight];
        }),
      );
    });
    assert.deepEqual(icons, [
      ['any', 192, 192],
      ['any', 512, 512],
      ['maskable', 512, 512],
    ]);
    const criteria = await cdp.send('Page.getInstallabilityErrors');
    console.log('Installability findings', criteria.installabilityErrors);
    assert.deepEqual(criteria.installabilityErrors, []);
    {
      const session = cdp;
      let installed = false;
      try {
        await session.send('PWA.install', { manifestId: url });
        installed = true;
        console.log('PASS Chromium installed the local PWA in the isolated profile');
      } catch (e) {
        console.log('OS install unverified', e.message.slice(0, 150));
      } finally {
        if (installed) await session.send('PWA.uninstall', { manifestId: url });
      }
    }
    await p.evaluate(async () => {
      await caches.open('sibling-cache');
      localStorage.setItem('sibling', 'keep');
      document.cookie = 'sibling=keep; path=/';
    });
    await click('Add favourite · Arena East');
    const shell = () =>
      p.evaluate(async () => {
        const name = (await caches.keys()).find((x) => x.startsWith('toasted.iptv.v2.shell-'));
        return name ? (await (await caches.open(name)).keys()).map((r) => r.url) : [];
      });
    const before = await shell();
    assert.ok(before.includes(url));
    assert.equal(before.length, 38);
    for (const name of ['health', 'health-ui', 'scanner'])
      assert.ok(before.includes(url + 'src/' + name + '.js'));
    assert.ok(before.includes(url + 'src/guide-sources.js'));
    assert.ok(
      before.includes(url + 'src/collections.js') && before.includes(url + 'src/source-browser.js'),
    );
    assert.equal(before.length, new Set(before).size);
    await p.evaluate(async () => {
      await fetch('./styles.css?test=1');
      await fetch('./index.html', { headers: { Range: 'bytes=0-7' } });
      await fetch('/fixtures/guide.xml');
    });
    await c.setOffline(true);
    await p.reload();
    await p.locator('.tune').first().waitFor();
    assert.equal(await p.locator('.tune').count(), 8);
    assert.equal(await p.locator('.star[aria-pressed=true]').count(), 1);
    await click('Sources');
    await click('Source library');
    assert.equal(await p.locator('.collection').count(), 7);
    await click('Close');
    await c.setOffline(false);
    await p.locator('.tune').filter({ hasText: 'Metro' }).click();
    await p.getByText('Playing', { exact: true }).waitFor();
    const start = await p.locator('video').evaluate((v) => v.currentTime);
    assert.deepEqual(await shell(), before);
    assert.ok(
      before.every(
        (u) => u.startsWith(url) && !u.includes('?') && !u.includes('tests/') && !u.endsWith('.m3u8'),
      ),
    );
    version++;
    await p.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) throw Error('No active registration');
      await registration.update();
    });
    await p.locator('#update').waitFor();
    await p.waitForTimeout(500);
    assert.ok((await p.locator('video').evaluate((v) => v.currentTime)) > start);
    await click('Update available');
    await click('Later');
    await click('Update available');
    await Promise.all([p.waitForEvent('load'), click('Update and reload')]);
    await p.locator('.tune').first().waitFor();
    assert.ok((await p.evaluate(() => caches.keys())).some((n) => n.endsWith('test2')));
    console.log(
      'PASS R02 · actual worker installation, offline reload, restricted shell, update during playback and explicit activation',
      before.length,
    );
    for (const route of ['/iptv/', '/pt2.html']) {
      const sibling = await c.newPage();
      await sibling.route('**/*', (r) =>
        r
          .request()
          .url()
          .startsWith(origin + '/')
          ? r.continue()
          : r.abort(),
      );
      assert.equal((await sibling.goto(origin + route)).status(), 200);
      assert.equal(await sibling.evaluate(() => navigator.serviceWorker.controller), null);
      if (route === '/iptv/') assert.equal(await sibling.locator('#video-player').count(), 1);
      await sibling.close();
    }
    console.log('Verified sibling scope');
    await click('Settings');
    await click('Installation and offline files');
    await click('Remove offline files');
    await p.getByText(/Offline files removed/).waitFor();
    // Fetch from the old client after unregister. It must not recreate the deleted cache.
    await p.evaluate(() => fetch('./styles.css'));
    assert.deepEqual(await shell(), []);
    assert.equal(
      await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length),
      0,
    );
    await click('Enable offline files');
    await p.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.active);
    await click('Close');
    await click('Settings');
    await click('Reset v2 data');
    await Promise.all([p.waitForEvent('load'), click('Reset v2 data')]);
    await p.locator('.tune').first().waitFor();
    assert.ok(
      await p.evaluate(
        async () =>
          document.cookie.includes('sibling=keep') &&
          localStorage.getItem('sibling') === 'keep' &&
          (await caches.has('sibling-cache')),
      ),
    );
    assert.equal(await p.locator('.star[aria-pressed=true]').count(), 0);
    await p.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.active);
    console.log('Verified reset');
    // Release the client controlled by the removed worker. Start the rollback
    // from a clean navigation with an activated, registered M6 worker.
    await p.goto('about:blank');
    await p.goto(url);
    await p.locator('.tune').first().waitFor();
    await p.waitForFunction(async () => {
      const current = await navigator.serviceWorker.getRegistration();
      return (
        current?.active?.state === 'activated' && current.active === navigator.serviceWorker.controller
      );
    });
    assert.deepEqual(await shell(), before);
    rollback = true;
    await p.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) throw Error('No active registration');
      await registration.update();
    });
    await p.waitForFunction(
      async () =>
        !(await navigator.serviceWorker.getRegistration()) &&
        !(await caches.keys()).some((name) => name.startsWith('toasted.iptv.v2.shell-')),
    );
    assert.ok(await p.evaluate(() => caches.has('sibling-cache')));
    if (process.env.M2_ROOT) {
      console.log('Cleanup worker unregistered');
      await p.close();
      const restored = await c.newPage();
      restored.setDefaultTimeout(8000);
      await restored.goto(url);
      await restored.locator('.tune').first().waitFor();
      assert.equal(await restored.locator('#guide').count(), 0);
      assert.ok(await restored.evaluate(() => !navigator.serviceWorker.controller));
      await restored.locator('.tune').filter({ hasText: 'Metro' }).click();
      await restored.getByText('Playing', { exact: true }).waitFor();
      console.log('PASS M2 rollback with real HLS playback');
    }
    console.log(
      'PASS R03 R04 · original and sibling outside scope, reset, reinstallation and cleanup rollback',
    );
  } finally {
    await c.close();
    fs.rmSync(isolated, { recursive: true, force: true, maxRetries: 3 });
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => server.close());
