import { InputError, LIMIT, parse, publicURL, readText, safeURL } from './catalogue.js';
import { byAddress } from './collections.js';

export const TTL = 12 * 3600000;
export const builtins = [
  ['CA', 'Canada', 'countries/ca'],
  ['US', 'USA', 'countries/us'],
  ['UK', 'UK', 'countries/uk'],
  ['Sports', 'Sports', 'categories/sports'],
].map(([id, label, path]) => ({
  id,
  label,
  namespace: 'iptv-org',
  enabled: true,
  builtin: true,
  remember: true,
  url: 'https://iptv-org.github.io/iptv/' + path + '.m3u',
}));

export async function request(url, signal, fetcher = fetch, cap = LIMIT.bytes) {
  if (!safeURL(url)) throw new InputError('Use an HTTPS address without embedded credentials.');
  const response = await fetcher(url, {
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
  });
  if (!response.ok) throw new InputError('HTTP ' + response.status);
  if (/text\/html/i.test(response.headers.get('content-type')))
    throw new InputError('Received HTML instead of data.');
  const base = safeURL(response.url || url);
  if (!base) throw new InputError('Insecure redirect.');
  return { base, text: await readText(response, cap) };
}

export async function download(source, signal, fetcher) {
  const { text, base } = await request(source.url, signal, fetcher);
  const data = parse(text, { base, title: source.label });
  // Some directories use a Markdown website link for tvg-id. Keep addresses out
  // of station keys, favourites and guide mappings by using the name fallback.
  if (source.collection && byAddress(source.url)?.key === source.collection) {
    for (const row of data.rows) {
      if (/https?:\/\//i.test(row.external)) row.external = '';
    }
  }
  data.privateAddress = !publicURL(base) || !publicURL(source.url);
  data.sensitive = data.privateAddress || !canRemember(data);
  return data;
}
const publicMetadata = (r) =>
  !/https?:\/\/|(?:token|secret|signature|password|auth)[=:/]/i.test(
    [r.name, r.external, ...r.aliases, ...r.genre, ...r.language, ...r.country, ...r.flags].join(' '),
  );
export const canRemember = (data) =>
  !data.sensitive &&
  data.rows.every((r) => publicURL(r.url) && (!r.logo || publicURL(r.logo)) && publicMetadata(r));

// Like built-ins, approved public collections can refill temporary links on open.
// Custom imports and local files keep their stricter all-or-nothing rule.
export function canSaveSource(source, data) {
  if (canRemember(data)) return true;
  const entry = byAddress(source.url);
  return (
    !!entry &&
    entry.key === source.collection &&
    !data.single &&
    data.privateAddress === false &&
    data.rows.every(publicMetadata) &&
    data.rows.some((r) => publicURL(r.url))
  );
}
export const errorText = (error) =>
  error instanceof InputError
    ? error.message
    : error.name === 'TimeoutError'
      ? 'Request timed out.'
      : 'Could not read the source. Check access and connectivity.';

export class Sources {
  constructor(items, update, { load = download, now = Date.now } = {}) {
    this.items = items;
    this.update = update;
    this.load = load;
    this.now = now;
    this.jobs = new Map();
  }
  cancel(item) {
    this.jobs.get(item)?.abort();
    this.jobs.delete(item);
    item.loading = false;
    delete item.pending;
  }
  remove(item) {
    this.cancel(item);
    this.items = this.items.filter((s) => s !== item);
    this.update(item, true);
  }
  replace(item, data) {
    this.cancel(item);
    const previous = new Map(item.data?.rows.map((row) => [row.url, row.hint]));
    for (const row of data.rows) row.hint = previous.get(row.url) || row.hint;
    item.data = data;
    item.partial = false;
    item.success = this.now();
    item.error = '';
    this.update(item, true);
  }
  async refresh(item) {
    this.cancel(item);
    if (!item.enabled || !item.url || !this.items.includes(item)) return;
    const job = new AbortController();
    const signal = AbortSignal.any([job.signal, AbortSignal.timeout(LIMIT.ms)]);
    this.jobs.set(item, job);
    item.attempt = this.now();
    item.loading = true;
    this.update(item, false);
    try {
      const data = await this.load(item, signal);
      if (this.jobs.get(item) !== job) return;
      signal.throwIfAborted();
      if (item.collection && data.single) throw new InputError('Expected a channel directory.');
      if (!item.builtin && item.remember && !canSaveSource(item, data))
        throw new InputError('Refresh contained sensitive links. Import for this session instead.');
      if (data.rows.length < item.data?.rows.length * 0.5) {
        item.pending = data;
        item.error = 'Large drop in entries. Review before replacing.';
      } else {
        this.replace(item, data);
        return;
      }
    } catch (e) {
      if (this.jobs.get(item) !== job) return;
      item.error = errorText(e);
    }
    this.jobs.delete(item);
    item.loading = false;
    this.update(item, false);
  }
  async startup(preferred, force = false) {
    const queue = this.items
      .filter(
        (s) =>
          s.enabled &&
          (s.builtin || (s.remember && s.url)) &&
          !s.loading &&
          !s.pending &&
          (force ||
            (s.partial && !s.error) ||
            // A failed collection refill can retry on the next visit after the
            // cooldown, even while its saved subset is still fresh.
            (((s.partial && s.collection) || !s.success || this.now() - s.success >= TTL) &&
              (!s.attempt || this.now() - s.attempt > 60000))),
      )
      .sort((a, b) => Number(b.id === preferred) - Number(a.id === preferred));
    const worker = async () => {
      while (queue.length) {
        const item = queue.shift();
        if (this.items.includes(item)) await this.refresh(item);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }
}
