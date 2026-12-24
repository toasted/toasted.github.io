require('./harness.cjs')(async ({ profile, app, assert, out, click }) => {
  const p = await profile('large');
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.goto(app);
  await p.locator('.tune').first().waitFor();
  assert.equal(await p.locator('#phase').getAttribute('role'), 'status');
  assert.equal(await p.locator('#count').getAttribute('aria-live'), 'polite');
  const unnamed = await p
    .locator('button:visible')
    .evaluateAll((buttons) =>
      buttons
        .filter((button) => !(button.innerText.trim() || button.getAttribute('aria-label')))
        .map((button) => button.id),
    );
  assert.deepEqual(unnamed, []);
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('End');
  assert.match(await p.locator(':focus').innerText(), /09999/);
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('Enter');
  assert.equal(await p.locator('.star:focus').getAttribute('aria-pressed'), 'true');
  await p.keyboard.press('ArrowLeft');
  await p.keyboard.press('ArrowUp');
  await p.keyboard.press('Enter');
  await p.getByText('Playing', { exact: true }).waitFor();
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('ArrowRight');
  assert.equal(await p.locator(':focus').getAttribute('id'), 'play');
  await p.keyboard.press('ArrowLeft');
  assert.match(await p.locator(':focus').innerText(), /09998/);
  await p.keyboard.press('Home');
  await p.keyboard.press('ArrowUp');
  await p.keyboard.press('Enter');
  await p.locator('dialog').waitFor();
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => document.activeElement.id === 'filters');
  await p.keyboard.press('/');
  await p.keyboard.type('mifp');
  assert.equal(await p.locator('#search').inputValue(), 'mifp');
  assert.equal(await p.locator('dialog').count(), 1);
  assert.ok(!(await p.locator('dialog').isVisible()));
  await p.locator('#search').fill('');
  await p.locator('.tune').first().waitFor();
  await click(p, 'Settings');
  await p.getByLabel('Living-room mode').check();
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => document.activeElement.id === 'settings');
  await p.keyboard.press('Enter');
  await p.locator('dialog').waitFor();
  await p.evaluate(() =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'BrowserBack', bubbles: true, cancelable: true }),
    ),
  );
  await p.locator('dialog').waitFor({ state: 'hidden' });
  await p.reload();
  await p.locator('.tv-mode .tune').first().waitFor();
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('ArrowDown');
  assert.ok(await p.locator(':focus').evaluate((el) => getComputedStyle(el).outlineWidth === '3px'));
  await p.screenshot({ path: out + '/tv-mode.png' });
  // Test 2x visual zoom separately from reflow at half the layout viewport.
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
  await p.waitForFunction(() => visualViewport.scale === 2);
  assert.equal(await p.evaluate(() => visualViewport.width), 720);
  await p.keyboard.press('ArrowDown');
  assert.match(await p.locator(':focus').innerText(), /00002/);
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
  await p.setViewportSize({ width: 720, height: 450 });
  await p.locator('#panel').click();
  await p.locator('.tune').first().waitFor();
  assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  await p.setViewportSize({ width: 360, height: 800 });
  await p.waitForTimeout(200);
  assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  console.log(
    'PASS R01 · roving focus, arrows, Enter, Back, Escape, typing, TV mode, controls, 2x visual zoom and layout reflow',
  );
});
