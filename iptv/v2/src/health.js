import { publicURL } from './catalogue.js';

// Observations belong to one browser, one user-selected route and one exact feed.
// Row hints are random IDs. A playlist refresh keeps them only for unchanged URLs.
const hour = 3600000;
const ttl = {
  Working: 24 * hour,
  Reachable: 6 * hour,
  Unclear: hour / 2,
  Restricted: hour / 2,
  Failed: hour / 2,
};
export const states = [...Object.keys(ttl), 'Untested'];
export const retryable = (state) => ['Failed', 'Restricted', 'Unclear'].includes(state);
export const recordId = 'channel-health';
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const fresh = (record, now) =>
  record &&
  Object.hasOwn(ttl, record.state) &&
  Number.isFinite(record.at) &&
  record.at <= now &&
  now - record.at < ttl[record.state];
const validName = (name) =>
  typeof name === 'string' &&
  name.length <= 32 &&
  !!name.trim() &&
  !/[\x00-\x1f:/?=\\]|(?:token|secret|password)\b/i.test(name);
function profile(name) {
  return { id: crypto.randomUUID(), name, records: new Map() };
}

export class ChannelHealth {
  constructor(saved, write, now = Date.now) {
    this.now = now;
    this.write = write;
    this.profiles = [];
    this.remember = saved?.remember === true;
    this.durable = new Set();
    if (Array.isArray(saved?.profiles)) {
      for (const item of saved.profiles.slice(0, 20)) {
        if (!uuid.test(item?.id) || !this.valid(item.name)) continue;
        const restored = { id: item.id, name: item.name, records: new Map() };
        if (this.remember && item.records instanceof Map) {
          for (const [key, record] of item.records)
            if (uuid.test(key) && fresh(record, now()))
              restored.records.set(key, { state: record.state, at: record.at });
        }
        this.profiles.push(restored);
      }
    }
    if (!this.profiles.length) this.profiles.push(profile('Home'));
    this.active = this.profiles.find((p) => p.id === saved?.active) || this.profiles[0];
  }
  valid(name, except) {
    return (
      validName(name) &&
      !this.profiles.some((p) => p !== except && p.name.toLowerCase() === name.trim().toLowerCase())
    );
  }
  change(name, existing) {
    if (!this.valid(name, existing) || (!existing && this.profiles.length >= 20)) return false;
    if (existing) existing.name = name.trim();
    else {
      this.active = profile(name.trim());
      this.profiles.push(this.active);
    }
    this.save();
    return true;
  }
  select(id) {
    const next = this.profiles.find((p) => p.id === id);
    if (!next) return;
    this.active = next;
    this.save();
  }
  remove(profile = this.active) {
    if (this.profiles.length <= 1) return;
    this.profiles = this.profiles.filter((p) => p !== profile);
    if (this.active === profile) this.active = this.profiles[0];
    this.save();
  }
  index(items) {
    const current = new Set();
    this.durable.clear();
    for (const source of items) {
      for (const row of source.data?.rows || []) {
        current.add(row.hint);
        if (source.remember && uuid.test(row.hint) && publicURL(row.url)) this.durable.add(row.hint);
      }
    }
    if (this.prune(current) && this.remember) this.schedule();
  }
  prune(current) {
    const now = this.now();
    let changed = false;
    for (const p of this.profiles)
      for (const [key, r] of p.records) {
        if ((current && !current.has(key)) || !fresh(r, now)) {
          p.records.delete(key);
          changed = true;
        }
      }
    return changed;
  }
  get(variant, now = this.now()) {
    if (!this.active.records.size) return;
    let best;
    for (const m of variant.memberships) {
      const r = this.active.records.get(m.row.hint);
      if (fresh(r, now) && (!best || r.at > best.at)) best = r;
    }
    return best;
  }
  state(variant) {
    return this.get(variant)?.state || 'Untested';
  }
  observe(variant, state, route = this.active) {
    if (route !== this.active || !Object.hasOwn(ttl, state)) return;
    const prior = this.get(variant);
    // A small manifest check cannot replace evidence of actual playback.
    if (state === 'Reachable' && prior?.state === 'Working') return;
    const record = { state, at: this.now() };
    for (const { row } of variant.memberships) this.active.records.set(row.hint, record);
    if (this.remember) this.schedule();
  }
  schedule() {
    this.timer ??= setTimeout(() => this.save(), 1500);
  }
  flush() {
    if (this.timer != null) this.save();
  }
  stop() {
    clearTimeout(this.timer);
    this.timer = null;
  }
  save() {
    this.stop();
    const now = this.now();
    this.write({
      id: recordId,
      active: this.active.id,
      remember: this.remember,
      profiles: this.profiles.map(({ id, name, records }) => ({
        id,
        name,
        records: this.remember
          ? new Map([...records].filter(([key, r]) => this.durable.has(key) && fresh(r, now)))
          : new Map(),
      })),
    });
  }
}

// Keep the selected source boundary even for a station shared by several lists.
// Test a URL once per run and distribute its result only to the selected feeds.
export function scanPlan(stations, scope, stars, health) {
  const favs = new Set(stars),
    byURL = new Map();
  for (const station of stations) {
    if (scope === 'stars' && !favs.has(station.id)) continue;
    for (const variant of station.variants) {
      if (scope === 'retry' && !retryable(health.state(variant))) continue;
      if (
        !['all', 'stars', 'retry'].includes(scope) &&
        !variant.memberships.some((m) => m.source === scope)
      )
        continue;
      if (!byURL.has(variant.url)) byURL.set(variant.url, { name: station.name, variant, variants: [] });
      byURL.get(variant.url).variants.push(variant);
    }
  }
  return [...byURL.values()];
}

export function playbackState(reason = '') {
  if (/HTTP (401|403|451)\b/.test(reason)) return 'Restricted';
  if (/HTTP (404|410)\b/.test(reason)) return 'Failed';
  return 'Unclear';
}
