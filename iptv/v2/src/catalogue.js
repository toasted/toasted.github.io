// The browser and Node tests use the same parser. Nothing in the playlist is executable.
export const LIMIT = { bytes: 10 * 1024 * 1024, rows: 50000, line: 32768, ms: 15000 };
const encoder = new TextEncoder();
export const loopback = (host) => ['127.0.0.1', 'localhost', '[::1]'].includes(host);
const local = loopback(globalThis.location?.hostname);
export function safeURL(value, base, development = local) {
  if (!value || /[\x00-\x1f\x7f]/.test(value)) return;
  try {
    const url = new URL(value, base);
    if (url.username || url.password) return;
    if (url.protocol === 'https:' || (development && url.protocol === 'http:' && loopback(url.hostname)))
      return url.href;
  } catch {
    /* Invalid or relative without a trusted base. */
  }
}

// Unknown query parameters and opaque path components are unsuitable for storage.
// The synthetic loopback server uses ?feed=... to distinguish its test encodings.
export function publicURL(value) {
  const url = new URL(value);
  if (url.search && !(loopback(url.hostname) && /^\?feed=\w+$/.test(url.search))) return false;
  let path;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return false;
  }
  return (
    !url.hash &&
    !/(token|secret|passw|username|auth|signature|credential|session|bearer|access.key|private|[=;%]|\bget\.php|\/(live|movie|series)\/[^/]+\/[^/]+\/\d+|[a-z0-9_-]{40,})/i.test(
      path,
    )
  );
}

export class InputError extends Error {}
export async function readText(input, cap = LIMIT.bytes) {
  if (Number(input.headers?.get('content-length') ?? input.size) > cap)
    throw new InputError('File too large.');
  const reader = (input.body || input.stream()).getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let count = 0,
    text = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      count += value.length;
      if (count > cap) throw new InputError('File too large.');
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

export const fold = (value) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const languages = {
  en: 'eng',
  english: 'eng',
  fr: 'fra',
  fre: 'fra',
  french: 'fra',
  francais: 'fra',
  es: 'spa',
  spanish: 'spa',
  espanol: 'spa',
  de: 'deu',
  german: 'deu',
  ger: 'deu',
  it: 'ita',
  italian: 'ita',
  pt: 'por',
  portuguese: 'por',
  ar: 'ara',
  arabic: 'ara',
  zh: 'zho',
  chinese: 'zho',
  hindi: 'hin',
  hi: 'hin',
  punjabi: 'pan',
  tamil: 'tam',
  russian: 'rus',
  ru: 'rus',
  ja: 'jpn',
  japanese: 'jpn',
};
const split = (value = '') => [
  ...new Set(
    value
      .split(/[;,|]/)
      .map((v) => v.trim())
      .filter(Boolean),
  ),
];
const lang = (field) =>
  split(field)
    .map(fold)
    .map((code) => languages[code] || code);
function metadata(line) {
  let quoted = false,
    i = 0;
  for (; i < line.length; ++i) {
    if (line[i] === '"' && line[i - 1] !== '\\') quoted = !quoted;
    if (!quoted && line[i] === ',') break;
  }
  if (quoted || i === line.length) return;
  const attr = {};
  for (const [, key, val, plain] of line
    .slice(0, i)
    .matchAll(/([\w-]+)\s*=\s*(?:"((?:\\.|[^"\\])*)"|([^\s,]+))/g))
    attr[key.toLowerCase()] = val ?? plain;
  const external = attr['tvg-id']?.trim() || '';
  const title = line.slice(i + 1).trim() || attr['tvg-name'] || external || 'Unnamed channel';
  const flags = [...title.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]);
  const resolution = title.match(/\((\d{3,4}[ip])\)/i)?.[1];
  const name =
    title.replace(/\s*(?:\(\d{3,4}[ip]\)|\[(?:Geo-blocked|Not 24\/7|Offline)\])/gi, '').trim() || title;
  return {
    name,
    external,
    flags,
    resolution,
    logo: safeURL(attr['tvg-logo']),
    aliases: [attr['tvg-name'], attr['tvg-call-sign'], attr['tvg-chno']].filter(Boolean),
    genre: split(attr['group-title']).filter((t) => t !== 'Undefined'),
    country: split(attr['tvg-country']).map((v) => v.toUpperCase()),
    language: lang(attr['tvg-language']),
  };
}

/** Parse a complete directory or a single remote HLS resource. rawIndex matches v1 before deduplication. */
export function parse(text, { base, development = local, title = 'HLS stream', limits = LIMIT } = {}) {
  const size = (s) => encoder.encode(s).length;
  if (size(text) > limits.bytes) throw new InputError('Directory exceeds the size limit.');
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (lines.some((line) => line.length > limits.line || size(line) > limits.line))
    throw new InputError('Line exceeds the length limit.');
  if (!/^\s*#EXTM3U(?:\s|$)/i.test(text)) throw new InputError('Expected an M3U playlist.');
  const rows = [],
    warnings = [];
  if (
    lines.some((line) =>
      /^\s*#EXT-X-(?:STREAM-INF|TARGETDURATION|MEDIA-SEQUENCE|I-FRAME-STREAM-INF|PART-INF):/i.test(line),
    )
  ) {
    const url = safeURL(base, undefined, development);
    if (!url) throw new InputError('Open this HLS stream by URL so the player can load its media.');
    return {
      rows: [{ ...metadata('#EXTINF:-1,' + title), url, hint: crypto.randomUUID(), rawIndex: 0 }],
      warnings,
      single: true,
    };
  }
  let pending,
    count = 0,
    rawIndex = 0;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (/^#EXTINF:/i.test(line)) {
      if (++count > limits.rows) throw new InputError('Too many playlist entries.');
      if (pending) warnings.push('missing URL');
      pending = metadata(line) || null;
      continue;
    }
    if (line.startsWith('#')) continue;
    const index = rawIndex++;
    const url = safeURL(line, base, development);
    if (pending === undefined) warnings.push('orphan URL');
    else if (!pending) warnings.push('invalid metadata');
    else if (!url)
      warnings.push(
        /^http:/i.test(line)
          ? 'insecure HTTP'
          : !base && !/^\w+:/.test(line)
            ? 'relative URL needs a base'
            : 'disallowed scheme',
      );
    else rows.push({ ...pending, url, hint: crypto.randomUUID(), rawIndex: index });
    pending = undefined;
  }
  if (pending !== undefined) warnings.push('trailing metadata');
  if (!rows.length)
    throw new InputError('No usable stations. ' + (warnings[0] || 'Check the playlist.'));
  return { rows, warnings, single: false };
}

const known = (values) => (values.length ? values : ['unknown']);
const key = (...parts) => JSON.stringify(parts);
export function stationKey(source, row) {
  return row.external
    ? key(source.namespace, 'id', row.external)
    : key(source.id, 'name', fold(row.name), [...row.country].sort());
}
const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
const featured = [
  'CityNewsToronto.ca@SD',
  'CBCNewsNetwork.ca@SD',
  'TheWeatherNetwork.ca@SD',
  'TSNTheOcho.ca@SD',
  'CP24.ca@SD',
  'LoveNature.ca@HD',
  'TV5QuebecCanada.ca@SD',
  'CBCTelevision.ca@CBLTDT',
  'CPACEnglish.ca@SD',
];

/** Variants share locators only inside one exact edition. Each membership keeps its own facets. */
export function catalogue(sources, enrichment = {}) {
  const stations = new Map();
  for (const source of sources) {
    if (!source.enabled || !source.data) continue;
    for (const row of source.data.rows) {
      let id = stationKey(source, row);
      const meta =
        source.builtin && Object.hasOwn(enrichment, row.external) ? enrichment[row.external] : null;
      const country = known(row.country.length ? row.country : meta?.country || []);
      const language = known(row.language.length ? row.language : meta?.language || []);
      const genre = known(row.genre);
      const existing = stations.get(id);
      if (
        existing &&
        country[0] !== 'unknown' &&
        existing.country[0] !== 'unknown' &&
        !country.some((c) => existing.country.includes(c))
      ) {
        existing.conflict = true;
        id = key(id, [...country].sort());
      }
      if (!stations.has(id))
        stations.set(id, {
          id,
          name: row.name,
          external: row.external,
          country,
          variants: [],
          durable: source.remember,
          rank:
            source.builtin && featured.includes(row.external)
              ? featured.indexOf(row.external)
              : Infinity,
        });
      const station = stations.get(id);
      if (id !== stationKey(source, row)) station.conflict = true;
      let variant = station.variants.find((v) => v.url === row.url);
      if (!variant) {
        variant = { url: row.url, hint: row.hint, memberships: [] };
        station.variants.push(variant);
      }
      const keywords = fold(
        [
          row.name,
          row.external,
          ...row.aliases,
          ...(meta?.aliases || []),
          ...country,
          ...language,
          ...genre,
          source.label,
          ...language.map((v) => display('language', v)),
          ...country.map((v) => display('country', v)),
        ].join(' '),
      );
      variant.memberships.push({
        row,
        source: source.id,
        label: source.label,
        builtin: source.builtin,
        country,
        language,
        genre,
        keywords,
        normalized: fold(row.name),
      });
    }
  }
  return [...stations.values()].sort(
    (a, b) => a.rank - b.rank || collator.compare(a.name, b.name) || a.id.localeCompare(b.id),
  );
}

const names = Object.fromEntries(
  ['language', 'region'].map((type) => [type, new Intl.DisplayNames('en', { type })]),
);
export function display(field, value) {
  if (value === 'unknown') return 'Unknown';
  try {
    if (field === 'language') return names.language.of(value);
    if (field === 'country') return names.region.of(value);
  } catch {
    /* Keep unrecognized codes as written. */
  }
  return value;
}
export const freshFailure = (health, now) => health?.failed && now - health.at < 1800000;
export function search(
  stations,
  {
    view = 'all',
    filters = {},
    query = '',
    stars = [],
    hidden = [],
    hideFailed = false,
    recent = [],
    health = new Map(),
    now = Date.now(),
  } = {},
) {
  const phrase = fold(query),
    terms = phrase.split(' '),
    results = [];
  const order = view === 'recent' ? recent.map((r) => r.id) : view === 'stars' ? stars : null;
  const ordering = order && new Map(order.map((id, index) => [id, index]));
  const excluded = new Set(hidden);
  const facets = Object.entries(filters).filter(([, values]) => values.length);
  for (const station of stations) {
    if (excluded.has(station.id) || (ordering && !ordering.has(station.id))) continue;
    const variants = [];
    let rank = 2;
    for (const variant of station.variants) {
      const status = health.get(variant, now);
      const state =
        status?.state ||
        (freshFailure(status, now) ? 'Failed' : status && !status.failed ? 'Working' : 'Untested');
      if (
        hideFailed &&
        (state === 'Failed' || state === 'Restricted') &&
        !filters.status?.includes(state)
      )
        continue;
      const memberships = variant.memberships.filter((m) => {
        const matches =
          facets.every(([field, values]) =>
            values.some((v) =>
              field === 'source'
                ? v === m.source
                : field === 'status'
                  ? v === state
                  : m[field].includes(v),
            ),
          ) && terms.every((t) => m.keywords.includes(t));
        if (matches && phrase)
          rank = Math.min(rank, m.normalized === phrase ? 0 : m.normalized.startsWith(phrase) ? 1 : 2);
        return matches;
      });
      if (memberships.length) variants.push({ variant, memberships, state });
    }
    if (variants.length)
      results.push({ station, variants, rank, index: ordering?.get(station.id) || 0 });
  }
  return results.sort((a, b) => a.rank - b.rank || a.index - b.index);
}

export function legacy(cookie, sources) {
  try {
    const raw = cookie
      .split(/;\s*/)
      .find((pair) => pair.startsWith('favorites='))
      ?.slice(10);
    const ids = JSON.parse(decodeURIComponent(raw));
    if (!Array.isArray(ids)) return [];
    return ids
      .filter((v) => typeof v === 'string' && /^(CA|US|UK|Sports|Custom)_\d{1,10}$/.test(v))
      .map((old) => {
        const [prefix, index] = old.split('_');
        const source = sources.find((s) => s.builtin && s.id === prefix);
        const row = source?.data?.rows.find((r) => r.rawIndex === Number(index));
        return { old, name: row?.name, id: row && stationKey(source, row) };
      });
  } catch {
    return [];
  }
}
