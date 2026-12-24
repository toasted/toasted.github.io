import { decodeGuide, GUIDE_LIMIT, prune } from './xmltv.js';
import { InputError, publicURL, safeURL } from './catalogue.js';
import { regions, validRegions, addFeed } from './guide-sources.js';

async function read({ file, url, accepts }, signal) {
  let blob = file,
    canSave = true;
  if (url) {
    if (!safeURL(url)) throw new InputError('Use an HTTPS guide URL.');
    const response = await fetch(url, {
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
        : AbortSignal.timeout(15000),
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
    if (!response.ok || !safeURL(response.url))
      throw new InputError('Cannot read this guide. Check access and connectivity.');
    canSave = publicURL(url) && publicURL(response.url);
    const reader = response.body.getReader(),
      parts = [];
    let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > GUIDE_LIMIT) throw new InputError('Guide exceeds 32 MiB.');
        parts.push(value);
      }
    } finally {
      reader.cancel().catch(() => {});
    }
    blob = new Blob(parts);
  }
  const result = await decodeGuide(blob, accepts, signal);
  return { result, canSave };
}

async function regional(ids, now, progress, signal) {
  if (!validRegions(ids)) throw new InputError('Choose at least one region.');
  const feeds = regions.filter((r) => ids.includes(r.id)).flatMap((r) => r.feeds);
  const result = {
    channels: new Map(),
    schedules: new Map(),
    providers: new Map(),
    skipped: 0,
    overlaps: 0,
  };
  const failed = [];
  let canSave = true;
  // Process each feed separately to bound the working set on phones.
  for (const [index, feed] of feeds.entries()) {
    signal?.throwIfAborted();
    progress('Reading ' + feed.name + ' · ' + (index + 1) + ' of ' + feeds.length);
    try {
      const { result: data, canSave: safe } = await read(feed, signal);
      prune(data, now);
      if (!addFeed(result, feed, data)) failed.push(feed.name);
      else canSave &&= safe;
    } catch {
      signal?.throwIfAborted();
      failed.push(feed.name);
    }
  }
  if (!result.schedules.size)
    throw new InputError(
      'No current listings were available from the selected guides. Try again later or use your own XMLTV file.',
    );
  return { result, canSave, failed };
}

// Both paths use exactly the same source checks, size limits and parser.
// A provider or XML error is a normal result and must not trigger a second download.
export async function readGuide(input, progress, signal) {
  try {
    signal?.throwIfAborted();
    return input.regions
      ? await regional(input.regions, input.now, progress, signal)
      : await read(input, signal);
  } catch (e) {
    return {
      error:
        e instanceof InputError
          ? e.message
          : 'Cannot read this guide. Check XMLTV format, compression and access.',
    };
  }
}
