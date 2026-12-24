import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parse,
  catalogue,
  search,
  legacy,
  readText,
  publicURL,
  safeURL,
  LIMIT,
} from '../src/catalogue.js';
import { Sources, download, canRemember, builtins } from '../src/sources.js';
import { defaults, durable, snapshot, storage, restore, record } from '../src/storage.js';
const fixtures = process.env.FIXTURES || '../../../../iptv-v2-handoff/fixtures';
const file = (name) => readFileSync(new URL(fixtures + '/' + name, import.meta.url), 'utf8');
const expected = JSON.parse(file('expectations.json'));
const base = 'https://example.org/path/test.m3u';
const source = (name = 'catalogue', id = 'CA', namespace = 'iptv-org') => ({
  id,
  namespace,
  builtin: namespace === 'iptv-org',
  label: id,
  enabled: true,
  remember: true,
  url: base,
  data: parse(file(name + '.m3u'), { base }),
});
const list = catalogue([source()]);
const ids = (array) => array.map((s) => s.id);
function verify(stations, name) {
  const spec = expected[name];
  assert.equal(stations.length, spec.stations);
  assert.equal(stations.flatMap((s) => s.variants).length, spec.variants);
  if (spec.displayNames)
    assert.deepEqual(stations.map((s) => s.name).sort(), spec.displayNames.slice().sort());
  for (const [k, names] of Object.entries(spec)) {
    if (!k.includes(':')) continue;
    const filters = {},
      options = { filters };
    for (const pair of k.split('|')) {
      const [field, val] = pair.split(':');
      if (field === 'search') options.query = val;
      else filters[field] = [val];
    }
    assert.deepEqual(
      search(stations, options)
        .map((r) => r.station.name)
        .sort(),
      names.slice().sort(),
    );
  }
}
test('D01 D06 · supplied names, all expected filters, punctuation, alias, search rank', () => {
  verify(list, 'catalogue.m3u');
  const metro = list.find((s) => s.name.startsWith('Metro'));
  assert.equal(metro.variants[0].memberships[0].row.resolution, '720p');
  assert.deepEqual(
    search(list, {
      stars: [metro.id],
      view: 'stars',
      filters: { genre: ['Sports', 'News'], language: ['eng'] },
    }).map((r) => r.station),
    [metro],
  );
  assert.equal(search(list, { filters: { genre: ['Movies'], language: ['fra'] } }).length, 0);
  const data = parse(
    '#EXTM3U\n#EXTINF:-1 tvg-name="Joe",A News\nx\n#EXTINF:-1,News Today\ny\n#EXTINF:-1,News\nz',
    { base },
  );
  const stations = catalogue([{ ...source(), data }]);
  assert.deepEqual(
    search(stations, { query: 'neWs' }).map((r) => r.station.name),
    ['News', 'News Today', 'A News'],
  );
  assert.equal(search(stations, { query: 'joe' })[0].station.name, 'A News');
});
test('D02 D03 · identity, custom isolation, shared memberships, removal', () => {
  const reversed = catalogue([source('reordered')]);
  verify(reversed, 'reordered.m3u');
  assert.deepEqual(ids(reversed), ids(list));
  const sports = source('sports', 'sports');
  const merged = catalogue([source(), sports]);
  verify(merged, 'catalogue.m3u+sports.m3u');
  assert.equal(
    merged.flatMap((s) => s.variants.flatMap((v) => v.memberships)).length,
    expected['catalogue.m3u+sports.m3u'].rawMemberships,
  );
  const east = merged.find((s) => s.name === 'Arena East');
  assert.equal(east.variants.length, 1);
  assert.equal(east.variants[0].memberships.length, 2);
  assert.ok(ids(list).includes(east.id));
  assert.equal(
    catalogue([source(), source('catalogue', 'one', 'one'), source('sports', 'two', 'two')]).length,
    18,
  );
  assert.equal(catalogue([source(), { ...sports, enabled: false }]).length, 8);
});
test('D06 · no cross-membership or cross-variant false matches', () => {
  for (const url of ['media/master.m3u8', 'different']) {
    const sports = source('sports', 'sports');
    Object.assign(sports.data.rows[0], {
      url: new URL(url, base).href,
      language: ['ita'],
      genre: ['Film'],
    });
    const all = catalogue([source(), sports]);
    assert.equal(search(all, { filters: { genre: ['Film'], language: ['fra'] } }).length, 0);
    assert.equal(search(all, { filters: { source: ['sports'] }, query: 'east french' }).length, 0);
  }
});
test('D04 · invalid rows, extensionless or signed HLS and local relative paths', () => {
  const rejects = source('rejects');
  verify(catalogue([rejects]), 'rejects.m3u');
  assert.deepEqual(rejects.data.warnings, expected['rejects.m3u'].warnings);
  for (const manifest of ['demo', 'master']) {
    for (const url of [base, 'https://example.org/a?token=dummy', 'https://example.org/a']) {
      const data = parse(file('media/' + manifest + '.m3u8'), { base: url });
      assert.equal(data.single, true);
      assert.deepEqual(
        data.rows.map((r) => r.url),
        [url],
      );
    }
  }
  assert.throws(() => parse(file('catalogue.m3u')), /relative URL/);
  assert.throws(() => parse('<html></html>'));
  for (const url of [
    'file:///a',
    'https://a:b@a.com/',
    'data:a',
    'http://localhost/a',
    'https://abc/\ta',
  ])
    assert.equal(safeURL(url), undefined);
});
test('D04 · byte, line, streaming and row boundaries', async () => {
  const text = '#EXTM3U\n#EXTINF:-1,É\nx';
  const limits = { bytes: Buffer.byteLength(text), rows: 1, line: Buffer.byteLength('#EXTINF:-1,É') };
  assert.equal(parse(text, { base, limits }).rows.length, 1);
  for (const field in limits)
    assert.throws(() => parse(text, { base, limits: { ...limits, [field]: limits[field] - 1 } }));
  await assert.rejects(readText(new Response(text), limits.bytes - 1));
  assert.equal(await readText(new Response(text), limits.bytes), text);
  assert.throws(
    () => parse('#EXTM3U\n' + '#EXTINF:-1,a\nx\n'.repeat(LIMIT.rows + 1), { base }),
    /Too many/,
  );
});
test('D05 · settled failures, stale, newest wins, abort, removal, drop review', async () => {
  const [one, two, three, four] = structuredClone(builtins);
  const jobs = [];
  const store = new Sources([one, two, three, four], () => {}, {
    load: (item, signal) => new Promise((resolve) => jobs.push({ item, signal, resolve })),
  });
  const start = store.startup('UK');
  assert.equal(jobs.length, 3);
  assert.equal(jobs[0].item, three);
  jobs[0].resolve(source().data);
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(three.data && one.loading && four.loading);
  const latest = store.refresh(one);
  assert.ok(jobs[1].signal.aborted);
  jobs[4].resolve(source('reordered').data);
  await latest;
  store.remove(two);
  jobs.slice(1, 4).forEach((j) => j.resolve(source().data));
  await start;
  assert.equal(one.data.rows[0].name, 'Independent');
  assert.ok(!two.data && !store.items.includes(two));
  const good = one.data;
  for (const res of [
    new Response('down', { status: 503 }),
    new Response('<html>'),
    new Response('#EXTM3U'),
  ]) {
    store.load = (s, signal) => download(s, signal, async () => res);
    await store.refresh(one);
    assert.ok(one.error);
    assert.equal(one.data, good);
  }
  store.load = async () => source('sports').data;
  await store.refresh(one);
  assert.ok(one.pending);
  assert.equal(one.data, good);
  store.replace(one, one.pending);
  assert.equal(one.data.rows.length, 2);
});
test('D07 · old positions give suggestions only, malformed and missing cookies', () => {
  const ids = ['CA_0', 'CA_2', 'Custom_0', 'CA_99999', 'Custom_0'];
  const cookie = 'other=x; favorites=' + encodeURIComponent(JSON.stringify(ids));
  assert.deepEqual(
    legacy(cookie, [source()]).map((x) => x.name),
    ['Metro News, Toronto', 'Arena East', undefined, undefined, undefined],
  );
  for (const broken of ['favorites={', 'favorites=%xx', ''])
    assert.deepEqual(legacy(broken, [source()]), []);
});
test('D08 · durable references omit temporary data, storage denial and invalid records', async () => {
  const temp = { ...source('catalogue', 'private', 'private'), remember: false };
  const prefs = defaults();
  prefs.stars = ids(catalogue([temp]));
  record(prefs, prefs.stars[0], 1);
  prefs.filters.source = ['private'];
  assert.equal(snapshot(temp), undefined);
  assert.doesNotMatch(JSON.stringify(durable(prefs, [temp])), /private/);
  for (const url of [
    'https://site.com/s?token=1',
    'https://site.com/%74oken/xx',
    'https://site.com/live/name/password/1.ts',
  ])
    assert.ok(!publicURL(url));
  assert.ok(!canRemember(temp.data));
  let warned = false;
  const db = await storage(
    () => {
      warned = true;
    },
    () => {
      throw Error();
    },
  );
  await db.put({});
  assert.ok(warned);
  assert.throws(() => restore([{ id: 'preferences', value: {} }], builtins));
});
test('D05 D08 · reload from the safe subset and refill missing links', async () => {
  const ca = source();
  ca.attempt = ca.success = Date.now();
  const copy = snapshot(ca);
  assert.ok(copy.partial);
  assert.doesNotMatch(JSON.stringify(copy), /\?feed=/);
  const { items } = restore([copy], builtins);
  assert.ok(items[0].data.rows.length > 0 && items[0].data.rows.length < ca.data.rows.length);
  const store = new Sources(items.slice(0, 1), () => {}, { load: async () => ca.data });
  await store.startup('CA');
  assert.equal(items[0].data.rows.length, 9);
  assert.ok(!items[0].partial);
});
test('D06 · a public station can belong to another country, custom lists stay isolated', () => {
  const ca = source();
  const external = 'Focus.ca';
  const metadata = { [external]: { country: ['US'], language: ['eng'], aliases: ['Documentaries'] } };
  const filters = { source: ['CA'], country: ['US'], language: ['eng'] };
  const found = search(catalogue([ca], metadata), { filters, query: 'documentaries' });
  assert.deepEqual(
    found.map((r) => r.station.name),
    ['Café Focus'],
  );
  assert.equal(search(catalogue([{ ...ca, builtin: false }], metadata), { filters }).length, 0);
});
