import test from 'node:test';
import assert from 'node:assert/strict';
import { regions, validRegions, addFeed, keepAvailable, plutoKey } from '../src/guide-sources.js';
import { listings, prune, parseGuide, restoreGuide } from '../src/xmltv.js';

const empty = () => ({
  providers: new Map(),
  channels: new Map(),
  schedules: new Map(),
  overlaps: 0,
  skipped: 0,
});
const [ca, pluto, pbs, , uk] = regions.flatMap((r) => r.feeds);
const fixture = (id, label, title = label) =>
  parseGuide(
    `<tv><channel id="${id}"><display-name>${label}</display-name></channel><programme channel="${id}" start="20261224080000 +0000" stop="20261224090000 +0000"><title>${title}</title></programme></tv>`,
  );

test('Only known, distinct regional choices can be restored for automatic refresh', () => {
  const saved = { id: 'guide', regions: ['CA', 'US', 'UK'], remember: true, updated: 1, data: empty() };
  assert.ok(restoreGuide(saved));
  assert.equal(new Set(regions.flatMap((r) => r.feeds).map((f) => f.url)).size, 6);
  for (const ids of [[], ['UK', 'UK'], ['CA', 'https://example.org/guide.xml'], 'US', null]) {
    assert.equal(validRegions(ids), false);
    assert.equal(restoreGuide({ ...saved, regions: ids }), null);
  }
  assert.equal(restoreGuide({ ...saved, url: 'https://example.org/guide.xml' }), null);
  assert.equal(restoreGuide({ ...saved, data: { ...empty(), providers: [] } }), null);
});

test('Regional broadcast links require both the reviewed identifier and the right edition', () => {
  const result = empty();
  assert.equal(addFeed(result, ca, fixture('470853', 'CBC Ottawa')), false);
  assert.equal(addFeed(result, ca, fixture('1', 'CBC Toronto HD')), false);
  assert.ok(addFeed(result, ca, fixture('470853', 'CBC Toronto HD')));
  assert.ok(addFeed(result, uk, fixture('12385', 'BBC One Lon HD')));
  assert.ok(addFeed(result, pbs, fixture('KMOS', 'KMOSDT')));
  for (const external of ['CBCTelevision.ca@CBLTDT', 'BBCOne.uk@London', 'PBS.us@KMOSTV'])
    assert.equal(listings(result, { external }).length, 1);
  for (const external of ['CBCTelevision.ca@CBMTDT', 'BBCOne.uk@East', 'PBS.us@East'])
    assert.equal(listings(result, { external }).length, 0);
});

test('Pluto channel IDs use an exact provider path and explicit links win', () => {
  const id = '123456789012345678901234';
  const result = empty();
  assert.ok(addFeed(result, pluto, fixture(id, 'Movies')));
  assert.ok(addFeed(result, pbs, fixture('KQED', 'KQEDDT')));
  const url = 'https://jmp2.uk/plu-' + id + '.m3u8';
  const station = { id: 'test', external: 'Movies.us@CA', variants: [{ url }] };
  assert.equal(listings(result, station)[0].title, 'Movies');
  assert.equal(listings(result, station, { test: 'PBS.us@KQED' })[0].title, 'KQEDDT');
  for (const changed of [
    url + '.html',
    url.replace('jmp2.uk', 'example.org'),
    url.replace('plu-', 'different-'),
  ])
    assert.equal(plutoKey({ variants: [{ url: changed }] }), undefined);
  station.variants.push({ url: url.replace(id, 'a'.repeat(24)) });
  assert.equal(listings(result, station).length, 0);
});

test('Partial refresh restores only the unexpired schedules for unavailable providers', () => {
  const prior = empty(),
    result = empty();
  addFeed(prior, ca, fixture('470853', 'CBC Toronto HD'));
  addFeed(prior, pbs, fixture('KQED', 'KQEDDT', 'Old'));
  addFeed(result, pbs, fixture('KQED', 'KQEDDT', 'New'));
  keepAvailable(result, prior, [ca.name]);
  assert.equal(result.schedules.size, 2);
  assert.equal(result.schedules.get('PBS.us@KQED')[0].title, 'New');
  prune(result, Date.parse('2026-12-24T09:00:00Z'));
  assert.equal(result.schedules.size, 0);
});

test('Filtered XMLTV entries still count against the programme limit', () => {
  const xml =
    '<tv><programme channel="unknown" start="20261224060000"><title>Ignore</title></programme><programme channel="470853" start="20261224080000"><title>Show</title></programme></tv>';
  assert.throws(() => parseGuide(xml, 1, ca.accepts), /Too many programmes/);
  assert.deepEqual([...parseGuide(xml, 2, ca.accepts).schedules.keys()], ['470853']);
});
