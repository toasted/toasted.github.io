const { gzipSync } = require('node:zlib');
require('./harness.cjs')(async ({ profile, root, app, click, assert, out, fs }) => {
  const xml = fs.readFileSync(
    (process.env.FIXTURES || '../../../iptv-v2-handoff/fixtures') + '/guide.xml',
  );
  const open = async (p) => {
    await p.clock.setFixedTime(new Date('2026-11-01T06:00:00Z'));
    await p.goto(app);
    await p.locator('.tune').first().waitFor();
    await click(p, 'TV guide');
  };
  const save = async (p) => {
    await p.getByLabel('Remember this public guide').check();
    await click(p, 'Use guide');
  };
  const desktop = () => profile('catalogue', { viewport: { width: 1366, height: 768 } });
  {
    const p = await desktop();
    await p.addInitScript(() => {
      window.Worker = class {
        constructor() {
          throw new DOMException('Worker blocked', 'SecurityError');
        }
      };
    });
    const feeds = [
      ['https://epg.pw/xmltv/epg_CA.xml.gz', '470853', 'CBC Toronto HD'],
      ['https://i.mjh.nz/PlutoTV/ca.xml.gz', '123456789abc123456789abc', 'Local fixture'],
    ];
    let refill;
    const waiting = new Promise((resolve) => {
      refill = resolve;
    });
    let loads = 0;
    await p.route(root + '/fixtures/catalogue.m3u', async (r) => {
      // The temporary entry must be refilled after the saved subset opens.
      if (++loads > 1) await waiting;
      await r.fulfill({
        body: '#EXTM3U\n#EXTINF:-1 tvg-id="CBCTelevision.ca@CBLTDT",CBC Toronto\nmedia/demo.m3u8\n#EXTINF:-1,Session feed\nmedia/demo.m3u8?temporary=1',
      });
    });
    const requested = [];
    let hold = true,
      release;
    for (const [url, id, name] of feeds) {
      await p.route(url, async (r) => {
        requested.push(id);
        if (hold) await new Promise((resolve) => (release = resolve));
        const body =
          '<tv><channel id="' +
          id +
          '"><display-name>' +
          name +
          '</display-name></channel><programme channel="' +
          id +
          '" start="20261101053000 +0000" stop="20261101070000 +0000"><title>Morning show</title></programme></tv>';
        await r
          .fulfill({ body: gzipSync(body), headers: { 'Access-Control-Allow-Origin': '*' } })
          .catch(() => {});
      });
    }
    await open(p);
    const started = p.waitForRequest(feeds[0][0]);
    await click(p, 'Preview guide');
    await started;
    await click(p, 'Cancel');
    hold = false;
    release();
    await p.getByLabel('Canada', { exact: true }).waitFor();
    await click(p, 'Preview guide');
    await p.locator('.guide-coverage').waitFor();
    assert.deepEqual(requested, ['470853', '470853', feeds[1][1]]);
    assert.deepEqual(await p.locator('.guide-coverage strong').allTextContents(), ['1', '1', '2']);
    await save(p);
    await p.getByText(/Saved on this browser/).waitFor();
    await p.locator('.airing').first().waitFor();
    await p.reload();
    await p.locator('.tune').first().waitFor();
    await click(p, 'TV guide');
    await p.getByText(/Saved on this browser/).waitFor();
    await p.getByText(/1 of 1 channels matched/).waitFor();
    refill();
    await p.getByText(/1 of 2 channels matched/).waitFor();
    assert.equal(requested.length, 3);
    await click(p, 'Guide settings');
    await click(p, 'Refresh guide');
    await p.getByText(/Updated .*Saved on this browser/).waitFor();
    assert.equal(requested.length, 5);
    assert.equal(await p.locator('.airing').count(), 1);
    console.log(
      'PASS desktop · blocked worker constructor, regional gzip, cancellation, save, reload without download and refresh',
    );
    await p.close();
  }
  {
    const p = await desktop();
    let scripts = 0;
    await p.route(app + 'src/guide-worker.js', (r) => {
      scripts++;
      return r.fulfill({ status: 403, body: 'Blocked' });
    });
    await open(p);
    await p.getByLabel('Guide URL').fill(root + '/fixtures/guide.xml');
    await click(p, 'Preview guide');
    await p.getByText(/3 of 8 channels matched/).waitFor();
    assert.equal(scripts, 1);
    await save(p);
    await p.getByText(/Saved on this browser/).waitFor();
    assert.equal(await p.locator('.airing').count(), 2);
    await p.screenshot({ path: out + '/after.png' });
    await click(p, 'Guide settings');
    await click(p, 'Replace guide');
    const file = p.locator('input[type=file]');
    await file.setInputFiles({ name: 'bad.xml', mimeType: 'text/xml', buffer: Buffer.from('<html/>') });
    await click(p, 'Preview guide');
    await p.getByText(/Expected an XMLTV document/).waitFor();
    await click(p, 'Close');
    await click(p, 'TV guide');
    assert.equal(await p.locator('.airing').count(), 2);
    assert.equal(scripts, 1);
    console.log(
      'PASS desktop · rejected worker script, custom XMLTV, failed replacement preserves prior guide',
    );
    await p.close();
  }
  {
    const p = await desktop();
    await p.addInitScript(() => {
      Object.defineProperty(window, 'Worker', { value: undefined });
      Object.defineProperty(window, 'indexedDB', {
        get() {
          throw Error('Storage blocked');
        },
      });
    });
    await open(p);
    await p
      .locator('input[type=file]')
      .setInputFiles({ name: 'guide.xml.gz', mimeType: 'application/gzip', buffer: gzipSync(xml) });
    await click(p, 'Preview guide');
    await save(p);
    await p.getByText(/Could not save on this browser. Session only/).waitFor();
    assert.equal(await p.locator('.airing').count(), 2);
    console.log(
      'PASS desktop · missing Worker, local gzip import and truthful session-only status with storage denied',
    );
    await p.close();
  }
});
