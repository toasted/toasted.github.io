import test from 'node:test';
import assert from 'node:assert/strict';
import { backup, validateBackup, prepareRestore, MAX_BACKUP } from '../src/backup.js';
import { defaults, restore, snapshot } from '../src/storage.js';
import { builtins, TTL, Sources } from '../src/sources.js';
import { choices, compatible, measurements, SleepTimer } from '../src/media.js';
import { Player } from '../src/player.js';

test('U01 · backup has an allowlist, strict size, version and schema, no automatic loads', () => {
  const prefs = defaults(),
    id = 'custom-' + crypto.randomUUID();
  const [first, hidden, temp] = ['Station', 'Other', 'PrivateLabel'].map((v, i) =>
    JSON.stringify([i === 2 ? 'session' : id, 'id', v]),
  );
  prefs.stars = [first, temp];
  prefs.hidden = [hidden];
  prefs.recent = [{ id: first, time: 2 }];
  prefs.mappings = { [first]: 'BBC', [temp]: 'Secret' };
  const sources = [
    { id, label: 'Public', url: 'https://example.org/list.m3u', remember: true },
    { id: 'session', label: 'PrivateLabel', url: 'https://example.org?token=abc', remember: false },
  ];
  const text = JSON.stringify(backup(prefs, sources));
  assert.doesNotMatch(text, /PrivateLabel|token|Secret|https:|recent/);
  const data = validateBackup(JSON.stringify(backup(prefs, sources, true)));
  const plan = prepareRestore(data, defaults(), []);
  assert.equal(plan.added[0].enabled, false);
  assert.deepEqual(plan.next.stars, [first]);
  assert.deepEqual(plan.next.hidden, [hidden]);
  assert.equal(plan.next.mappings[first], 'BBC');
  assert.equal(prepareRestore(data, prefs, [{ ...sources[0], label: 'Conflict' }]).conflicts.length, 1);
  for (const bad of [
    {},
    { ...data, version: 2 },
    { ...data, stars: [7] },
    { ...data, settings: { ...data.settings, volume: '0.5' } },
    { ...data, sources: [{ ...data.sources[0], url: 'javascript:bad' }] },
    { ...data, sources: [{ ...data.sources[0], url: 'https://example.org/list?token=abc' }] },
  ]) {
    assert.throws(() => validateBackup(JSON.stringify(bad)));
  }
  assert.throws(() => validateBackup(' '.repeat(MAX_BACKUP + 1)));
});
test('U02 · quality, audio and captions adapters and unavailable controls', () => {
  const hls = {
    levels: [{ height: 480 }, { height: 720 }],
    autoLevelEnabled: true,
    audioTracks: [{ lang: 'eng' }, { lang: 'fra' }],
    audioTrack: 0,
    subtitleTracks: [{ name: 'French' }],
    subtitleTrack: -1,
  };
  const controls = choices({}, hls);
  assert.equal(controls.length, 3);
  controls[0].set(2);
  controls[1].set(1);
  controls[2].set(1);
  assert.deepEqual([hls.currentLevel, hls.audioTrack, hls.subtitleTrack], [1, 1, 0]);
  controls[0].set(0);
  assert.equal(hls.currentLevel, -1);
  assert.deepEqual(choices({}, null), []);
  const v = { textTracks: [{ kind: 'subtitles', mode: 'hidden' }] };
  choices(v, null)[0].set(1);
  assert.equal(v.textTracks[0].mode, 'showing');
});
test('U02 · sleep deadline survives hidden time and cancel', () => {
  let now = 0,
    stops = 0,
    remaining;
  const t = new SleepTimer(
    () => stops++,
    (n) => (remaining = n),
    { now: () => now, set: () => 1, clear: () => {} },
  );
  t.set(90);
  t.set(0);
  now += 100 * 60000;
  t.check();
  assert.equal(stops, 0);
  t.set(15);
  now += 14 * 60000;
  t.check();
  assert.equal(remaining, 1);
  now += 120000;
  t.check();
  t.check();
  assert.equal(stops, 1);
});
test('U03 · failover limited to one compatible edition within original ceiling', () => {
  let now = 0,
    send;
  const p = new Player(
    (target, cb) => {
      send = cb;
      return { start() {}, dispose() {} };
    },
    () => {},
    { now: () => now, set: () => 1, clear: () => {} },
  );
  const m = { source: 'CA', builtin: true, language: ['eng'] };
  const variant = { url: 'https://example.org/a' };
  const target = {
    m,
    variant,
    row: {
      variants: [
        { variant, memberships: [m] },
        { variant: { url: 'https://example.org/b' }, memberships: [{ ...m, language: ['fra'] }] },
      ],
    },
  };
  assert.equal(compatible(target, new Set(['CA'])), -1);
  target.row.variants[1].memberships = [m];
  assert.equal(compatible(target, new Set()), -1);
  assert.equal(compatible(target, new Set(['CA'])), 1);
  p.alternative = () => target;
  p.tune(target);
  now = 39000;
  send('error', { reason: 'Failed' });
  assert.ok(p.switched);
  assert.equal(p.since, 0);
  send('error', { reason: 'Failed' });
  assert.equal(p.phase, 'Failed');
  p.tune(target);
  now += 41000;
  send('error', { reason: 'Failed' });
  assert.equal(p.switched, false);
  const last = {};
  let n = 1;
  const video = { getVideoPlaybackQuality: () => ({ totalVideoFrames: n, droppedVideoFrames: 1 }) };
  measurements(video, p, last, 0);
  n = 25;
  assert.equal(measurements(video, p, last, 1000)['Measured FPS'], '24.0');
});
test('U05 · disabled built-ins survive reload. Only stale enabled snapshots refresh', async () => {
  const items = structuredClone(builtins);
  const now = TTL + 1000;
  items.forEach((s) => (s.success = now));
  items[0].enabled = false;
  items[0].success = 1;
  items[1].success = 1;
  const saved = restore(items.map(snapshot), builtins).items;
  assert.equal(saved[0].enabled, false);
  const calls = [];
  await new Sources(saved, () => {}, {
    now: () => now,
    load: async (s) => {
      calls.push(s.id);
      return { rows: [] };
    },
  }).startup();
  assert.deepEqual(calls, ['US']);
});

test('U05 · M2 preferences gain defaults and corrupt newer settings fail validation', () => {
  const previous = defaults();
  for (const field of [
    'zone',
    'offline',
    'tvMode',
    'hidden',
    'mappings',
    'startLast',
    'autoSwitch',
    'hideFailed',
  ])
    delete previous[field];
  const load = (value) => restore([{ id: 'preferences', value }], builtins).prefs;
  assert.deepEqual(load(previous), defaults());
  for (const data of [{ zone: 'NoSuchCity' }, { mappings: null }, { tvMode: 'true' }, { hidden: [7] }])
    assert.throws(() => load({ ...previous, ...data }));
});
