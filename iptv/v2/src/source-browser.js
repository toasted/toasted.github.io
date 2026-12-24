import { $, button, check, close, el, label, sheet } from './ui.js';
import { icon } from './icons.js';
import { collections, installed } from './collections.js';
import { catalogue, LIMIT, parse, publicURL, readText, InputError } from './catalogue.js';
import { canSaveSource, download, errorText } from './sources.js';

function symbol(entry) {
  const badge = el('span', entry.symbol, 'collection-icon');
  if (!entry.symbol) badge.append(icon('globe'));
  badge.setAttribute('aria-hidden', 'true');
  return badge;
}

function external(text, url) {
  const link = el('a', text);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

export function sourceBrowser(app, manager, sources) {
  const { library, selectSource } = app;

  function tabs(browsing) {
    const bar = el('div', null, 'source-tabs');
    const mine = button('My sources', sources, '');
    const discover = button('Source library', () => browse(), '');
    for (const [b, active, name] of [
      [mine, !browsing, 'sources'],
      [discover, browsing, 'globe'],
    ]) {
      b.prepend(icon(name));
      b.setAttribute('aria-pressed', String(active));
      bar.append(b);
    }
    return bar;
  }

  function browse(returnTo) {
    const body = sheet('Sources');
    body.append(tabs(true), el('p', 'Preview channels before adding a collection.'));
    let current, group, restore;
    for (const entry of collections) {
      if (current !== entry.provider) {
        current = entry.provider;
        group = el('div', null, 'collection-group');
        group.setAttribute('role', 'group');
        group.ariaLabel = current;
        body.append(el('h3', current, 'provider'), group);
      }
      const item = installed(library.items, entry);
      const action = item ? (item.enabled ? 'Added' : 'Disabled') : entry.file ? 'Import' : 'Preview';
      const row = button(null, () => (item ? manage(entry, item) : preview(entry)), 'collection');
      row.ariaLabel = action + ' · ' + entry.label;
      const copy = el('span', null, 'collection-copy');
      copy.append(
        el('strong', entry.title),
        el(
          'small',
          item ? item.label + ' · ' + (item.remember ? 'Saved' : 'This session') : entry.description,
        ),
      );
      const hint = el('span', action, 'collection-action');
      if (item?.enabled) hint.prepend(icon('check'));
      row.append(symbol(entry), copy, hint);
      group.append(row);
      if (returnTo === entry.key) restore = row;
    }
    body.append(el('p', 'Lists can overlap. Availability varies by region and browser.'));
    if (restore) restore.focus();
  }

  function manage(entry, item) {
    const body = sheet(item.label);
    const back = () => browse(entry.key);
    body.append(
      el('strong', entry.provider + ' · ' + entry.title),
      el(
        'p',
        (item.enabled ? 'Enabled' : 'Disabled') +
          ' · ' +
          (item.remember ? 'Saved on this browser' : 'This session only'),
      ),
    );
    if (item.data)
      body.append(
        el('p', item.data.rows.length + ' entries · ' + item.data.warnings.length + ' skipped'),
      );
    if (item.error) body.append(el('p', item.error, 'error'));
    if (item.enabled)
      body.append(
        button('Disable collection', () => {
          manager.editSource(item);
          back();
        }),
      );
    body.append(button('Remove collection', () => manager.remove(item, back)));
    $('actions').append(
      button('Back', back),
      button(
        item.enabled ? 'View channels' : 'Enable collection',
        () => {
          if (!item.enabled) manager.editSource(item);
          selectSource(item.id);
          close();
        },
        'primary',
      ),
    );
  }

  function preview(entry) {
    let job;
    const body = sheet('Collection preview', () => job?.abort());
    const header = el('div', null, 'collection-heading');
    const text = el('div');
    text.append(el('h3', entry.label), el('p', entry.description));
    header.append(symbol(entry), text);
    body.append(header);
    const back = button('Back', () => browse(entry.key));
    const result = el('div', null, 'collection-preview');
    result.setAttribute('role', 'status');
    $('actions').append(back);
    const id = 'custom-' + crypto.randomUUID();
    const source = {
      id,
      namespace: id,
      label: entry.label,
      enabled: true,
      url: entry.url,
      collection: entry.key,
    };
    const siblings = collections.some(
      (other) =>
        other.provider === entry.provider &&
        installed(library.items, other) &&
        [other.key, entry.key].some((k) => k === 'free-world' || k === 'kodi-tv'),
    );
    if (siblings)
      body.append(
        el(
          'p',
          'Another collection from this provider includes some of the same channels. You may see duplicates in All sources.',
          'overlap',
        ),
      );
    if (entry.file) {
      const help = el(
        'p',
        'Download the TV playlist, then choose the saved file here. This provider requires a file import. ',
      );
      help.append(external('Personal use terms', 'https://www.tdtchannels.com/aviso-legal/'));
      const link = external('Download TV playlist', entry.file);
      link.className = 'source-download';
      const file = el('input');
      file.type = 'file';
      file.accept = '.m3u,.m3u8,.txt';
      file.onchange = () => {
        job?.abort();
        if (file.files.length) read(file.files[0]);
        else {
          result.replaceChildren();
          $('actions').replaceChildren(back);
        }
      };
      body.append(help, link, label(file, 'Choose a downloaded playlist'));
    }
    body.append(result);
    if (entry.url) read();

    async function read(file) {
      job?.abort();
      const controller = new AbortController();
      job = controller;
      const signal = AbortSignal.any([job.signal, AbortSignal.timeout(LIMIT.ms)]);
      $('actions').replaceChildren(back);
      result.replaceChildren(el('p', file ? 'Reading playlist…' : 'Loading channels…'));
      try {
        const data = file ? parse(await readText(file)) : await download(source, signal);
        signal.throwIfAborted();
        if (data.single) throw new InputError('Select an M3U channel list instead of a single stream.');
        const stations = catalogue([{ ...source, data }]);
        const stats = el('div', null, 'collection-stats');
        for (const [count, unit] of [
          [stations.length, 'Stations'],
          [stations.reduce((n, s) => n + s.variants.length, 0), 'Streams'],
          [data.warnings.length, 'Skipped'],
        ]) {
          const metric = el('div');
          metric.append(el('strong', count.toLocaleString()), el('small', unit));
          stats.append(metric);
        }
        const examples = el('ul', null, 'sample-stations');
        for (const s of stations.slice(0, 5)) {
          const line = el('li', s.name);
          line.prepend(icon('tv'));
          examples.append(line);
        }
        result.replaceChildren(stats, el('h3', 'Channel sample'), examples);
        let remember = false;
        if (canSaveSource(source, data)) {
          result.append(check('Remember on this browser', false, (v) => (remember = v)));
          const partial = data.rows.some((r) => !publicURL(r.url));
          result.append(
            el(
              'p',
              partial
                ? 'Only public entries are saved. Temporary links are fetched again when you reopen the player.'
                : 'Leave unchecked for this session only. Other apps on this site can read saved public data.',
            ),
          );
        } else
          result.append(
            el(
              'p',
              'This playlist contains potentially sensitive links. It will be available for this session only.',
            ),
          );
        const confirm = button(
          'Add collection',
          () => {
            if (controller.signal.aborted || !document.querySelector('dialog').open) return;
            const prior = installed(library.items, entry);
            if (prior) {
              manage(entry, prior);
              return;
            }
            confirm.disabled = true;
            Object.assign(source, { remember, attempt: Date.now() });
            library.items.push(source);
            library.replace(source, data);
            selectSource(id);
            close();
          },
          'primary',
        );
        $('actions').append(confirm);
      } catch (error) {
        if (controller.signal.aborted) return;
        result.replaceChildren(el('p', errorText(signal.reason || error), 'error'));
        if (!file) $('actions').append(button('Try again', () => read(), 'primary'));
      }
    }
  }
  return { tabs, browse };
}
