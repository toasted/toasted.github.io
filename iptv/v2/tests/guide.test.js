import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import {
  current,
  instant,
  listings,
  parseGuide,
  decodeGuide,
  prune,
  restoreGuide,
} from '../src/xmltv.js';

const folder = process.env.FIXTURES || '../../../iptv-v2-handoff/fixtures';
const xml = readFileSync(folder + '/guide.xml', 'utf8');
const spec = JSON.parse(readFileSync(folder + '/expectations.json'))['guide.xml'];
const now = Date.parse(spec.clock);
test('G01 G02 · exact editions, Toronto DST boundaries, UTC and manual link', () => {
  const data = parseGuide(xml);
  let matched = 0,
    count = 0;
  for (const external of ['MetroNews.ca', 'Nord.ca', 'Arena.ca@West', 'Arena.ca@East']) {
    const items = listings(data, { external });
    if (items.length) matched++;
    const { item, next, progress } = current(items, now);
    if (item) count++;
    assert.equal(item?.title ?? null, spec[external].now);
    if ('next' in spec[external]) assert.equal(next?.title ?? null, spec[external].next);
    if (item && external === 'MetroNews.ca') assert.equal(progress, spec[external].progress);
  }
  assert.equal(matched, spec.matchedChannelsBeforeManualLink);
  assert.equal(count, spec.withCurrentListingBeforeManualLink);
  for (const check of [spec.boundary, spec.spring]) {
    const { item, progress } = current(data.schedules.get('MetroNews.ca'), Date.parse(check.clock));
    assert.equal(item.title, check['MetroNews.ca']);
    assert.equal(progress, check.progress || 0);
    assert.equal(item.end - item.start, 3600000);
  }
  const station = { id: 'Independent', external: '' };
  assert.equal(listings(data, station).length, 0);
  assert.equal(
    current(listings(data, station, { Independent: spec.manualLink.from }), now).item.title,
    spec.manualLink.now,
  );
  prune(data, now);
  assert.equal(data.schedules.get('MetroNews.ca').length, 2);
});
test('G03 · XML boundaries, gzip, denied entities, invalid dates, gaps, overlap and inferred end', async () => {
  const data = await decodeGuide(new Blob([gzipSync(xml)]));
  assert.equal(data.channels.size, 4);
  await assert.rejects(decodeGuide(new Blob([new Uint8Array([31, 139, 3])])));
  const xmlWith = (declaration) => xml.replace('<tv ', declaration + '<tv ');
  assert.ok(parseGuide(xmlWith('<!DOCTYPE tv SYSTEM "xmltv.dtd">')));
  for (const bad of [
    xmlWith('<!DOCTYPE tv [<!ENTITY file SYSTEM "file:///sensitive">]>'),
    '<tv>',
    xml.replace('First', '&unknown;'),
    '<html/>',
  ]) {
    assert.throws(() => parseGuide(bad));
  }
  assert.throws(() => parseGuide(xml, 2));
  for (const bad of [
    '20260230010000',
    '20260101990000',
    '20260101120000 EDT',
    '20260101120000 +1563',
    '202601',
  ])
    assert.equal(instant(bad), null);
  const inferred = parseGuide(xml.replace(' stop="20261101013000 -0500"', ''));
  assert.equal(current(inferred.schedules.get('MetroNews.ca'), now).progress, 0.5);
  assert.equal(current(data.schedules.get('Nord.ca'), now - 1).item, undefined);
  const overlap = parseGuide(xml.replace('stop="20261101013000 -0500"', 'stop="20261101020000 -0500"'));
  assert.equal(overlap.overlaps, 1);
});

test('G03 · damaged or private guide snapshots cannot interrupt startup', () => {
  const valid = { updated: now, remember: true, data: parseGuide(xml) };
  assert.equal(restoreGuide(valid), valid);
  assert.equal(restoreGuide({ ...valid, url: 'https://example.org/guide?token=test' }), null);
  assert.equal(restoreGuide({ ...valid, data: { schedules: new Map() } }), null);
  valid.data.schedules.set('Nord.ca', [null]);
  assert.equal(restoreGuide(valid), null);
});
