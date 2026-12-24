import test from 'node:test';
import assert from 'node:assert/strict';
import { Player } from '../src/player.js';
import { defaults, record } from '../src/storage.js';
import { freshFailure } from '../src/catalogue.js';

function rig(unsupported = false) {
  let now = 0,
    id = 0,
    active = 0,
    recovered = 0;
  const queue = new Map(),
    attempts = [],
    phases = [];
  const time = {
    now: () => now,
    set(fn, ms) {
      queue.set(++id, { fn, due: now + ms });
      return id;
    },
    clear: (key) => queue.delete(key),
  };
  function tick(ms) {
    const end = now + ms;
    while (true) {
      const next = [...queue].sort((a, b) => a[1].due - b[1].due)[0];
      if (!next || next[1].due > end) break;
      const [key, { fn, due }] = next;
      now = due;
      queue.delete(key);
      fn();
    }
    now = end;
  }
  const player = new Player(
    (target, send) => {
      if (unsupported) throw Error();
      assert.equal(++active, 1);
      attempts.push(send);
      return {
        name: 'Fake',
        start() {},
        dispose() {
          active--;
        },
        recover() {
          recovered++;
        },
        play() {},
        pause() {},
      };
    },
    (p) => phases.push(p.phase),
    time,
  );
  return {
    player,
    tick,
    phases,
    queue,
    attempts,
    send: (...args) => attempts.at(-1)(...args),
    active: () => active,
    recovered: () => recovered,
  };
}
const outage = { reason: 'Unreachable.', transient: true };
test('P02 · 30 tunes, delayed callbacks and stale promise rejections', async () => {
  const { player, attempts, send, queue, active } = rig();
  const delayed = [];
  for (let n = 0; n < 30; n++) {
    player.tune(n);
    const old = attempts.at(-1);
    if (n < 29)
      delayed.push(
        Promise.reject(Error()).catch(() => {
          old('error', outage);
          old('blocked');
          old('ended');
        }),
      );
  }
  send('playing', 0);
  assert.equal(player.success, false);
  send('progress', 0.25);
  await Promise.all(delayed);
  assert.equal(player.phase, 'Playing');
  assert.equal(player.target, 29);
  player.stop();
  send('error', outage);
  assert.equal(active(), 0);
  assert.equal(queue.size, 0);
  assert.equal(player.phase, 'Stopped');
});
test('P04 · two bounded retries, media recovery, cancellation, unknown error', () => {
  const { player, tick, send, attempts, queue, recovered } = rig();
  player.tune(1);
  send('error', outage);
  tick(999);
  assert.equal(attempts.length, 1);
  tick(1);
  send('error', outage);
  tick(2999);
  assert.equal(attempts.length, 2);
  tick(1);
  send('error', outage);
  tick(90000);
  assert.equal(attempts.length, 3);
  assert.equal(player.phase, 'Failed');
  player.tune(2);
  send('error', { media: true, reason: 'Media error' });
  assert.equal(recovered(), 1);
  send('error', { media: true, reason: 'Media error' });
  assert.equal(recovered(), 1);
  assert.equal(player.phase, 'Failed');
  player.tune(3);
  send('error', outage);
  player.stop();
  tick(60000);
  assert.equal(queue.size, 0);
  assert.equal(player.phase, 'Stopped');
  player.tune(4);
  send('error', { reason: 'Unknown' });
  assert.equal(player.detail, 'Unknown');
});
test('P04 · 15s progress, 40s ceiling, stable playback replenishes budget', () => {
  const { player, tick, send, attempts } = rig();
  player.tune(1);
  tick(14999);
  assert.equal(player.phase, 'Connecting');
  tick(1);
  assert.equal(player.phase, 'Reconnecting');
  tick(24999);
  assert.equal(attempts.length, 3);
  assert.equal(player.phase, 'Connecting');
  tick(1);
  assert.equal(player.phase, 'Failed');
  player.tune(2);
  send('error', outage);
  tick(1000);
  send('playing', 0);
  for (let i = 1; i <= 31; i++) {
    tick(1000);
    send('progress', i);
  }
  assert.equal(player.retry, 0);
  send('waiting');
  tick(599);
  assert.equal(player.phase, 'Playing');
  tick(1);
  assert.equal(player.phase, 'Buffering');
  send('progress', 32);
  assert.equal(player.phase, 'Playing');
});
test('P04 · blocked play, hidden, paused, unsupported and end', () => {
  const { player, tick, send, queue } = rig();
  player.tune(1);
  send('blocked');
  tick(90000);
  assert.equal(player.phase, 'Press play');
  player.play();
  send('playing', 0);
  send('progress', 1);
  send('hidden');
  tick(90000);
  send('visible');
  send('progress', 2);
  assert.equal(player.phase, 'Playing');
  player.pause();
  send('progress', 3);
  tick(45000);
  assert.equal(player.phase, 'Paused');
  player.play();
  send('ended');
  tick(90000);
  assert.equal(player.phase, 'Ended');
  assert.equal(queue.size, 0);
  const unsupported = rig(true);
  unsupported.player.tune(1);
  assert.match(unsupported.player.detail, /not supported/);
  assert.equal(unsupported.queue.size, 0);
});
test('P05 · 25 unique successes, clear and disable, transient failure expiry', () => {
  const prefs = defaults();
  for (let i = 1; i <= 30; i++) record(prefs, i, i);
  record(prefs, 9, 31);
  assert.equal(prefs.previous, 30);
  assert.equal(prefs.last, 9);
  assert.equal(prefs.recent.length, 25);
  assert.equal(new Set(prefs.recent.map((r) => r.id)).size, 25);
  prefs.history = false;
  record(prefs, 78, 32);
  assert.equal(prefs.last, 9);
  assert.ok(!freshFailure({ at: 0, failed: true }, 1800000));
});
