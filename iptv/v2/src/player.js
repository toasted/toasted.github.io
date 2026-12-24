// One session per tune. Each connection gets a second, shorter-lived generation.
export const timings = {
  connect: 15000,
  incident: 40000,
  stable: 30000,
  buffer: 600,
  waits: [1000, 3000],
};
const clock = {
  now: () => performance.now(),
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (id) => clearTimeout(id),
};

export class Player {
  constructor(factory, notify, time = clock) {
    this.factory = factory;
    this.notify = notify;
    this.time = time;
    this.generation = 0;
    this.attempt = 0;
    this.timers = new Map();
    this.phase = 'Ready';
    this.engine = '—';
  }
  emit(phase, detail = '') {
    this.phase = phase;
    this.detail = detail;
    this.notify(this);
  }
  cancel(name) {
    if (this.timers.has(name)) this.time.clear(this.timers.get(name));
    this.timers.delete(name);
  }
  after(name, delay, fn) {
    this.cancel(name);
    const token = this.attempt,
      generation = this.generation;
    this.timers.set(
      name,
      this.time.set(() => {
        if (token !== this.attempt || generation !== this.generation) return;
        this.timers.delete(name);
        fn();
      }, delay),
    );
  }
  detach() {
    this.attempt++;
    for (const key of this.timers.keys()) this.cancel(key);
    const old = this.connection;
    this.connection = null;
    old?.dispose();
  }
  stop(phase = 'Stopped') {
    this.generation++;
    this.detach();
    this.finished = this.time.now();
    this.emit(phase);
  }
  tune(target) {
    this.generation++;
    this.detach();
    this.target = target;
    this.started = this.time.now();
    this.finished = null;
    this.engine = '—';
    this.lastError = '';
    this.success = false;
    this.recovered = false;
    this.reconnects = 0;
    this.switched = false;
    this.retry = 0;
    this.since = this.started;
    this.connect();
  }
  connect() {
    const attempt = this.attempt;
    this.playing = false;
    this.suspended = false;
    this.hiddenAt = null;
    this.pendingError = null;
    this.lastTime = 0;
    this.emit('Connecting');
    this.arm();
    const send = (event, value) => {
      if (attempt === this.attempt) this.event(event, value);
    };
    try {
      const connection = this.factory(this.target, send);
      this.connection = connection;
      this.engine = connection.name;
      connection.start();
    } catch {
      send('error', { reason: 'This format is not supported in this browser.' });
    }
  }
  arm() {
    if (this.suspended) return;
    const now = this.time.now();
    this.since ??= now;
    this.after('total', Math.max(0, timings.incident - (now - this.since)), () =>
      this.fail('Recovery timed out.'),
    );
    this.after('progress', timings.connect, () =>
      this.recover({ transient: true, reason: 'No playback progress.' }),
    );
  }
  suspend(phase) {
    if (!this.connection) return;
    for (const key of this.timers.keys()) this.cancel(key);
    this.suspended = true;
    this.playing = false;
    this.idleAt = this.time.now();
    this.emit(phase);
  }
  play() {
    if (!this.connection || !this.suspended) return;
    if (this.since != null) this.since += this.time.now() - this.idleAt;
    if (this.pendingError) {
      const error = this.pendingError;
      this.pendingError = null;
      this.suspended = false;
      this.recover(error);
      return;
    }
    this.suspended = false;
    this.hiddenAt = null;
    this.pendingError = null;
    this.emit('Connecting');
    this.arm();
    this.connection.play();
  }
  pause() {
    if (!this.connection || this.suspended) return;
    this.suspend('Paused');
    this.connection.pause();
  }
  event(event, value) {
    if (event === 'error') {
      if (this.suspended) {
        this.pendingError = value;
        return;
      }
      return this.recover(value);
    }
    if (event === 'ended') return this.stop('Ended');
    if (event === 'blocked') return this.suspend('Press play');
    if (event === 'hidden' && !this.suspended) {
      this.hiddenAt = this.time.now();
      for (const key of this.timers.keys()) this.cancel(key);
      return;
    }
    if (event === 'visible' && this.hiddenAt != null) {
      if (this.since != null) this.since += this.time.now() - this.hiddenAt;
      this.hiddenAt = null;
      this.arm();
      return;
    }
    if (this.suspended) return;
    if (event === 'paused') return this.suspend('Paused');
    if (event === 'playing') {
      this.playing = true;
      this.lastTime = value || 0;
    }
    if (event === 'waiting' || event === 'seeking') {
      if (this.since == null) this.since = this.time.now();
      if (!this.timers.has('total'))
        this.after('total', Math.max(0, timings.incident - (this.time.now() - this.since)), () =>
          this.fail('Recovery timed out.'),
        );
      this.cancel('stable');
      if (!this.timers.has('buffer')) this.after('buffer', timings.buffer, () => this.emit('Buffering'));
    }
    if (event !== 'progress' || !this.playing || value <= this.lastTime || this.hiddenAt != null) return;
    this.lastTime = value;
    this.cancel('buffer');
    this.cancel('total');
    if (!this.timers.has('stable'))
      this.after('stable', timings.stable, () => {
        this.since = null;
        this.retry = 0;
      });
    this.after('progress', timings.connect, () => {
      this.since ??= this.time.now() - timings.connect;
      this.recover({ transient: true, reason: 'Playback stalled.' });
    });
    if (this.phase !== 'Playing') {
      this.success = true;
      this.emit('Playing');
    }
  }
  fail(reason) {
    this.lastError = reason;
    this.detach();
    const fallback = !this.switched && this.alternative?.(this.target, reason);
    if (fallback && this.time.now() - (this.since ?? this.time.now()) < timings.incident) {
      this.target = fallback;
      this.switched = true;
      this.success = false;
      this.connect();
      return;
    }
    this.finished = this.time.now();
    this.emit('Failed', reason);
  }
  recover({ reason, transient = false, media = false }) {
    this.since ??= this.time.now();
    const remaining = timings.incident - (this.time.now() - this.since);
    this.lastError = reason;
    const wait = timings.waits[this.retry];
    if (remaining <= 0 || wait == null) return this.fail(reason);
    if (media && !this.recovered && this.connection?.recover) {
      this.recovered = true;
      this.retry++;
      this.playing = false;
      this.cancel('stable');
      this.emit('Buffering');
      this.arm();
      try {
        this.connection.recover();
      } catch {
        this.fail(reason);
      }
      return;
    }
    if (!transient || remaining <= wait) return this.fail(reason);
    this.retry++;
    this.detach();
    this.reconnects++;
    this.emit('Reconnecting', reason);
    this.after('retry', wait, () => this.connect());
  }
}

// Native events, promises and HLS callbacks all go through the attempt guard above.
export function mediaFactory(video, Hls = globalThis.Hls, test) {
  return ({ variant }, send) => {
    const url = variant.url;
    const direct = /\.(mp4|m4v|webm|ogg|mp3|m4a|wav)$/i.test(new URL(url).pathname);
    const native =
      direct ||
      (!!video.canPlayType('application/vnd.apple.mpegurl') &&
        (/Apple/.test(navigator.vendor) || !Hls?.isSupported()));
    if (!native && !Hls?.isSupported()) throw Error();
    let hls,
      disposed = false,
      attached = false,
      paused = false;
    const listeners = new AbortController();
    const on = (node, name, callback) =>
      node.addEventListener(name, callback, { signal: listeners.signal });
    function play() {
      if (disposed || paused) return;
      video.play().catch((err) => {
        if (disposed || paused || err.name === 'AbortError') return;
        if (err.name === 'NotAllowedError') send('blocked');
        else send('error', { reason: 'This stream could not be played.' });
      });
    }
    function start() {
      const current = () =>
        !disposed && attached && (native ? video.currentSrc === url : video.src.startsWith('blob:'));
      on(video, 'playing', () => {
        if (current() && !video.paused) send('playing', video.currentTime);
      });
      on(video, 'timeupdate', () => {
        if (current() && !video.paused && !video.seeking) send('progress', video.currentTime);
      });
      for (const name of ['waiting', 'stalled', 'seeking'])
        on(video, name, () => {
          if (current() && !video.paused) send(name === 'seeking' ? 'seeking' : 'waiting');
        });
      on(video, 'pause', () => {
        if (current() && video.paused && !video.ended && !video.error && video.readyState >= 2)
          send('paused');
      });
      on(video, 'ended', () => {
        if (current() && video.ended) send('ended');
      });
      on(document, 'visibilitychange', () => send(document.hidden ? 'hidden' : 'visible'));
      if (native) {
        attached = true;
        on(video, 'error', () => {
          if (!current() || !video.error) return;
          send('error', {
            reason:
              video.error.code === 4
                ? 'Unsupported or unavailable media.'
                : 'Playback failed on this device.',
            transient: video.error.code === 2,
          });
        });
        video.src = url;
        play();
        return;
      }
      hls = new Hls({
        enableWorker: true,
        debug: false,
        backBufferLength: test ? 0 : 30,
        ...(test
          ? {
              startLevel: 0,
              maxBufferLength: 2,
              maxMaxBufferLength: 4,
              maxBufferSize: 1048576,
              lowLatencyMode: false,
            }
          : {}),
        xhrSetup: (_xhr, uri) => {
          if (test && !test.allowed(uri)) throw Error();
          const target = new URL(uri);
          if (
            target.username ||
            target.password ||
            (target.protocol !== 'https:' &&
              !(
                target.origin === location.origin &&
                ['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname)
              ))
          )
            throw Error();
        },
      });
      hls.on(Hls.Events.ERROR, (_, error) => {
        if (disposed) return;
        const code = error.response?.code;
        const missing = [401, 403, 404, 410, 451].includes(code) || (test && code >= 400);
        if (!error.fatal && !missing) return;
        const manifest = error.details?.startsWith('manifest');
        const part = error.details?.startsWith('frag');
        const resource = manifest ? 'Playlist' : part ? 'Media segment' : 'Stream';
        const transient =
          error.type === Hls.ErrorTypes.NETWORK_ERROR &&
          (!code || code >= 500) &&
          !/parsing/i.test(error.details);
        send('error', {
          code,
          reason: missing
            ? resource + ' unavailable (HTTP ' + code + ').'
            : resource + ' could not be played.',
          media: error.type === Hls.ErrorTypes.MEDIA_ERROR,
          transient,
        });
      });
      hls.on(Hls.Events.MEDIA_ATTACHED, () => {
        attached = true;
      });
      hls.on(Hls.Events.MANIFEST_PARSED, play);
      hls.loadSource(url);
      hls.attachMedia(video);
    }
    return {
      get hls() {
        return hls;
      },
      name: native ? 'Native' : 'HLS.js / MSE',
      start,
      play: () => {
        paused = false;
        play();
      },
      pause: () => {
        paused = true;
        video.pause();
      },
      recover: native ? null : () => hls.recoverMediaError(),
      dispose() {
        disposed = true;
        listeners.abort();
        hls?.destroy();
        video.pause();
        video.removeAttribute('src');
        video.load();
      },
    };
  };
}
