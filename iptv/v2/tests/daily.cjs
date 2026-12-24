require('./harness.cjs')(async ({ profile, click, assert, fs, root, app, out }) => {
  const p = await profile();
  await p.goto(app);
  await click(p, 'Add favourite · Arena East');
  await click(p, 'Add favourite · Café Focus');
  await click(p, 'Settings');
  await click(p, 'Manage channels');
  await click(p, 'Move up Café Focus');
  await click(p, 'Close');
  await click(p, 'Favourites');
  assert.deepEqual(await p.locator('.tune strong').allTextContents(), ['Café Focus', 'Arena East']);
  await click(p, 'All');
  await click(p, 'Stream info');
  await click(p, 'Hide channel');
  assert.equal(await p.locator('.tune').count(), 7);
  await click(p, 'Settings');
  await click(p, 'Manage channels');
  await click(p, 'Restore Arena East');
  await click(p, 'Close');
  await click(p, 'Add playlist');
  await p.getByLabel('Playlist name').fill('Sport collection');
  await p.getByLabel('HTTPS URL').fill(root + '/fixtures/sports.m3u');
  await click(p, 'Preview');
  await p.getByLabel('Remember on this browser').check();
  await click(p, 'Add playlist');
  await click(p, 'Add favourite · Field');
  await click(p, 'Sources');
  const custom = p.locator('.source-item').filter({ hasText: 'Sport collection' });
  await custom.getByText('Disable', { exact: true }).click();
  await click(p, 'Close');
  await p.reload();
  await click(p, 'Sources');
  await custom.getByText('Enable', { exact: true }).click();
  await custom.getByText('Remove', { exact: true }).click();
  await p.getByText(/1 affected favourites/).waitFor();
  await click(p, 'Remove playlist');
  await click(p, 'Close');
  await click(p, 'Settings');
  await click(p, 'Manage channels');
  await click(p, 'Relink');
  await p.getByLabel('Search saved channels').fill('Metro');
  await click(p, 'Metro News, Toronto · Canada');
  await click(p, 'Close');
  await click(p, 'Settings');
  await click(p, 'Backup and restore');
  const downloaded = p.waitForEvent('download');
  await click(p, 'Download backup');
  const bytes = fs.readFileSync(await (await downloaded).path());
  assert.doesNotMatch(bytes.toString(), /http|Sport collection|recent/);
  const q = await profile();
  await q.goto(app);
  await click(q, 'Settings');
  await click(q, 'Backup and restore');
  const file = q.locator('input[type=file]');
  for (const buffer of [Buffer.from('{"version":2}'), Buffer.from('{}'), Buffer.alloc(1048577)]) {
    await file.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer });
    await q.getByText(/Invalid, oversized/).waitFor();
  }
  await file.setInputFiles({ name: 'good.json', mimeType: 'application/json', buffer: bytes });
  await click(q, 'Merge favourites');
  await q.locator('dialog').waitFor({ state: 'hidden' });
  await q.reload();
  await q.locator('.tune').first().waitFor();
  await click(q, 'Favourites');
  assert.deepEqual(await q.locator('.tune strong').allTextContents(), [
    'Café Focus',
    'Arena East',
    'Metro News, Toronto',
  ]);
  console.log(
    'PASS U01 · source lifecycle, star order, hidden, relink, rejection and fresh-profile restore',
  );
  await click(q, 'Playback options');
  await click(q, '15 min');
  await q.locator('#timer').click();
  await click(q, 'Cancel sleep timer');
  await click(q, 'All');
  await click(q, 'Settings');
  await q.getByLabel('Try one matching feed after a failure').check();
  await click(q, 'Close');
  await q.locator('.tune').filter({ hasText: 'Try Another Feed' }).click();
  await q.locator('#phase').filter({ hasText: 'Playing · Switched feed' }).waitFor();
  await click(q, 'Fullscreen');
  await q.waitForFunction(() => document.fullscreenElement);
  await click(q, 'Leave fullscreen');
  if (await q.locator('#pip').isVisible()) {
    await q.locator('#stage').hover();
    await q.locator('#pip').click();
    await q.waitForTimeout(200);
    const active = await q.evaluate(() => !!document.pictureInPictureElement);
    console.log('Picture in picture active:', active);
    if (active) await q.evaluate(() => document.exitPictureInPicture());
    else if (await q.locator('dialog').isVisible()) await click(q, 'Close');
  }
  await click(q, 'Stream info');
  await q.getByText('Dropped / total').waitFor();
  const report = q.waitForEvent('download');
  await click(q, 'Save diagnostics');
  assert.doesNotMatch(
    fs.readFileSync(await (await report).path(), 'utf8'),
    /http|Try Another Feed|Canada/,
  );
  await click(q, 'Close');
  await q.locator('#stage').hover();
  await click(q, 'Stop');
  console.log('PASS U02 U03 · timer, fullscreen, bounded alternate, diagnostics');
  await p.context().close();
  await q.context().close();
});
