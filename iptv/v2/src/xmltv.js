import { plutoKey, validRegions } from './guide-sources.js';
import sax from '../vendor/sax.js';
import { readText, InputError, publicURL, safeURL } from './catalogue.js';
export const GUIDE_LIMIT = 32 * 1024 * 1024;
export const HALF = 1800000;
export const HORIZON = 48 * 3600000;
export function instant(value) {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?(?:\s*(Z|UTC|[+-]\d{4}))?$/.exec(value || '');
  if (!m) return null;
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map((n) => Number(n || 0));
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  )
    return null;
  const zone = m[7];
  if (!zone || zone === 'Z' || zone === 'UTC') return +date;
  const h = Number(zone.slice(1, 3)),
    mins = Number(zone.slice(3));
  if (h > 14 || mins > 59 || (h === 14 && mins)) return null;
  return +date - (zone[0] === '-' ? -1 : 1) * (h * 60 + mins) * 60000;
}
function* parseChunks(xml, max = 100000, accepts) {
  if (new TextEncoder().encode(xml).length > GUIDE_LIMIT) throw new InputError('Guide exceeds 32 MiB.');
  if (/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(xml)) throw new InputError('Unsafe XML declarations.');
  const parser = sax.parser(true, { strictEntities: true, trim: false, xmlns: false });
  const channels = new Map(),
    schedules = new Map();
  let depth = 0,
    root = false,
    entry,
    field,
    text = '',
    total = 0,
    skipped = 0,
    overlaps = 0;
  parser.ondoctype = (decl) => {
    if (!/^\s*tv(?:\s+SYSTEM\s+["'][^"']+["'])?\s*$/i.test(decl))
      throw new InputError('Unsupported guide declaration.');
  };
  parser.onopentag = ({ name, attributes: a }) => {
    if (++depth > 30) throw new InputError('XML nesting is too deep.');
    if (depth === 1) {
      if (root || name !== 'tv') throw new InputError('Expected an XMLTV document.');
      root = true;
    }
    if (depth === 2) {
      if (name === 'channel') entry = { id: a.id };
      if (name === 'programme') {
        if (++total > max) throw new InputError('Too many programmes.');
        // Count every programme against the limit, even when only a small
        // set of reviewed regional channels is needed for this provider.
        if (accepts && !accepts(a.channel)) return;
        entry = {
          channel: a.channel,
          start: instant(a.start),
          end: instant(a.stop),
          badEnd: a.stop !== undefined && instant(a.stop) == null,
        };
      }
    }
    if (depth === 3 && entry && ['display-name', 'title', 'desc'].includes(name)) {
      field = name;
      text = '';
      if (name === 'title' && !entry.title) entry.lang = a.lang?.slice(0, 24);
    }
  };
  parser.ontext = parser.oncdata = (value) => {
    if (field) text = (text + value).slice(0, field === 'desc' ? 2000 : 512);
  };
  parser.onclosetag = (name) => {
    if (depth === 3 && field === name) {
      entry[name] ||= text.trim();
      field = null;
    }
    if (depth === 2 && entry) {
      if (name === 'channel' && entry.id && entry.id.length <= 512) {
        if (channels.size >= 100000) throw new InputError('Too many guide channels.');
        channels.set(entry.id, entry['display-name'] || entry.id);
      }
      if (name === 'programme') {
        const { channel, start, end, title, badEnd } = entry;
        if (
          !channel ||
          channel.length > 512 ||
          !title ||
          start == null ||
          badEnd ||
          (end !== null && end <= start)
        )
          skipped++;
        else {
          if (!schedules.has(channel)) schedules.set(channel, []);
          schedules.get(channel).push(entry);
        }
      }
      entry = null;
    }
    depth--;
  };
  for (let i = 0; i < xml.length; i += 32768) {
    parser.write(xml.slice(i, i + 32768));
    yield;
  }
  parser.close();
  if (!root || depth || !schedules.size) throw new InputError('No usable XMLTV programmes.');
  for (const [id, rows] of schedules) {
    if (!channels.has(id)) channels.set(id, id);
    rows.sort((a, b) => a.start - b.start);
    for (let i = 0; i < rows.length; i++) {
      const item = rows[i],
        next = rows[i + 1];
      if (!item.end && next && next.start > item.start && next.start - item.start <= 12 * 3600000)
        item.end = next.start;
      if (next && item.end > next.start) overlaps++;
    }
  }
  return { channels, schedules, skipped, overlaps };
}

export function parseGuide(xml, max, accepts) {
  const chunks = parseChunks(xml, max, accepts);
  let step;
  do {
    step = chunks.next();
  } while (!step.done);
  return step.value;
}

export async function decodeGuide(blob, accepts, signal) {
  signal?.throwIfAborted();
  if (blob.size > GUIDE_LIMIT) throw new InputError('Guide exceeds 32 MiB.');
  const header = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  let stream = blob.stream();
  if (header[0] === 31 && header[1] === 139) {
    if (!globalThis.DecompressionStream)
      throw new InputError('This browser cannot decompress gzip. Open an XML file.');
    stream = stream.pipeThrough(new DecompressionStream('gzip'), { signal });
  }
  const xml = await readText(new Response(stream), GUIDE_LIMIT);
  if (!signal) return parseGuide(xml, undefined, accepts);

  // When workers are blocked, leave time for playback, painting and Cancel.
  signal.throwIfAborted();
  const chunks = parseChunks(xml, undefined, accepts);
  let deadline = performance.now() + 12;
  for (;;) {
    const step = chunks.next();
    if (step.done) return step.value;
    if (performance.now() >= deadline) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      signal.throwIfAborted();
      deadline = performance.now() + 12;
    }
  }
}
// An invalid optional record must never prevent opening the main player.
export function restoreGuide(saved) {
  if (!saved?.remember || !Number.isFinite(saved.updated)) return null;
  if (saved.url && (!safeURL(saved.url) || !publicURL(saved.url))) return null;
  const { schedules, channels, providers } = saved.data || {};
  if (
    saved.regions !== undefined &&
    (saved.url || !validRegions(saved.regions) || !(providers instanceof Map))
  )
    return null;
  if (providers !== undefined && !saved.regions) return null;
  if (!(schedules instanceof Map) || !(channels instanceof Map)) return null;
  for (const [key, name] of channels)
    if (typeof key !== 'string' || typeof name !== 'string') return null;
  for (const [key, rows] of schedules) {
    if (!channels.has(key) || !Array.isArray(rows)) return null;
    for (const item of rows) {
      if (
        !Number.isFinite(item?.start) ||
        typeof item.title !== 'string' ||
        (item.end != null && !Number.isFinite(item.end))
      )
        return null;
    }
  }
  return saved;
}
export function guideKey(data, station, mappings = {}) {
  if (mappings[station.id]) return mappings[station.id];
  if (!data?.providers || data.schedules.has(station.external)) return station.external;
  return plutoKey(station);
}
export function listings(data, station, mappings = {}) {
  const key = guideKey(data, station, mappings);
  return key ? data?.schedules.get(key) || [] : [];
}
export function current(rows, now) {
  let low = 0,
    high = rows.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (rows[mid].start <= now) low = mid + 1;
    else high = mid;
  }
  let item;
  for (let i = low - 1; i >= 0; i--)
    if (now < rows[i].end) {
      item = rows[i];
      break;
    }
  return { item, next: rows[low], progress: item ? (now - item.start) / (item.end - item.start) : 0 };
}
export function prune(data, now) {
  if (!data) return;
  for (const [key, rows] of data.schedules) {
    const keep = rows.filter((r) => (r.end ?? r.start) > now && r.start < now + HORIZON * 2);
    if (keep.length) data.schedules.set(key, keep);
    else data.schedules.delete(key);
  }
}
