import { safeURL, publicURL } from './catalogue.js';
import { canSaveSource } from './sources.js';

export const DB = 'toasted.iptv.v2';
export const defaults = () => ({
  offline: true,
  stars: [],
  hidden: [],
  mappings: {},
  autoSwitch: false,
  tvMode: false,
  hideFailed: false,
  startLast: true,
  zone: '',
  recent: [],
  last: null,
  previous: null,
  history: true,
  muted: true,
  volume: 0.7,
  filters: { source: ['CA'] },
  view: 'all',
  choices: {},
});
export function record(prefs, id, time) {
  if (!prefs.history) return;
  if (prefs.last !== id) {
    prefs.previous = prefs.last;
    prefs.last = id;
  }
  prefs.recent = [{ id, time }, ...prefs.recent.filter((r) => r.id !== id)].slice(0, 25);
}
export function clearHistory(prefs) {
  Object.assign(prefs, { recent: [], last: null, previous: null, choices: {} });
}

// Never persist a session reference, even incidentally through a saved filter or previous station.
export function durable(prefs, items) {
  const allowed = new Set(items.filter((s) => s.remember).map((s) => s.id));
  const temporary = items.filter((s) => !s.remember);
  const keep = (id) => id && !temporary.some((s) => JSON.parse(id)[0] === s.id);
  const filters = { ...prefs.filters };
  if (filters.source) filters.source = filters.source.filter((id) => allowed.has(id));
  if (temporary.length) {
    const stable = items.filter((s) => s.remember).flatMap((s) => s.data?.rows || []);
    for (const field of ['genre', 'language', 'country']) {
      if (filters[field])
        filters[field] = filters[field].filter(
          (val) => val === 'unknown' || stable.some((r) => r[field].includes(val)),
        );
    }
  }
  return {
    ...prefs,
    filters,
    stars: prefs.stars.filter(keep),
    hidden: prefs.hidden.filter(keep),
    mappings: Object.fromEntries(Object.entries(prefs.mappings).filter(([id]) => keep(id))),
    recent: prefs.recent.filter((r) => keep(r.id)),
    last: keep(prefs.last) ? prefs.last : null,
    previous: keep(prefs.previous) ? prefs.previous : null,
    choices: Object.fromEntries(Object.entries(prefs.choices).filter(([id]) => keep(id))),
  };
}

export function snapshot(item) {
  if (!item.remember) return;
  const { id, namespace, builtin, label, url, enabled, remember, success, attempt, error, data } = item;
  const result = { id, namespace, builtin, label, url, enabled, remember, success, attempt, error };
  if (item.collection) result.collection = item.collection;
  if (data && !builtin && (!canSaveSource(item, data) || (url && !publicURL(url)))) return;
  if (data) {
    const rows = data.rows
      .filter((r) => publicURL(r.url))
      .map((r) => ({ ...r, logo: r.logo && publicURL(r.logo) ? r.logo : undefined }));
    // A signed stream can still be selected in memory. On a new visit,
    // show the safe subset first, then refill it from the public source.
    if (rows.length < data.rows.length || item.partial) result.partial = true;
    if (rows.length) result.data = { rows, warnings: data.warnings, single: data.single };
  }
  return result;
}
function validId(value) {
  return typeof value === 'string' && Array.isArray(JSON.parse(value));
}
function validPreferences(p) {
  // M2 records lack guide and living-room settings. Validate these if present.
  if (p.zone !== undefined) {
    if (typeof p.zone !== 'string') return false;
    if (p.zone) new Intl.DateTimeFormat('en', { timeZone: p.zone });
  }
  if (p.hidden !== undefined && !(Array.isArray(p.hidden) && p.hidden.every(validId))) return false;
  if (
    p.mappings !== undefined &&
    (!p.mappings ||
      typeof p.mappings !== 'object' ||
      Array.isArray(p.mappings) ||
      !Object.entries(p.mappings).every(([id, key]) => validId(id) && typeof key === 'string'))
  )
    return false;
  if (
    ['offline', 'tvMode', 'startLast', 'autoSwitch', 'hideFailed'].some(
      (field) => p[field] !== undefined && typeof p[field] !== 'boolean',
    )
  )
    return false;
  const fields = new Set(['source', 'genre', 'language', 'country', 'status']);
  return (
    Array.isArray(p.stars) &&
    p.stars.every(validId) &&
    Array.isArray(p.recent) &&
    p.recent.every((r) => validId(r.id) && Number.isFinite(r.time)) &&
    (!p.last || validId(p.last)) &&
    (!p.previous || validId(p.previous)) &&
    p.filters &&
    Object.entries(p.filters).every(
      ([k, v]) => fields.has(k) && Array.isArray(v) && v.every((x) => typeof x === 'string'),
    ) &&
    p.choices &&
    Object.keys(p.choices).every(validId) &&
    ['stars', 'all', 'recent'].includes(p.view) &&
    typeof p.history === 'boolean' &&
    typeof p.muted === 'boolean' &&
    Number.isFinite(p.volume) &&
    p.volume >= 0 &&
    p.volume <= 1
  );
}
export function restore(records, builtins) {
  const items = structuredClone(builtins);
  let prefs = defaults();
  for (const entry of records) {
    if (entry.id === 'guide' || entry.id === 'channel-health') continue;
    if (entry.id === 'preferences') {
      const p = entry.value;
      if (!validPreferences(p)) throw Error();
      prefs = { ...prefs, ...p };
      continue;
    }
    const original = items.find((s) => s.id === entry.id);
    if (!original && (entry.builtin || !entry.id.startsWith('custom-') || entry.namespace !== entry.id))
      continue;
    if (entry.url && !safeURL(entry.url)) throw Error();
    if (typeof entry.label !== 'string' || (entry.data && !Array.isArray(entry.data.warnings)))
      throw Error();
    if (
      entry.data &&
      !entry.data.rows.every(
        (r) =>
          safeURL(r.url) &&
          typeof r.name === 'string' &&
          typeof r.external === 'string' &&
          (!r.logo || safeURL(r.logo)) &&
          [r.language, r.country, r.genre, r.aliases, r.flags].every(
            (a) => Array.isArray(a) && a.every((v) => typeof v === 'string'),
          ),
      )
    )
      throw Error();
    if (original) Object.assign(original, { ...entry, ...original, enabled: entry.enabled !== false });
    else items.push(entry);
  }
  return { items, prefs };
}

export async function storage(warn, factory = () => indexedDB) {
  let db;
  function fallback() {
    db?.close();
    db = null;
    warn();
  }
  const api = {
    read: () => transaction('readonly', (store) => store.getAll()),
    put: (value) => transaction('readwrite', (store) => store.put(value)),
    delete: (id) => transaction('readwrite', (store) => store.delete(id)),
    batch: (values) =>
      transaction('readwrite', (store) => {
        for (const value of values) store.put(value);
        return { result: true };
      }),
    clear: () => transaction('readwrite', (store) => store.clear()),
    disable: fallback,
  };
  function transaction(mode, action) {
    if (!db) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('library', mode);
      const req = action(tx.objectStore('library'));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = tx.onerror = reject;
    }).catch(fallback);
  }
  try {
    db = await new Promise((resolve, reject) => {
      const req = factory().open(DB, 1);
      let blocked = false;
      req.onblocked = () => {
        blocked = true;
        reject();
      };
      req.onupgradeneeded = () => req.result.createObjectStore('library', { keyPath: 'id' });
      req.onsuccess = () => (blocked ? req.result.close() : resolve(req.result));
      req.onerror = reject;
    });
    db.onversionchange = fallback;
  } catch {
    fallback();
  }
  return api;
}
