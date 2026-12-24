// Optional maintenance tool. Only exact public IDs and non-locator fields ship with the player.
import { readFileSync, writeFileSync } from 'node:fs';
import { parse } from '../src/catalogue.js';
import { builtins } from '../src/sources.js';
const read = (name) => readFileSync(process.argv[2] + '/' + name, 'utf8');
const channels = new Map(JSON.parse(read('channels.json')).map((item) => [item.id, item]));
const feeds = new Map(
  JSON.parse(read('feeds.json')).map((item) => [item.channel + '@' + item.id, item]),
);
const result = new Map();
for (const source of builtins) {
  const data = parse(read(source.url.split('/').at(-1)), { base: source.url });
  for (const { external } of data.rows) {
    const feed = feeds.get(external);
    const channel = channels.get(feed?.channel || external);
    if (!channel && !feed) continue;
    const aliases = [...new Set([...(channel?.alt_names || []), ...(feed?.alt_names || [])])];
    result.set(external, {
      country: channel?.country ? [channel.country] : [],
      language: feed?.languages || [],
      aliases,
    });
  }
}
writeFileSync(
  'assets/metadata.json',
  JSON.stringify(Object.fromEntries([...result].sort(([a], [b]) => a.localeCompare(b)))),
);
console.log(result.size, 'public editions indexed');
