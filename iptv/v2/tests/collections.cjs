require('./harness.cjs')(async ({ profile, app, assert }) => {
  const p = await profile('catalogue', { touch: true, viewport: { width: 360, height: 800 } });
  const tap = (name) => p.getByRole('button', { name, exact: true }).last().tap();
  const browse = async () => {
    await tap('Sources');
    await tap('Source library');
  };
  const status = () => p.locator('.collection-preview');
  const fit = async () =>
    assert.ok(
      await p
        .locator('dialog')
        .evaluate((el) => el.scrollWidth <= el.clientWidth && document.body.scrollWidth <= innerWidth),
    );
  const preview = async () => p.getByRole('button', { name: 'Add collection' }).waitFor();
  const custom = () => p.locator('#source option[value^="custom-"]').count();
  const calls = [];
  const source = 'https://raw.githubusercontent.com/Free-TV/IPTV/master/playlists/playlist_canada.m3u8';
  const feed =
    '#EXTM3U\n#EXTINF:-1 tvg-id="c1",Northern News\nhttps://example.org/news.m3u8\n#EXTINF:-1 tvg-id="c2",City Arts\nhttps://example.org/arts?token=NeverStoreMe\n#EXTINF:-1,Old stream\nhttp://example.org/old';
  let fail = true;
  await p.route('https://raw.githubusercontent.com/**', (r) => {
    calls.push(r.request().url());
    const status = fail ? 503 : 200;
    fail = false;
    return r.fulfill({ status, body: feed, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await p.goto(app);
  await p.locator('.tune', { hasText: 'Metro' }).tap();
  await p.getByText('Playing', { exact: true }).waitFor();
  await browse();
  assert.equal(await p.locator('.collection').count(), 7);
  await fit();
  assert.deepEqual(calls, []);
  await tap('Preview · Free-TV Canada');
  await status()
    .getByText(/HTTP 503/)
    .waitFor();
  assert.equal(await custom(), 0);
  await tap('Try again');
  await preview();
  assert.deepEqual(calls, [source, source]);
  assert.deepEqual(await p.locator('.collection-stats strong').allTextContents(), ['2', '2', '1']);
  await fit();
  assert.equal(await p.getByLabel('Remember on this browser').isChecked(), false);
  assert.equal(await custom(), 0);
  await p.getByLabel('Remember on this browser').check();
  await tap('Add collection');
  assert.equal(await p.locator('#phase').innerText(), 'Playing');
  assert.equal(await p.locator('#collectionName').innerText(), 'Free-TV Canada');
  assert.equal(await p.locator('.tune').count(), 2);
  const id = await p.locator('#source').inputValue();
  await tap('Add favourite · Northern News');
  await p.reload();
  await p.locator('.tune', { hasText: 'Northern News' }).waitFor();
  assert.equal(await p.locator('#source').inputValue(), id);
  assert.equal(await p.locator('.star[aria-pressed=true]').count(), 1);
  const saved = await p.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open('toasted.iptv.v2');
        open.onsuccess = () => {
          const data = open.result.transaction('library').objectStore('library').getAll();
          data.onsuccess = () => {
            open.result.close();
            resolve(JSON.stringify(data.result));
          };
        };
      }),
  );
  assert.doesNotMatch(saved, /NeverStoreMe/);
  await browse();
  await tap('Preview · Free-TV Worldwide');
  await preview();
  await p.getByText(/same channels/).waitFor();
  await tap('Back');
  await tap('Added · Free-TV Canada');
  await tap('Disable collection');
  assert.equal(await custom(), 0);
  await tap('Disabled · Free-TV Canada');
  await tap('Enable collection');
  assert.equal(await p.locator('#source').inputValue(), id);
  assert.equal(await custom(), 1);
  await browse();
  await tap('Added · Free-TV Canada');
  await tap('Remove collection');
  await p.getByText(/1 affected favourites/).waitFor();
  await tap('Remove playlist');
  await p.getByRole('button', { name: 'Preview · Free-TV Canada' }).waitFor();
  assert.equal(await custom(), 0);
  await tap('Import · TDTChannels TV');
  assert.equal(
    await p.getByRole('link', { name: 'Download TV playlist' }).getAttribute('href'),
    'https://www.tdtchannels.com/lists/tv.m3u8',
  );
  await fit();
  await p.locator('input[type=file]').setInputFiles({
    name: 'local.m3u8',
    mimeType: 'application/vnd.apple.mpegurl',
    buffer: Buffer.from(feed),
  });
  await preview();
  assert.equal(await p.getByLabel('Remember on this browser').count(), 0);
  await tap('Add collection');
  assert.equal(await p.locator('#collectionName').innerText(), 'TDTChannels TV');
  await browse();
  await p.getByRole('button', { name: 'Added · TDTChannels TV' }).waitFor();
  await p.reload();
  await p.locator('.tune').first().waitFor();
  assert.equal(await custom(), 0);
  console.log(
    'PASS · phone library, no speculative requests, preview, retry, playback, saved subset, favourite, overlap, disable, enable, remove and file import',
  );
  const q = await profile();
  await q.goto(app);
  await q.locator('.tune').first().waitFor();
  const btn = (name) => q.getByRole('button', { name, exact: true }).last();
  await btn('Add playlist').click();
  await btn('Browse source library').click();
  const before = await q.locator('#source').inputValue();
  let unlock;
  const block = new Promise((resolve) => {
    unlock = resolve;
  });
  await q.route(source, async (r) => {
    await block;
    await r.fulfill({ body: feed, headers: { 'Access-Control-Allow-Origin': '*' } }).catch(() => {});
  });
  await btn('Preview · Free-TV Canada').focus();
  const request = q.waitForRequest(source);
  await q.keyboard.press('Enter');
  await request;
  await btn('Back').click();
  unlock();
  assert.equal(await q.locator(':focus').getAttribute('aria-label'), 'Preview · Free-TV Canada');
  await q.keyboard.press('Escape');
  await q.waitForFunction(() => !document.querySelector('dialog').open);
  assert.equal(await q.locator('#source').inputValue(), before);
  assert.equal(await q.locator('#source option[value^="custom-"]').count(), 0);
  await btn('Sources').click();
  await btn('Source library').click();
  // Closing a dialog queues a close event. A fast search can start before it runs.
  await q.evaluate(
    () =>
      new Promise((resolve) => {
        document.querySelector('dialog').addEventListener('close', () => resolve(), { once: true });
        document.getElementById('close').click();
        document.getElementById('search').focus();
      }),
  );
  assert.equal(await q.locator(':focus').getAttribute('id'), 'search');
  console.log('PASS · add shortcut, keyboard focus and cancelling an in-flight preview');
});
