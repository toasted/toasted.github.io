import { publicURL, safeURL } from './catalogue.js';
import { byAddress } from './collections.js';
import { durable } from './storage.js';

export const MAX_BACKUP = 1024 * 1024;
const fields = ['history', 'muted', 'volume', 'autoSwitch', 'startLast', 'hideFailed', 'tvMode', 'zone'];
const custom = /^custom-[a-f0-9-]{36}$/i;
const plain = (value) =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= 512 &&
  !/[\x00-\x1f]|:\/\/|(?:token|secret|password|signature|auth)[=:/]/i.test(value);
function validReference(id) {
  if (typeof id !== 'string' || id.length > 1500) return false;
  try {
    const parts = JSON.parse(id);
    if (!Array.isArray(parts)) return false;
    const [ns, kind, value, region] = parts;
    if (parts.length === 2 && Array.isArray(kind)) return validReference(ns) && kind.every(plain);
    return (
      plain(ns) &&
      plain(value) &&
      ((kind === 'id' && parts.length === 3) ||
        (kind === 'name' && parts.length === 4 && Array.isArray(region) && region.every(plain)))
    );
  } catch {
    return false;
  }
}
const portable = (s) =>
  !s.builtin &&
  s.remember &&
  !s.data?.single &&
  s.url?.startsWith('https:') &&
  publicURL(s.url) &&
  !new URL(s.url).search &&
  (!!byAddress(s.url) || !/\.(m3u8|mp4|webm|ts)$/i.test(s.url));
export function backup(prefs, items, include = false) {
  const saved = durable(prefs, items);
  return {
    version: 1,
    settings: Object.fromEntries(fields.map((f) => [f, saved[f]])),
    stars: saved.stars.filter(validReference),
    hidden: saved.hidden.filter(validReference),
    mappings: Object.fromEntries(
      Object.entries(saved.mappings).filter(([id, value]) => validReference(id) && plain(value)),
    ),
    sources: include ? items.filter(portable).map(({ id, label, url }) => ({ id, label, url })) : [],
  };
}
export function validateBackup(text) {
  const reject = () => {
    throw new Error('Invalid or unsupported IPTV backup.');
  };
  if (new TextEncoder().encode(text).length > MAX_BACKUP) reject();
  const value = JSON.parse(text);
  const object = (x) => x && typeof x === 'object' && !Array.isArray(x);
  if (
    !object(value) ||
    value.version !== 1 ||
    Object.keys(value).some(
      (k) => !['version', 'settings', 'stars', 'hidden', 'mappings', 'sources'].includes(k),
    )
  )
    reject();
  const { settings, stars, hidden, mappings, sources } = value;
  if (
    !object(settings) ||
    Object.keys(settings).length !== fields.length ||
    fields.some((f) =>
      f === 'volume'
        ? !(Number.isFinite(settings[f]) && settings[f] >= 0 && settings[f] <= 1)
        : f === 'zone'
          ? typeof settings.zone !== 'string'
          : typeof settings[f] !== 'boolean',
    )
  )
    reject();
  if (settings.zone) new Intl.DateTimeFormat('en', { timeZone: settings.zone });
  for (const list of [stars, hidden])
    if (!Array.isArray(list) || !list.every(validReference) || new Set(list).size !== list.length)
      reject();
  if (
    !object(mappings) ||
    !Object.entries(mappings).every(([id, key]) => validReference(id) && plain(key))
  )
    reject();
  if (
    !Array.isArray(sources) ||
    sources.length > 100 ||
    new Set(sources.map((s) => s.id)).size !== sources.length
  )
    reject();
  for (const s of sources) {
    if (
      !object(s) ||
      Object.keys(s).length !== 3 ||
      !custom.test(s.id) ||
      !plain(s.label) ||
      s.label.length > 60 ||
      /[:/?=]|token|secret|passw/i.test(s.label) ||
      !safeURL(s.url) ||
      !portable({ ...s, remember: true })
    )
      reject();
  }
  return value;
}
export function prepareRestore(value, prefs, items, replace = false) {
  const added = [],
    conflicts = [];
  for (const { id, label, url } of value.sources) {
    const existing = items.find((s) => s.id === id);
    if (existing) {
      if (existing.url !== url || existing.label !== label) conflicts.push(label);
    } else
      added.push({
        id,
        label,
        url,
        namespace: id,
        remember: true,
        enabled: false,
        collection: byAddress(url)?.key,
      });
  }
  const combine = (field) => [...new Set([...(replace ? [] : prefs[field]), ...value[field]])];
  const next = {
    ...prefs,
    ...value.settings,
    stars: combine('stars'),
    hidden: combine('hidden'),
    mappings: replace ? value.mappings : { ...value.mappings, ...prefs.mappings },
  };
  for (const [id, key] of Object.entries(value.mappings)) {
    if (prefs.mappings[id] && prefs.mappings[id] !== key) conflicts.push('Guide mapping');
  }
  if (!next.history) Object.assign(next, { last: null, previous: null, choices: {}, recent: [] });
  return { next, added, conflicts };
}
