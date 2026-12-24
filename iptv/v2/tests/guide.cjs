require('./harness.cjs')(async ({ profile, root, app, click, assert, out, fs }) => {
  const p = await profile();
  await p.clock.setFixedTime(new Date('2026-11-01T06:00:00Z'));
  await p.goto(app);
  await p.locator('.tune').filter({ hasText: 'Metro' }).click();
  await p.getByText('Playing', { exact: true }).waitFor();
  await click(p, 'TV guide');
  await p.getByLabel('Guide URL').fill(root + '/fixtures/guide.xml');
  await click(p, 'Preview guide');
  await p.getByText(/3 of 8 channels matched · 2 on now/).waitFor();
  await p.getByLabel('Remember this public guide').check();
  await click(p, 'Use guide');
  await click(p, 'Guide settings');
  await p.getByLabel('Display time zone').selectOption('America/Toronto');
  await click(p, 'Back to guide');
  await p.locator('.programme').first().waitFor();
  await p.locator('.now-marker').waitFor();
  const marker = await p.locator('.now-marker').boundingBox();
  const lane = await p.locator('.lane').first().boundingBox();
  assert.ok(Math.abs(marker.x - lane.x) < 2);
  assert.ok(marker.height > lane.height);
  await p.screenshot({ path: out + '/guide-desktop.png' });
  assert.equal(await p.locator('.airing').count(), 2);
  const first = p.locator('.programme', { hasText: 'First 1:30' });
  await first.focus();
  await p.keyboard.press('ArrowRight');
  assert.match(await p.locator(':focus').innerText(), /Second 1:30/);
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  assert.match(await p.locator(':focus').innerText(), /Second 1:30/);
  await click(p, 'Next half hour');
  assert.equal(await p.locator('.now-marker').count(), 0);
  assert.equal(await p.locator('.programme', { hasText: 'First 1:30' }).count(), 0);
  assert.equal(await p.locator('.programme', { hasText: 'Second 1:30' }).count(), 1);
  await click(p, 'Now');
  await p.getByLabel('Search guide').fill('Early');
  await p.locator('.programme').first().click();
  await click(p, 'Remind me');
  await click(p, 'Back to guide');
  await click(p, 'Now');
  await click(p, 'List');
  await p.setViewportSize({ width: 360, height: 800 });
  await p.waitForFunction(() => document.querySelector('.guide-tools button').hidden);
  await p.screenshot({ path: out + '/guide-phone.png' });
  assert.ok(await p.locator('dialog').evaluate((e) => e.scrollWidth <= e.clientWidth));
  await click(p, 'Guide settings');
  await click(p, 'Link guide channels');
  await p.getByLabel('Find station').fill('Independent');
  await p.getByLabel('Guide channel', { exact: true }).selectOption('LocalAlias');
  await click(p, 'Link channel');
  await click(p, 'Guide');
  await p.getByText(/4 of 8 channels matched/).waitFor();
  await click(p, 'Close');
  assert.equal(await p.locator('#phase').innerText(), 'Playing');
  assert.match(await p.locator('#listings').innerText(), /First 1:30/);
  await p.clock.setFixedTime(new Date('2026-11-01T07:00:00Z'));
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await p.locator('#notice', { hasText: 'Early match' }).waitFor();
  await p.clock.setFixedTime(new Date('2026-11-01T06:00:00Z'));
  await p.reload();
  await p.locator('.tune').first().waitFor();
  await click(p, 'TV guide');
  await p.getByText(/4 of 8 channels matched/).waitFor();
  await click(p, 'Guide settings');
  await click(p, 'Link guide channels');
  await p.getByLabel('Find station').fill('Independent');
  await click(p, 'Unlink');
  await click(p, 'Guide');
  await p.getByText(/3 of 8 channels matched/).waitFor();
  await p.route('**/fixtures/guide.xml', (r) => r.abort());
  await click(p, 'Guide settings');
  await click(p, 'Refresh guide');
  await p.getByText(/Stale/).waitFor();
  assert.equal(await p.locator('.airing').count(), 2);
  await click(p, 'Guide settings');
  await click(p, 'Remove guide');
  await click(p, 'Remove guide');
  await click(p, 'TV guide');
  const xml = fs.readFileSync(
    (process.env.FIXTURES || '../../../iptv-v2-handoff/fixtures') + '/guide.xml',
  );
  await p.locator('input[type=file]').setInputFiles({
    name: 'guide.xml.gz',
    mimeType: 'application/gzip',
    buffer: require('node:zlib').gzipSync(xml),
  });
  await click(p, 'Preview guide');
  await click(p, 'Use guide');
  await p.getByText(/3 of 8 channels matched/).waitFor();
  await p.getByLabel('Guide date').selectOption({ index: 1 });
  await click(p, 'Now');
  assert.equal(await p.locator('.airing').count(), 2);
  console.log(
    'PASS G01–G04 · XMLTV worker, coverage, navigation, search, reminder, link reload, stale recovery, local gzip',
  );
});
