import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogue, parse, search } from '../src/catalogue.js';
import { Sources } from '../src/sources.js';
import { ChannelHealth, scanPlan, playbackState } from '../src/health.js';
import { eligible, quickCheck, checkFeed, Scan, verifyPlayback } from '../src/scanner.js';

// All addresses are synthetic. Transport tests inject local Response or media doubles.
const url = 'https://media.example.invalid/demo.m3u8';
const list = (id, entries, remember = true) => ({
  id,
  namespace: id,
  label: id,
  enabled: true,
  remember,
  data: parse(
    '#EXTM3U\n' + entries.map(([name, feed]) => '#EXTINF:-1,' + name + '\n' + feed).join('\n'),
    { base: url },
  ),
});
function setup(
  items = [
    list('CA', [
      ['One', 'one'],
      ['One', 'two'],
      ['Two', 'three'],
    ]),
  ],
) {
  let time = 1000000000;
  const saved = [];
  const health = new ChannelHealth(
    null,
    (record) => saved.push(structuredClone(record)),
    () => time,
  );
  health.index(items);
  const stations = catalogue(items);
  const feeds = stations.flatMap((s) => s.variants);
  const plan = (scope = 'all', stars = []) => scanPlan(stations, scope, stars, health);
  return { health, items, stations, feeds, saved, plan, advance: (ms) => (time += ms) };
}
const noop = () => {};
test('Network results stay separate and late playback events cannot cross profiles', () => {
  const {
    health,
    feeds: [feed],
  } = setup();
  const home = health.active;
  assert.equal(health.remember, false);
  health.observe(feed, 'Failed');
  assert.ok(health.change(' US VPS '));
  assert.equal(health.active.name, 'US VPS');
  assert.equal(health.state(feed), 'Untested');
  assert.equal(health.change('home'), false);
  assert.equal(health.change('https://example.invalid'), false);
  assert.ok(health.change('New York', health.active));
  health.observe(feed, 'Working');
  health.observe(feed, 'Restricted', home);
  assert.equal(health.state(feed), 'Working');
  health.remove();
  assert.equal(health.state(feed), 'Failed');
  health.remove();
  assert.equal(health.profiles.length, 1);
});
test('Playback survives a successful quick check, and all classifications expire on schedule', () => {
  const minute = 60000;
  for (const [state, ttl] of Object.entries({
    Working: 1440,
    Reachable: 360,
    Restricted: 30,
    Failed: 30,
    Unclear: 30,
  })) {
    const {
      health,
      feeds: [feed],
      advance,
    } = setup();
    health.observe(feed, state);
    advance(ttl * minute - 1);
    if (state === 'Working') health.observe(feed, 'Reachable');
    assert.equal(health.state(feed), state);
    advance(1);
    assert.equal(health.state(feed), 'Untested');
    assert.ok(health.prune());
    assert.equal(health.active.records.size, 0);
  }
});
test('Only saved public feeds survive reload and opting out clears saved results', () => {
  const { health, items, feeds, saved } = setup([
    list('CA', [
      ['Public', 'one'],
      ['Temporary', 'two?token=demo'],
    ]),
    list('Session', [['Session', 'three']], false),
  ]);
  for (const feed of feeds) health.observe(feed, 'Working');
  health.flush();
  assert.equal(saved.length, 0);
  health.save();
  assert.equal(saved.at(-1).profiles[0].records.size, 0);
  health.remember = true;
  health.save();
  const snapshot = saved.at(-1);
  const id = items[0].data.rows[0].hint;
  assert.deepEqual([...snapshot.profiles[0].records.keys()], [id]);
  assert.doesNotMatch(
    JSON.stringify(snapshot, (_, v) => (v instanceof Map ? [...v] : v)),
    /https|demo|Public|Session|token/,
  );
  const reloaded = new ChannelHealth(snapshot, (r) => saved.push(r), health.now);
  const sources = new Sources(items, () => reloaded.index(items));
  sources.replace(
    items[0],
    list('CA', [
      ['Public', 'one'],
      ['Other', 'four'],
    ]).data,
  );
  assert.equal(reloaded.state(catalogue(items)[0].variants[0]), 'Untested');
  assert.equal(reloaded.state(catalogue(items).find((s) => s.name === 'Public').variants[0]), 'Working');
  sources.replace(items[0], list('CA', [['Public', 'replacement']]).data);
  reloaded.flush();
  assert.equal(reloaded.active.records.size, 0);
  assert.equal(saved.at(-1).profiles[0].records.size, 0);
  reloaded.observe(catalogue(items)[0].variants[0], 'Working');
  reloaded.remember = false;
  reloaded.save();
  assert.equal(saved.at(-1).profiles[0].records.size, 0);
});
test('Scan scopes use exact URLs once, exclude disabled lists and respect favourite and retry boundaries', async () => {
  const one = list('CA', [
    ['One', 'one'],
    ['One', 'two'],
  ]);
  const two = list('US', [
    ['Shared', 'one'],
    ['Other', 'three'],
  ]);
  const { health, plan, stations } = setup([
    one,
    two,
    { ...list('UK', [['Off', 'off']]), enabled: false },
  ]);
  assert.equal(plan().length, 3);
  assert.equal(plan('US').length, 2);
  assert.equal(plan('stars', [stations.find((s) => s.name === 'One').id]).length, 2);
  assert.equal(plan('stars').length, 0);
  assert.equal(plan('retry').length, 0);
  const contacted = [];
  const scan = new Scan(plan(), health, noop, {
    gap: 0,
    probe: async (address) => {
      contacted.push(address);
      return address.endsWith('two') ? 'Working' : 'Restricted';
    },
  });
  await scan.start();
  assert.equal(scan.phase, 'Complete');
  assert.equal(new Set(contacted).size, 3);
  assert.equal(contacted.length, 3);
  assert.equal(plan('retry').length, 2);
  const shared = plan().find((p) => p.variants.length === 2);
  for (const feed of shared.variants) assert.equal(health.state(feed), 'Restricted');
});
test('Hiding is temporary, keeps alternatives and favourites, permits explicit status filters and leaves unclear visible', () => {
  const {
    health,
    feeds: [bad, good, denied],
    stations,
    advance,
  } = setup();
  const stars = stations.map((s) => s.id);
  const options = {
    health,
    stars,
    view: 'stars',
    hideFailed: true,
    get now() {
      return health.now();
    },
  };
  health.observe(bad, 'Failed');
  health.observe(good, 'Working');
  health.observe(denied, 'Restricted');
  const visible = search(stations, options);
  assert.deepEqual(
    visible.map((r) => r.variants.map((v) => v.variant)),
    [[good]],
  );
  for (const state of ['Failed', 'Restricted'])
    assert.equal(search(stations, { ...options, filters: { status: [state] } }).length, 1);
  health.observe(denied, 'Unclear');
  assert.equal(search(stations, options).length, 2);
  advance(1800000);
  assert.equal(search(stations, options)[0].variants.length, 2);
  assert.equal(stars.length, 2);
});
test('Checks skip insecure, credentialed, LAN and foreign loopback links', async () => {
  const origin = 'http://127.0.0.1:8765';
  assert.equal(eligible(origin + '/demo.m3u8', origin), true);
  assert.equal(eligible(url), true);
  for (const u of [
    'http://media.example.invalid',
    'https://user:pass@media.example.invalid',
    'https://router',
    'https://x.local',
    'https://192.168.3.2',
    'https://169.254.1.1',
    'https://10.0.0.2',
    'https://172.16.0.1',
    'https://100.96.0.1',
    'https://[::1]',
    'https://[fc00::1]',
    'http://localhost:1234/demo',
    'invalid',
  ]) {
    assert.equal(eligible(u, origin), false, u);
    let requested = false;
    assert.equal(
      await checkFeed(u, new AbortController().signal, undefined, async () => {
        requested = true;
      }),
      'Unclear',
    );
    assert.equal(requested, false);
  }
});
test('Quick checks distinguish media responses, restrictions, ambiguous failures and backoff', async () => {
  const signal = new AbortController().signal;
  for (const [code, state] of [
    [401, 'Restricted'],
    [403, 'Restricted'],
    [451, 'Restricted'],
    [404, 'Failed'],
    [410, 'Failed'],
    [503, 'Failed'],
    [429, 'Limited'],
    [302, 'Unclear'],
  ]) {
    const result = await quickCheck(url, signal, async () => new Response('', { status: code }));
    assert.equal(result, state);
  }
  assert.equal(playbackState('Playlist unavailable (HTTP 403).'), 'Restricted');
  assert.equal(playbackState('Media segment unavailable (HTTP 404).'), 'Failed');
  assert.equal(playbackState('Playback stalled.'), 'Unclear');
  for (const [data, type, state] of [
    ['#EXTM3U\n#EXT-X-TARGETDURATION:10', 'application/vnd.apple.mpegurl', 'Reachable'],
    ['#EXTM3U\n#EXTINF:-1,Directory entry', 'text/plain', 'Unclear'],
    ['<html>Sign in</html>', 'video/mp4', 'Unclear'],
    ['video bytes', 'video/mp4', 'Reachable'],
    ['#EXTM3U\n' + ' '.repeat(17000) + '\n#EXT-X-STREAM-INF:100', 'text/plain', 'Unclear'],
  ]) {
    const result = await quickCheck(url, signal, async (address, options) => {
      assert.equal(address, url);
      assert.equal(options.signal, signal);
      assert.equal(options.cache, 'no-store');
      assert.equal(options.redirect, 'manual');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.referrerPolicy, 'no-referrer');
      return new Response(data, { headers: { 'content-type': type } });
    });
    assert.equal(result, state);
  }
  let cancelled = false;
  const body = new ReadableStream({
    start(c) {
      for (const part of ['#EXTM3', 'U\n#EXT-X-STREAM-INF:200\n'])
        c.enqueue(new TextEncoder().encode(part));
    },
    cancel() {
      cancelled = true;
    },
  });
  assert.equal(await quickCheck(url, signal, async () => new Response(body)), 'Reachable');
  assert.equal(cancelled, true);
  assert.equal(
    await checkFeed(url, signal, undefined, async () => {
      throw Error('Blocked');
    }),
    'Unclear',
  );
});
test('Muted playback needs a playing event and advancing media, and always releases resources', async () => {
  for (const end of ['error', 'abort', 'blocked', 'progress']) {
    const controller = new AbortController();
    const video = {};
    let disposeCount = 0;
    const engine = () => (_, send) => ({
      start() {
        send('progress', 7);
        send('playing', 7);
        send('progress', 7);
        if (end === 'abort') controller.abort();
        else send(end, end === 'error' ? { code: 451 } : 8);
        send('progress', 9);
      },
      dispose() {
        disposeCount++;
      },
    });
    const result = await verifyPlayback(url, controller.signal, video, engine);
    assert.equal(result, end === 'progress' ? 'Working' : end === 'error' ? 'Restricted' : 'Unclear');
    assert.equal(video.muted, true);
    assert.equal(video.playsInline, true);
    assert.equal(disposeCount, 1);
  }
});
test('Pause restarts only the unfinished feed and cancel ignores late responses', async () => {
  const { plan, health, feeds } = setup();
  const calls = [];
  function probe(url, signal) {
    return new Promise((resolve) => calls.push({ url, signal, resolve }));
  }
  const scan = new Scan(plan(), health, noop, { gap: 0, probe });
  const first = scan.start();
  await scan.start();
  assert.equal(calls.length, 1);
  calls[0].resolve('Working');
  await Promise.resolve();
  scan.pause();
  assert.equal(calls[1].signal.aborted, true);
  const resumed = scan.start();
  assert.equal(calls[2].url, calls[1].url);
  calls[1].resolve('Failed');
  await first;
  assert.equal(health.state(feeds[1]), 'Untested');
  scan.cancel();
  calls[2].resolve('Working');
  await resumed;
  assert.equal(scan.phase, 'Cancelled');
  assert.equal(scan.position, 1);
  assert.equal(health.state(feeds[0]), 'Working');
  assert.equal(health.state(feeds[1]), 'Untested');
  assert.equal(calls.length, 3);
});
test('Rate limits pause the queue and a changed profile cannot resume it', async () => {
  const { plan, health } = setup();
  const scan = new Scan(plan(), health, noop, { gap: 0, probe: async () => 'Limited' });
  await scan.start();
  assert.equal(scan.phase, 'Paused');
  assert.equal(scan.position, 0);
  assert.equal(health.active.records.size, 0);
  health.change('VPS');
  await scan.start();
  assert.equal(scan.phase, 'Cancelled');
});
