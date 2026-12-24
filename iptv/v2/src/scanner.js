import { mediaFactory } from './player.js';
import { loopback } from './catalogue.js';

// Scan only public HTTPS playlist entries. Development fixtures must use the
// same loopback origin as the player. Never guess hosts, paths or ports.
export function eligible(value, origin = globalThis.location?.origin) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  const host = url.hostname.replace(/\.$/, '');
  if (loopback(host)) return url.origin === origin;
  if (
    url.protocol !== 'https:' ||
    !host.includes('.') ||
    /\.(local|localhost|internal|lan|home|arpa)$/.test(host)
  )
    return false;
  if (/^\d+\./.test(host) && /^[.\d]+$/.test(host)) {
    const [a, b] = host.split('.').map(Number);
    if (
      [0, 10, 127].includes(a) ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && [18, 19].includes(b))
    )
      return false;
  }
  return true;
}

function httpStatus(code) {
  if ([401, 403, 451].includes(code)) return 'Restricted';
  if (code === 429) return 'Limited';
  return [404, 410].includes(code) || code >= 500 ? 'Failed' : 'Unclear';
}

export async function quickCheck(url, signal, fetcher = fetch) {
  const response = await fetcher(url, {
    signal,
    // Avoid following an untrusted playlist redirect to a local or private host.
    redirect: 'manual',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
  });
  const reader = response.body?.getReader();
  try {
    if (!response.ok) return httpStatus(response.status);
    if (!reader || (response.url && !eligible(response.url))) return 'Unclear';
    const type = response.headers.get('content-type') || '';
    if (/text\/html/i.test(type)) return 'Unclear';
    const decoder = new TextDecoder();
    let text = '',
      remaining = 16384;
    while (remaining > 0) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, remaining);
      remaining -= chunk.length;
      text += decoder.decode(chunk, { stream: true });
      if (
        /^\s*#EXTM3U\b/i.test(text) &&
        /^#EXT-X-(?:TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE|PART-INF):/im.test(text)
      )
        return 'Reachable';
      if (/^\s*</.test(text)) return 'Unclear';
      if (/^video\/|^audio\/(?!.*mpegurl)/i.test(type) && chunk.length) return 'Reachable';
      if (text.length >= 32 && !/^\s*#EXTM3U/i.test(text)) break;
    }
    return 'Unclear';
  } finally {
    reader?.cancel().catch(() => {});
  }
}

// This short, muted test uses the player's real engine but never its history,
// favourites, selected channel or retry loop. The caller owns the test element.
export function verifyPlayback(url, signal, video, engine = mediaFactory) {
  return new Promise((resolve) => {
    let connection,
      start,
      done = false;
    function finish(state) {
      if (done) return;
      done = true;
      signal.removeEventListener('abort', abort);
      connection?.dispose();
      resolve(state);
    }
    const abort = () => finish('Unclear');
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    try {
      connection = engine(video, globalThis.Hls, { allowed: eligible })(
        { variant: { url } },
        (event, value) => {
          if (event === 'playing') start = value;
          if (event === 'progress' && start != null && value > start) finish('Working');
          if (event === 'error') finish(httpStatus(value.code));
          if (['blocked', 'ended', 'hidden'].includes(event)) finish('Unclear');
        },
      );
      connection.start();
    } catch {
      finish('Unclear');
    }
  });
}

function wait(ms, signal) {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
  });
}

export async function checkFeed(url, signal, video, check = video ? verifyPlayback : quickCheck) {
  if (!eligible(url)) return 'Unclear';
  for (let n = 0; n < 2; n++) {
    signal.throwIfAborted();
    const timeout = AbortSignal.timeout(video ? 12000 : 6500);
    let state;
    try {
      state = await check(url, AbortSignal.any([signal, timeout]), video);
    } catch {
      state = 'Unclear';
    }
    signal.throwIfAborted();
    if (timeout.aborted) return 'Unclear';
    if (state !== 'Failed' || n === 1) return state;
    await wait(850, signal);
  }
}

// A single worker keeps bandwidth predictable. Pausing aborts the unfinished
// request. Resuming starts at that same feed without repeating completed ones.
export class Scan {
  constructor(plan, health, notify, { video, probe = checkFeed, gap = 300 } = {}) {
    Object.assign(this, { plan, health, notify, video, probe, gap });
    this.route = health.active;
    this.position = 0;
    this.phase = 'Ready';
  }
  pause(message = 'Paused') {
    if (this.phase !== 'Scanning') return;
    this.controller.abort();
    this.phase = 'Paused';
    this.message = message;
    this.health.flush();
    this.notify(this);
  }
  cancel() {
    if (this.phase === 'Complete' || this.phase === 'Cancelled') return;
    this.controller?.abort();
    this.phase = 'Cancelled';
    this.health.flush();
    this.notify(this);
  }
  async start() {
    if (!['Ready', 'Paused'].includes(this.phase)) return;
    if (this.route !== this.health.active) return this.cancel();
    this.controller = new AbortController();
    const { signal } = this.controller;
    this.phase = 'Scanning';
    while (this.position < this.plan.length) {
      this.notify(this);
      const target = this.plan[this.position];
      let state;
      try {
        state = await this.probe(target.variant.url, signal, this.video);
      } catch {
        state = 'Unclear';
      }
      if (signal.aborted) return;
      if (this.route !== this.health.active) return this.cancel();
      if (state === 'Limited') return this.pause('The provider asked us to slow down. Resume later.');
      for (const variant of target.variants) {
        // CORS or a redirect can block a quick check of a playable stream.
        if (!this.video && state === 'Unclear' && this.health.state(variant) === 'Working') continue;
        this.health.observe(variant, state, this.route);
      }
      this.position++;
      if (this.position < this.plan.length && this.gap) await wait(this.gap, signal);
      if (signal.aborted) return;
    }
    this.phase = 'Complete';
    this.health.flush();
    this.notify(this);
  }
}
