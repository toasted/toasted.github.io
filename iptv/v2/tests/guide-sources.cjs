const { gzipSync } = require('node:zlib');
require('./harness.cjs')(async ({ profile, root, app, assert, fs }) => {
  const p = await profile('catalogue', { touch: true, viewport: { width: 360, height: 800 } });
  await p.clock.setFixedTime(new Date('2026-11-01T06:00:00Z'));
  const pluto = '123456789abc123456789abc';
  const feeds = {
    'https://epg.pw/xmltv/epg_CA.xml.gz': ['470853', 'CBC Toronto HD'],
    'https://i.mjh.nz/PlutoTV/ca.xml.gz': [pluto, 'Northern Classics'],
    'https://i.mjh.nz/PBS/all.xml.gz': ['KQED', 'KQEDDT'],
    'https://i.mjh.nz/PlutoTV/us.xml.gz': ['111111111111111111111111', 'Movies USA'],
  };
  const records = fs.readFileSync(
    (process.env.FIXTURES || '../../../iptv-v2-handoff/fixtures') + '/catalogue.m3u',
    'utf8',
  );
  await p.route(root + '/fixtures/catalogue.m3u', (r) =>
    r.fulfill({
      body:
        records +
        '\n' +
        ['CBCTelevision.ca@CBLTDT', 'CBCTelevision.ca@CBMTDT', 'PBS.us@KQED', 'Test.ca@CA']
          .map(
            (key, i) =>
              '#EXTINF:-1 tvg-id="' +
              key +
              '",Station ' +
              i +
              '\n' +
              (i === 3
                ? 'https://jmp2.uk/plu-' + pluto + '.m3u8'
                : 'https://example.org/' + i + '.m3u8'),
          )
          .join('\n'),
    }),
  );
  const requests = [];
  let mode = 'ok',
    release;
  for (const [url, [id, name]] of Object.entries(feeds)) {
    await p.route(url, async (r) => {
      requests.push(url);
      if (mode === 'hold') await new Promise((resolve) => (release = resolve));
      const fail = mode === 'offline' || (mode === 'partial' && id === '470853');
      const xml =
        '<tv><channel id="' +
        id +
        '"><display-name>' +
        name +
        '</display-name></channel><programme channel="' +
        id +
        '" start="20261101050000 +0000" stop="20261101070000 +0000"><title>' +
        name +
        ' ' +
        mode +
        '</title></programme></tv>';
      await r
        .fulfill({
          status: fail ? 503 : 200,
          body: gzipSync(xml),
          headers: { 'Access-Control-Allow-Origin': '*' },
        })
        .catch(() => {});
    });
  }
  const tap = (name) => p.getByRole('button', { name, exact: true }).last().tap();
  const box = (name) => p.getByRole('checkbox', { name, exact: true });
  const fit = async () =>
    assert.ok(
      await p
        .locator('dialog')
        .evaluate((el) => el.scrollWidth <= el.clientWidth && document.body.scrollWidth <= innerWidth),
    );
  const coverage = async () => {
    await p.locator('.guide-coverage').waitFor();
    return p.locator('.guide-coverage strong').allTextContents();
  };
  await p.goto(app);
  await p.locator('.tune', { hasText: 'Metro' }).tap();
  await p.getByText('Playing', { exact: true }).waitFor();
  await tap('TV guide');
  await fit();
  assert.ok(await box('Canada').isChecked());
  assert.equal(await box('USA').isChecked(), false);
  assert.deepEqual(requests, []);
  await p.getByLabel('Guide URL').fill('https://example.org/custom.xml');
  assert.equal(await box('Canada').isChecked(), false);
  await box('Canada').check();
  assert.equal(await p.getByLabel('Guide URL').inputValue(), '');
  mode = 'hold';
  const started = p.waitForRequest(Object.keys(feeds)[0]);
  await tap('Preview guide');
  await started;
  await tap('Cancel');
  release();
  await box('Canada').waitFor();
  assert.equal(requests.length, 1);
  mode = 'ok';
  await tap('Preview guide');
  assert.deepEqual(await coverage(), ['2', '2', '12']);
  assert.deepEqual(requests.slice(1), Object.keys(feeds).slice(0, 2));
  await tap('Back');
  await box('USA').check();
  await tap('Preview guide');
  assert.deepEqual(await coverage(), ['3', '3', '12']);
  await fit();
  assert.deepEqual(requests.slice(3), Object.keys(feeds));
  const save = p.getByLabel('Remember this public guide');
  assert.equal(await save.isChecked(), false);
  await save.check();
  await tap('Use guide');
  await p.getByText(/3 of 12 channels matched/).waitFor();
  assert.equal(await p.locator('#phase').innerText(), 'Playing');
  await p.getByText('CBC Toronto HD ok', { exact: true }).waitFor();
  await p.reload();
  await p.locator('.tune').first().waitFor();
  await tap('TV guide');
  await p.getByText(/3 of 12 channels matched/).waitFor();
  assert.equal(requests.length, 7);
  mode = 'partial';
  await tap('Guide settings');
  await tap('Refresh guide');
  await p.getByText(/Unavailable · EPG.pw Canada/).waitFor();
  await p.getByText('CBC Toronto HD ok', { exact: true }).waitFor();
  await p.getByText('KQEDDT partial', { exact: true }).waitFor();
  mode = 'offline';
  await tap('Guide settings');
  await tap('Replace guide');
  assert.equal(await box('USA').isChecked(), true);
  await tap('Preview guide');
  await p.getByText(/No current listings were available/).waitFor();
  await tap('Close');
  await tap('TV guide');
  await p.getByText(/3 of 12 channels matched/).waitFor();
  console.log(
    'PASS · no automatic guide requests, custom URL switching, cancellation, exact regional matches, combined preview, uninterrupted playback, saved reload and partial and total failure recovery',
  );
});
