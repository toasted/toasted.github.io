require('./harness.cjs')(async ({ profile, app, fs, out, assert }) => {
  const p = await profile('large');
  const cdp = await p.context().newCDPSession(p);
  const results = [];
  let media = 0;
  p.on('request', (r) => {
    if (r.url().includes('media/')) media++;
  });
  await p.goto(app);
  await p.locator('#count', { hasText: '10,000 stations' }).waitFor({ timeout: 20000 });
  await p.waitForTimeout(500);
  for (const rate of [1, 4]) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    await p.reload({ waitUntil: 'commit' });
    const warm = await p.evaluate(
      () =>
        new Promise((resolve) => {
          const check = () =>
            document.querySelector('.tune') ? resolve(performance.now()) : requestAnimationFrame(check);
          check();
        }),
    );
    const times = await p.evaluate(async () => {
      const input = document.querySelector('#search');
      const data = [];
      for (let i = 0; i < 24; i++) {
        const elapsed = await new Promise((resolve) => {
          const obs = new MutationObserver(() => {
            obs.disconnect();
            requestAnimationFrame(() => resolve(performance.now() - start));
          });
          const start = performance.now();
          obs.observe(document.querySelector('#list'), { childList: true });
          input.value = ['Station 00', 'Station 02', 'Station 0500', 'Station 098', 'Station 00001', ''][
            i % 6
          ];
          input.dispatchEvent(new Event('input'));
        });
        if (i >= 4) data.push(elapsed);
      }
      return data;
    });
    const p95 = times.slice().sort((a, b) => a - b)[18];
    const rows = await p.locator('.channel').count();
    assert.ok(rows <= 120);
    await p.locator('.tune').first().focus();
    await p.keyboard.press('End');
    assert.match(await p.locator(':focus').innerText(), /09999/);
    await p.keyboard.press('Tab');
    await p.keyboard.press('Enter');
    assert.equal(
      await p.locator('.star:focus').getAttribute('aria-pressed'),
      rate === 1 ? 'true' : 'false',
    );
    await p.keyboard.press('Home');
    await p.keyboard.press('ArrowDown');
    assert.match(await p.locator(':focus').innerText(), /00001/);
    const record = {
      rate,
      warm: Math.round(warm),
      p95: Math.round(p95),
      rows,
      samples: times.map(Math.round),
    };
    results.push(record);
    console.log(record);
  }
  assert.equal(media, 0);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const latency = await p.evaluate(
    () =>
      new Promise((resolve) => {
        const start = performance.now();
        document.querySelector('.tune').click();
        requestAnimationFrame(() =>
          resolve({
            ms: performance.now() - start,
            phase: document.querySelector('#phase').textContent,
          }),
        );
      }),
  );
  console.log('Click to feedback', latency);
  fs.writeFileSync(out + '/timing.json', JSON.stringify({ results, latency }, null, 2));
});
