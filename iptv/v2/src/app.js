import { catalogue, search } from './catalogue.js';
import { initial, metadata } from './config.js';
import { Sources } from './sources.js';
import { defaults, durable, restore, snapshot, storage } from './storage.js';
import { $, button, Directory, el, initIcons, modalOpen } from './ui.js';
import { sheets } from './sheets.js';
import { offline, cleanup } from './offline.js';
import { navigation } from './remote.js';
import { guide } from './guide.js';
import { watch } from './watch.js';
import { ChannelHealth, recordId } from './health.js';
import { icon } from './icons.js';
import { healthPanel } from './health-ui.js';

initIcons();
const db = await storage(() => {
  $('warning').hidden = false;
});
let items, prefs;
const stored = (await db.read()) || [];
try {
  ({ items, prefs } = restore(stored, initial));
} catch {
  db.disable();
  items = structuredClone(initial);
  prefs = defaults();
}
const library = new Sources(items, changed);
const health = new ChannelHealth(
  stored.find((s) => s.id === recordId),
  (value) => {
    if (!resetPending) db.put(value);
  },
);
if (prefs.filters.status)
  prefs.filters.status = prefs.filters.status.map((s) => (s === 'Played' ? 'Working' : s));
const app = {
  library,
  db,
  rebuildIndex,
  toggle,
  prefs,
  save,
  render,
  results,
  selectSource,
  changed,
  clear,
  health,
  stations: [],
  reset,
};
const panels = sheets(app);
const directory = new Directory((row) => player.tune(row), toggle);
const player = watch(app, toggle);
app.player = player;
app.checks = healthPanel(app);
const healthButton = button(null, app.checks.open, '');
healthButton.id = 'health';
healthButton.ariaLabel = 'Channel health';
const network = el('span');
network.id = 'network';
healthButton.append(icon('health'), network);
$('count').after(healthButton);
navigation();
app.offline = offline(app);
app.repaint = () => directory.paint(true);
let dismiss;
app.notice = (text) => {
  clearTimeout(dismiss);
  $('notice').textContent = text;
  $('notice').hidden = false;
  dismiss = setTimeout(() => ($('notice').hidden = true), 10000);
};
const schedule = guide(
  app,
  stored.find((s) => s.id === 'guide'),
);
directory.programme = schedule.programme;
let enrichment = {},
  resetPending = false;
function save() {
  if (!resetPending) db.put({ id: 'preferences', value: durable(prefs, library.items) });
}
async function reset() {
  resetPending = true;
  app.checks.cancel();
  health.stop();
  schedule.stop();
  library.items.forEach((s) => library.cancel(s));
  player.stop();
  await db.clear();
  await cleanup().catch(() => {});
  location.reload();
}
function changed(item, rebuild) {
  if (!library.items.includes(item)) {
    if (item.remember) db.delete(item.id);
  } else if (!item.loading && item.remember && !resetPending) {
    const copy = snapshot(item);
    if (copy) db.put(copy);
  }
  if (rebuild) rebuildIndex();
  else render();
  app.sourcesUpdated?.();
}
function rebuildIndex() {
  const next = catalogue(library.items, enrichment);
  health.index(library.items);
  app.stations = next;
  app.checks.changed();
  const source = $('source');
  source.replaceChildren(
    new Option('All sources', ''),
    ...library.items.filter((s) => s.enabled).map((s) => new Option(s.label, s.id)),
  );
  render();
}
function toggle(station) {
  const index = prefs.stars.indexOf(station.id);
  if (index < 0) prefs.stars.push(station.id);
  else prefs.stars.splice(index, 1);
  save();
  render();
}
function results(filters = prefs.filters) {
  return search(app.stations, { ...prefs, filters, query: $('search').value, health });
}
function selectSource(id) {
  prefs.filters = { source: id ? [id] : [] };
  prefs.view = 'all';
  $('search').value = '';
  save();
  render(true);
}
function clear() {
  selectSource('');
}
function render(reset = false) {
  document.body.classList.toggle('tv-mode', prefs.tvMode);
  const rows = results();
  const ids = prefs.filters.source || [];
  const first = library.items.find((s) => s.id === ids[0]);
  for (const node of document.querySelectorAll('[data-view]'))
    node.setAttribute('aria-pressed', String(node.dataset.view === prefs.view));
  $('source').value = ids.length === 1 ? ids[0] : '';
  $('symbol').textContent = (ids.length === 1 && { CA: '🇨🇦', US: '🇺🇸', UK: '🇬🇧' }[ids[0]]) || '';
  $('collectionName').textContent =
    ids.length > 1 ? ids.length + ' sources' : first?.label || 'All sources';
  const filters = Object.entries(prefs.filters).filter(([k, v]) => v.length && k !== 'source');
  const active = filters.length > 0 || !!$('search').value || ids.length > 1;
  $('clear').hidden = !active;
  healthButton.hidden = active;
  network.textContent = health.active.name;
  healthButton.title = 'Channel health · ' + health.active.name;
  $('badge').hidden = !filters.length;
  $('badge').textContent = filters.length;
  $('filters').title = filters.map(([, v]) => v.join(', ')).join(' · ') || 'Filters';
  const streams = rows.reduce((n, row) => n + row.variants.length, 0);
  $('count').textContent =
    rows.length.toLocaleString() +
    (rows.length === 1 ? ' station' : ' stations') +
    ' · ' +
    streams.toLocaleString() +
    (streams === 1 ? ' stream' : ' streams');
  const loading = library.items.some((s) => s.loading);
  const stale = library.items.filter((s) => s.enabled && s.error);
  const latest = Math.max(0, ...library.items.map((s) => s.success || 0));
  $('updated').classList.toggle('error', !!stale.length);
  $('updated').textContent = loading
    ? 'Refreshing playlists…'
    : stale.length
      ? stale.length + ' source' + (stale.length === 1 ? '' : 's') + ' unavailable or stale'
      : latest
        ? 'Updated ' + new Date(latest).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        : 'Manage sources';
  $('refresh').disabled = loading;
  const empty = $('empty');
  empty.hidden = !!rows.length;
  if (!rows.length) {
    const none = !app.stations.length;
    const failed = first?.error && !first.data;
    empty.replaceChildren(
      el(
        'strong',
        none && loading
          ? 'Loading channels…'
          : none || failed
            ? 'No channels available'
            : active
              ? 'No matching channels'
              : prefs.view === 'stars'
                ? 'No favourites here'
                : prefs.view === 'recent'
                  ? 'No recent stations here'
                  : 'No matching channels',
      ),
    );
    if (!none) empty.append(button('Clear all', clear));
    if ((failed || none) && !loading)
      empty.append(
        button('Retry', refresh),
        button('Add playlist', () => panels.add()),
      );
    else if (!active && !none && prefs.view !== 'all')
      empty.append(
        el(
          'p',
          prefs.view === 'stars'
            ? 'Select a star to save a station.'
            : prefs.history
              ? 'Watch a station to see it here.'
              : 'History is off in Settings.',
        ),
      );
  }
  app.rows = rows;
  player.sync(rows);
  schedule.sync(player.selected);
  app.checks.update();
  directory.update(rows, prefs.stars, player.selected, player.phase, reset);
}
function refresh() {
  library.startup(prefs.filters.source?.[0], true);
}
$('refresh').onclick = refresh;
$('clear').onclick = clear;
$('updated').onclick = $('sources').onclick = panels.sources;
$('settings').onclick = panels.settings;
$('filters').onclick = panels.filters;
$('add').onclick = () => panels.add();
$('source').onchange = () => {
  prefs.filters.source = $('source').value ? [$('source').value] : [];
  save();
  render(true);
};
let inputTimer;
$('search').oninput = () => {
  clearTimeout(inputTimer);
  inputTimer = setTimeout(() => render(true), 40);
};
document.querySelectorAll('[data-view]').forEach(
  (b) =>
    (b.onclick = () => {
      prefs.view = b.dataset.view;
      save();
      render(true);
    }),
);
function panel() {
  if (matchMedia('(max-width:959px) and (max-height:585px) and (orientation:landscape)').matches) {
    document.body.classList.toggle('list-open');
    return;
  }
  document.body.classList.toggle('collapsed');
  $('panel').setAttribute('aria-expanded', String(!document.body.classList.contains('collapsed')));
  directory.paint(true);
}
$('panel').onclick = $('theatre').onclick = panel;
document.addEventListener('keydown', (e) => {
  if (
    e.defaultPrevented ||
    !(e.target instanceof Element) ||
    e.isComposing ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    e.shiftKey ||
    modalOpen() ||
    e.target.matches('input,select,textarea,[contenteditable]')
  )
    return;
  if (e.key === '/') {
    e.preventDefault();
    if (matchMedia('(max-width:959px) and (max-height:585px) and (orientation:landscape)').matches)
      document.body.classList.add('list-open');
    else if (document.body.classList.contains('collapsed')) panel();
    $('search').focus();
  } else player.key(e);
});
new ResizeObserver(() => directory.resize()).observe($('scroll'));
function load() {
  library.startup(prefs.filters.source?.[0]);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    expireHealth();
    load();
  }
});
function expireHealth() {
  if (health.prune()) {
    if (health.remember) health.save();
    render();
  }
}
setInterval(expireHealth, 60000);
window.addEventListener('pageshow', expireHealth);
window.addEventListener('pagehide', () => {
  app.checks.cancel();
  health.flush();
  library.items.forEach((s) => library.cancel(s));
  player.stop();
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) load();
});
rebuildIndex();
load();

// A small local subset avoids two large third-party API requests on every visit.
if (metadata) {
  fetch(metadata, { credentials: 'omit' })
    .then((response) => response.json())
    .then((data) => {
      enrichment = Object.assign(Object.create(null), data);
      rebuildIndex();
    })
    .catch(() => {
      /* Direct declarations remain available. */
    });
}
