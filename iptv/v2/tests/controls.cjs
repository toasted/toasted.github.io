require('./harness.cjs')(async ({ profile, app, assert, out }) => {
  const p = await profile('catalogue', { touch: true, viewport: { width: 360, height: 800 } });
  const stage = p.locator('#stage');
  const video = p.locator('video');
  const tap = async (name) => p.getByRole('button', { name, exact: true }).tap();
  const phase = (state) => p.locator('#phase').filter({ hasText: state }).waitFor();
  const waitingForHide = () =>
    p.waitForFunction(
      () => {
        const style = getComputedStyle(document.querySelector('#controls'));
        return style.opacity === '0' && style.pointerEvents === 'none';
      },
      null,
      { timeout: 6500 },
    );
  const usable = () =>
    p.locator('#mute').evaluate((button) => {
      const bounds = button.getBoundingClientRect();
      const controls = getComputedStyle(button.parentElement);
      return {
        opacity: controls.opacity,
        pointerEvents: controls.pointerEvents,
        hit: button.contains(
          document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2),
        ),
      };
    });
  await p.goto(app);
  await p.locator('.tune', { hasText: 'Metro' }).tap();
  await phase('Playing');
  await waitingForHide();
  // A real finger lift issues pointerleave immediately after pointerup, unlike mouse hover.
  await stage.tap();
  await p.waitForTimeout(450);
  assert.deepEqual(
    await usable(),
    { opacity: '1', pointerEvents: 'auto', hit: true },
    'Controls must stay tappable after lifting a finger',
  );
  await p.screenshot({ path: out + '/touch-playing.png' });
  await tap('Unmute');
  assert.equal(await video.evaluate((v) => v.muted), false);
  await tap('Mute');
  assert.equal(await video.evaluate((v) => v.muted), true);
  await tap('Playback options');
  await p.getByRole('dialog').waitFor();
  await tap('Close');
  await tap('Pause');
  await phase('Paused');
  await p.waitForTimeout(4200);
  assert.equal((await usable()).hit, true);
  await p.locator('#play').tap();
  await phase('Playing');
  await tap('Fullscreen');
  await p.waitForFunction(() => !!document.fullscreenElement);
  await p.setViewportSize({ width: 800, height: 360 });
  await tap('Leave fullscreen');
  await p.waitForFunction(() => !document.fullscreenElement);
  await p.locator('#volume').tap({ position: { x: 50, y: 22 } });
  assert.ok(await video.evaluate((v) => !v.muted && v.volume > 0 && v.volume < 1));
  await tap('Stop');
  await phase('Stopped');
  console.log(
    'PASS · Chromium touch input over real HLS, auto-hide, reveal, mute twice, options, pause/resume, fullscreen, landscape, stop',
  );

  await p.context().close();
  const desktop = await profile();
  await desktop.goto(app);
  await desktop.locator('.tune', { hasText: 'Metro' }).click();
  await desktop.getByText('Playing', { exact: true }).waitFor();
  const screen = desktop.locator('#stage');
  await screen.hover();
  await desktop.mouse.move(1, 1);
  await desktop.waitForFunction(
    () => document.querySelector('#stage').classList.contains('quiet'),
    null,
    { timeout: 1200 },
  );
  await screen.hover();
  assert.ok(!(await screen.evaluate((node) => node.classList.contains('quiet'))));
  await desktop.locator('#stop').click();
  console.log('PASS · desktop mouse exit and hover still hide and show controls');
});
