const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const root = 'http://127.0.0.1:8765';
const app = root + '/iptv/v2/';
const out = process.env.EVIDENCE || '../../../iptv-v2-handoff/M6';
const click = (p, name) => p.getByRole('button', { name, exact: true }).last().click();
const run = async (test) => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  const errors = [];
  async function profile(
    list = 'catalogue',
    { viewport = { width: 1440, height: 900 }, touch = false } = {},
  ) {
    const p = await browser.newPage({
      viewport,
      hasTouch: touch,
      isMobile: touch,
      serviceWorkers: 'block',
    });
    p.setDefaultTimeout(8000);
    p.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    const initial = [
      {
        id: 'CA',
        namespace: 'test',
        label: 'Canada',
        builtin: true,
        enabled: true,
        remember: true,
        url: root + '/fixtures/' + list + '.m3u',
      },
    ];
    await p.route('**/*', (r) => {
      if (r.request().url() === app + 'src/config.js')
        return r.fulfill({
          contentType: 'text/javascript',
          body: 'export const initial=' + JSON.stringify(initial) + '; export const metadata=null;',
        });
      if (
        !r
          .request()
          .url()
          .startsWith(root + '/')
      ) {
        errors.push('Unexpected outside request');
        return r.abort();
      }
      return r.continue();
    });
    return p;
  }
  try {
    fs.mkdirSync(out, { recursive: true });
    await test({ browser, profile, click, assert, fs, root, app, out });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
};
module.exports = (fn) =>
  run(fn).catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
