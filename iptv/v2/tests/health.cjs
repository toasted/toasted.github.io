require('./harness.cjs')(async ({ profile, root, app, assert, out }) => {
  const p = await profile('catalogue', { touch: true, viewport: { width: 390, height: 844 } });
  p.setDefaultTimeout(14000);
  const tap = (name) => p.getByRole('button', { name, exact: true }).last().tap();
  const text = (phrase) => p.getByText(phrase, { exact: true }).first().waitFor();
  const number = (state) => p.locator('.health-stat[data-health="' + state + '"] strong').innerText();
  const scope = p.getByLabel('Check feeds from');
  const snap = async (name) => {
    await p.waitForTimeout(125);
    await p.screenshot({ path: out + '/' + name + '.png' });
  };
  const fit = async () =>
    assert.ok(
      await p
        .locator('dialog')
        .evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            document.body.scrollWidth <= innerWidth &&
            el.querySelector('#body').scrollWidth <= el.querySelector('#body').clientWidth,
        ),
    );
  const requests = [];
  p.on('request', (r) => {
    if (r.url().includes('/fixtures/media/')) requests.push(r.url());
  });
  await p.goto(app);
  await p.locator('.tune').first().waitFor();
  await tap('Add favourite · Metro News, Toronto');
  await tap('Add favourite · Try Another Feed');
  await tap('Sources');
  await tap('Channel health');
  await fit();
  assert.equal(await number('Untested'), '9');
  assert.equal(await scope.inputValue(), 'CA');
  await text('9 feeds');
  await snap('phone');
  await p.setViewportSize({ width: 1440, height: 900 });
  await snap('desktop');
  await p.setViewportSize({ width: 320, height: 568 });
  await fit();
  await p.setViewportSize({ width: 390, height: 844 });
  await tap('Manage');
  await tap('Add profile');
  await p.getByLabel('Profile name').fill('USA VPS');
  await tap('Create profile');
  await p.getByLabel('Remember results on this browser').check();
  await scope.selectOption('all');
  await tap('Scan channels');
  await fit();
  await text('9 feeds');
  await snap('confirm');
  assert.equal(requests.length, 0);
  await tap('Start scan');
  await p.waitForFunction(
    () => document.querySelector('progress[aria-label="Scan progress"]')?.value >= 1,
  );
  await tap('Pause');
  await text('Paused');
  const paused = requests.length;
  await p.waitForTimeout(500);
  assert.equal(requests.length, paused);
  await tap('Resume');
  await p.context().setOffline(true);
  await text('Offline. Reconnect to resume.');
  await p.context().setOffline(false);
  await p.waitForFunction(() => navigator.onLine);
  await tap('Resume');
  await text('Scan complete');
  assert.equal(await number('Reachable'), '8');
  assert.equal(await number('Failed'), '1');
  assert.equal(await number('Working'), '0');
  assert.equal(requests.filter((x) => x.endsWith('missing.m3u8')).length, 2);
  assert.ok(requests.every((u) => !u.includes('.ts')));
  await fit();
  await snap('quick');
  await p.getByLabel(/Hide failed and restricted/).check();
  await tap('Done');
  assert.equal(await p.locator('.tune').count(), 7);
  assert.equal(await p.locator('.star[aria-pressed=true]').count(), 2);
  await p.reload();
  await p.locator('.tune').first().waitFor();
  assert.equal(await p.locator('#network').innerText(), 'USA VPS');
  assert.equal(await p.locator('.tune').count(), 7);
  await tap('Channel health');
  await p.getByLabel('Network profile').selectOption({ label: 'Home' });
  assert.equal(await number('Untested'), '9');
  assert.equal(await p.locator('.tune').count(), 8);
  await p.getByLabel('Network profile').selectOption({ label: 'USA VPS' });
  assert.equal(await number('Failed'), '1');
  await scope.selectOption('retry');
  assert.equal(await number('Failed'), '1');
  await scope.selectOption('stars');
  await tap('Scan channels');
  await p.getByLabel('Check method').selectOption('play');
  await tap('Start scan');
  await p.locator('.scan-video').waitFor();
  assert.ok(await p.locator('.scan-video').evaluate((v) => v.muted));
  await snap('playing');
  await p.getByText('Scan complete', { exact: true }).waitFor({ timeout: 48000 });
  await text('USA VPS · 3 of 3 feeds checked');
  await snap('verified');
  assert.equal(await number('Working'), '2');
  assert.equal(await number('Failed'), '1');
  await p.getByLabel(/Hide failed and restricted/).uncheck();
  const mixed = p.locator('.tune').filter({ hasText: 'Try Another Feed' });
  assert.equal(await mixed.locator('.feed-state').getAttribute('data-health'), 'Working');
  await p.getByLabel(/Hide failed and restricted/).check();
  await tap('Working · 2 feeds');
  await text('USA VPS · 2 feeds');
  await tap('View channels');
  assert.equal(await p.locator('.tune').count(), 2);
  await tap('Clear all');
  assert.equal(await p.locator('.tune').count(), 7);
  await tap('Recent');
  assert.equal(await p.locator('.tune').count(), 0);
  await tap('All');
  await p.locator('.tune').filter({ hasText: 'Try Another Feed' }).tap();
  await text('Playing');
  await tap('Channel health');
  await tap('Scan channels');
  await p.getByLabel('Check method').selectOption('play');
  assert.ok(await p.getByRole('button', { name: 'Start scan' }).isDisabled());
  await p.getByLabel('Check method').selectOption('quick');
  await tap('Start scan');
  await tap('Cancel scan');
  await text('Scan cancelled');
  await tap('Done');
  assert.equal(await p.locator('#phase').innerText(), 'Playing');
  assert.equal(await p.locator('.star[aria-pressed=true]').count(), 2);
  await tap('Channel health');
  await p.getByLabel('Network profile').selectOption({ label: 'Home' });
  await tap('Done');
  await p.locator('.tune').filter({ hasText: 'Arena West' }).tap();
  await text('Playing');
  await tap('Channel health');
  assert.equal(await number('Working'), '1');
  await scope.selectOption('retry');
  await text('No feeds need a retry on this profile.');
  await tap('Done');
  await p.locator('.tune').filter({ hasText: 'Manifest Missing' }).tap();
  await text('Failed');
  await tap('Channel health');
  assert.equal(await number('Failed'), '1');
  assert.equal(await number('Working'), '1');
  await scope.selectOption('retry');
  await text('1 feed');
  await p.route('**/fixtures/media/missing.m3u8', (r) => r.fulfill({ status: 403, body: 'Denied' }));
  await tap('Scan channels');
  await tap('Start scan');
  await text('Scan complete');
  assert.equal(await number('Restricted'), '1');
  await tap('Restricted · 1 feed');
  await tap('View channels');
  await text('Manifest Missing');
  assert.equal(await p.locator('.tune').count(), 1);
  await tap('Clear all');
  await tap('Channel health');
  await tap('Manage');
  await p
    .locator('.profile-row')
    .filter({ hasText: 'Home' })
    .getByRole('button', { name: 'Edit' })
    .tap();
  await tap('Clear results');
  await tap('Clear results');
  assert.equal(await number('Untested'), '9');
  await p.getByLabel('Network profile').selectOption({ label: 'USA VPS' });
  assert.equal(await number('Working'), '2');
  await p.getByLabel('Remember results on this browser').uncheck();
  await p.reload();
  await p.locator('.tune').first().waitFor();
  await tap('Channel health');
  assert.equal(await number('Untested'), '9');
  assert.equal(await p.locator('.star[aria-pressed=true]').count(), 2);
  console.log(
    'PASS · offline pause, passive results, restricted retry, per-profile clear, opt-out, quick scan, missing playlist retry, no auto checks or segments, pause, resume, profiles, saved results, favourites, playback proof, mixed feeds, hiding, history isolation and cancellation while watching',
  );
});
