import test from 'node:test';
import assert from 'node:assert/strict';
import { backup, prepareRestore, validateBackup } from '../src/backup.js';
import { collections, installed, byAddress } from '../src/collections.js';
import { builtins, canRemember, canSaveSource, download, Sources } from '../src/sources.js';
import { defaults, restore, snapshot } from '../src/storage.js';

const canada = collections.find((e) => e.key === 'free-ca');
function custom() {
  const id = 'custom-' + crypto.randomUUID();
  return {
    id,
    namespace: id,
    url: canada.url,
    label: canada.label,
    collection: canada.key,
    enabled: true,
    remember: true,
  };
}
const list = `#EXTM3U
#EXTINF:-1 tvg-id="[News](https://example.org/?token=NoIndex)" tvg-logo="https://example.org/?key=NoLogo",News
https://example.org/tv.m3u8
#EXTINF:-1 tvg-id="arts",Arts
https://example.org/art.m3u8?token=NoStream`;
const read = (item, body = list, redirect) =>
  download(item, new AbortController().signal, async () => {
    const response = new Response(body);
    if (redirect) Object.defineProperty(response, 'url', { value: redirect });
    return response;
  });

test('Collections are opt-in and match renamed imports by address or explicit file association', () => {
  assert.equal(collections.filter((e) => e.url).length, 6);
  assert.equal(new Set(collections.map((e) => e.key)).size, collections.length);
  for (const entry of collections) {
    assert.match(entry.url || entry.file, /^https:\/\//);
    assert.equal(installed(builtins, entry), undefined);
    if (entry.url) {
      assert.equal(byAddress(entry.url), entry);
      const manual = { url: entry.url, label: 'Renamed', enabled: false };
      assert.equal(installed([manual], entry), manual);
      assert.equal(installed([{ url: entry.url + '?copy' }], entry), undefined);
    } else {
      assert.equal(installed([{ label: entry.label }], entry), undefined);
      const file = { label: 'Renamed', collection: entry.key };
      assert.equal(installed([file], entry), file);
    }
  }
});

test('A remembered collection saves only public entries and refills temporary links on reopen', async () => {
  const item = custom();
  const data = await read(item);
  assert.equal(data.rows[0].external, '');
  assert.equal(canRemember(data), false);
  assert.equal(canSaveSource(item, data), true);
  const now = Date.now();
  const saved = snapshot({ ...item, data, success: now, attempt: now });
  assert.equal(saved.partial, true);
  assert.equal(saved.data.rows.length, 1);
  assert.doesNotMatch(JSON.stringify(saved), /NoIndex|NoLogo|NoStream/);
  const { items } = restore([saved], []);
  assert.equal(installed(items, canada), items[0]);
  const lib = new Sources(items, () => {}, { load: (source) => read(source), now: () => now });
  await lib.startup(item.id);
  assert.equal(items[0].data.rows.length, 2);
  assert.equal(items[0].partial, false);
  assert.equal(snapshot(items[0]).partial, true);
});

test('Mixed lists require a matching public collection and a safe final URL and display fields', async () => {
  const item = custom();
  const mixed = await read(item);
  for (const source of [
    { ...item, collection: undefined },
    { ...item, collection: 'free-us' },
    { ...item, url: undefined },
    { ...item, url: 'https://example.org/test.m3u8' },
  ]) {
    assert.equal(canSaveSource(source, mixed), false);
    assert.equal(snapshot({ ...source, data: mixed }), undefined);
  }
  assert.equal(snapshot({ ...item, remember: false, data: mixed }), undefined);
  const redirect = await read(item, list, 'https://example.org/dir?token=NoRedirect');
  const unsafe = await read(item, list.replace(',News', ',token=NoTitle'));
  const onlySigned = await read(item, list.replace('tv.m3u8', 'tv.m3u8?token=NoTV'));
  for (const data of [redirect, unsafe, onlySigned]) assert.equal(canSaveSource(item, data), false);
  const manual = { ...item, collection: undefined };
  assert.match((await read(manual)).rows[0].external, /NoIndex/);
});

test('A failed refill keeps public stations and can retry on a later visit after the cooldown', async () => {
  const item = custom();
  let now = Date.now();
  const saved = snapshot({ ...item, data: await read(item), success: now });
  let attempts = 0;
  const lib = new Sources([saved], () => {}, {
    now: () => now,
    load: (source) => {
      if (++attempts === 1) throw new Error('offline');
      return read(source);
    },
  });
  await lib.startup();
  assert.equal(saved.data.rows.length, 1);
  assert.ok(saved.error);
  await lib.startup();
  assert.equal(attempts, 1);
  now += 61000;
  await lib.startup();
  assert.equal(saved.data.rows.length, 2);
  assert.equal(saved.error, '');
});

test('A single media response cannot replace a saved directory', async () => {
  const item = custom();
  const prior = await read(item);
  item.data = prior;
  const lib = new Sources([item], () => {}, {
    load: (source) => read(source, '#EXTM3U\n#EXT-X-TARGETDURATION:6\n'),
  });
  await lib.refresh(item);
  assert.equal(item.data, prior);
  assert.match(item.error, /Expected a channel directory/);
});

test('Backups require explicit inclusion and restore a known directory disabled without stream links', async () => {
  const item = custom();
  item.data = await read(item);
  assert.deepEqual(backup(defaults(), [item]).sources, []);
  const text = JSON.stringify(backup(defaults(), [item], true));
  assert.doesNotMatch(text, /NoIndex|NoLogo|NoStream/);
  const value = validateBackup(text);
  assert.deepEqual(value.sources, [{ id: item.id, label: item.label, url: item.url }]);
  const { added } = prepareRestore(value, defaults(), []);
  assert.equal(added[0].enabled, false);
  assert.equal(added[0].collection, canada.key);
  value.sources[0].url = 'https://example.org/test.m3u8';
  assert.throws(() => validateBackup(JSON.stringify(value)));
});
