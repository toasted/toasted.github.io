import { $, button, check, close, el, label, sheet } from './ui.js';
import { catalogue, display, legacy, LIMIT, parse, readText, safeURL } from './catalogue.js';
import { canRemember, download, errorText } from './sources.js';
import { manage } from './library-ui.js';
import { states } from './health.js';
import { sourceBrowser } from './source-browser.js';
import { clearHistory } from './storage.js';

const note = (text) => el('p', text);
function field(placeholder, value = '') {
  const input = el('input');
  input.type = 'text';
  input.autocomplete = 'off';
  input.placeholder = placeholder;
  input.value = value;
  return input;
}
const describe = (data) => {
  const warnings = [...new Set(data.warnings)].slice(0, 4).join(', ');
  return (
    data.rows.length +
    ' entries · ' +
    data.warnings.length +
    ' skipped' +
    (warnings ? ' (' + warnings + ')' : '')
  );
};
function age(stamp) {
  return stamp ? new Date(stamp).toLocaleString() : 'Never';
}

export function sheets(app) {
  const { library, prefs, save, render, results, selectSource } = app;
  const manager = manage(app);
  const curated = sourceBrowser(app, manager, sources);
  function filters() {
    const body = sheet('Filters');
    let draft = structuredClone(prefs.filters);
    const apply = button(
      '',
      () => {
        prefs.filters = draft;
        save();
        render(true);
        close();
      },
      'primary',
    );
    function count() {
      const n = results(draft).length;
      apply.textContent = 'Show ' + n + (n === 1 ? ' channel' : ' channels');
    }
    function build() {
      body.replaceChildren();
      const memberships = app.stations.flatMap((s) => s.variants.flatMap((v) => v.memberships));
      for (const [field, title] of Object.entries({
        source: 'Source',
        genre: 'Genre',
        language: 'Language',
        country: 'Country',
        status: 'Channel health · ' + app.health.active.name,
      })) {
        const group = el('fieldset');
        group.append(el('legend', title));
        const options =
          field === 'source'
            ? library.items.filter((s) => s.enabled).map((s) => s.id)
            : field === 'status'
              ? states
              : [...new Set(memberships.flatMap((m) => m[field]))].sort((a, b) =>
                  display(field, a).localeCompare(display(field, b)),
                );
        const values = (draft[field] ||= []);
        for (const value of new Set([...options, ...values])) {
          const title =
            field === 'source'
              ? library.items.find((s) => s.id === value)?.label || 'Unavailable'
              : field === 'status' && value === 'Working'
                ? 'Works on this network'
                : display(field, value);
          group.append(
            check(title, values.includes(value), (active) => {
              if (active) values.push(value);
              else values.splice(values.indexOf(value), 1);
              count();
            }),
          );
        }
        body.append(group);
      }
      count();
    }
    build();
    $('actions').append(
      button('Clear all', () => {
        draft = {};
        build();
      }),
      apply,
    );
  }
  function add(existing) {
    let controller;
    const body = sheet(existing ? 'Replace playlist' : 'Add playlist', () => controller?.abort());
    const name = field('My playlist', existing?.label);
    name.maxLength = 60;
    const url = field('https://…');
    const file = el('input');
    file.type = 'file';
    file.accept = '.m3u,.m3u8,.txt';
    const feedback = el('div');
    feedback.setAttribute('role', 'status');
    if (!existing)
      body.append(button('Browse source library', () => curated.browse(), 'browse-shortcut'));
    body.append(
      note(
        'Open a trusted M3U directory or a single HLS URL. Use only sources you have permission to watch.',
      ),
      label(name, 'Playlist name'),
      label(url, 'HTTPS URL'),
      label(file, 'Or choose a local M3U file'),
      note('Local files need absolute stream URLs. To update a file, choose it again under Sources.'),
      feedback,
    );
    const preview = button(
      'Preview',
      async () => {
        feedback.replaceChildren();
        const location = safeURL(url.value.trim());
        if (!location && !file.files.length) {
          feedback.textContent = 'Choose a file or enter a valid HTTPS URL.';
          return;
        }
        const id = existing?.id || 'custom-' + crypto.randomUUID();
        const source = {
          id,
          namespace: id,
          label: name.value.trim() || 'My playlist',
          collection: undefined,
          enabled: true,
          url: location,
        };
        controller = new AbortController();
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(LIMIT.ms)]);
        preview.disabled = true;
        preview.textContent = 'Reading…';
        try {
          const data = location ? await download(source, signal) : parse(await readText(file.files[0]));
          if (signal.aborted) {
            signal.throwIfAborted();
          }
          const allowed = canRemember(data) && !/[:/?=]|token|secret|passw/i.test(source.label);
          if (existing?.remember && !allowed) {
            feedback.textContent =
              'Cannot replace a saved list with sensitive data. Add it for this session instead.';
            return;
          }
          const rows = catalogue([{ ...source, data }]);
          feedback.append(
            el(
              'strong',
              data.single
                ? 'One HLS stream'
                : rows.length + ' stations · ' + rows.flatMap((s) => s.variants).length + ' streams',
            ),
            note(describe(data)),
            note(
              rows
                .slice(0, 3)
                .map((r) => r.name)
                .join(' · '),
            ),
            note(
              'This session only by default. Saved public lists and their addresses can be read by other apps on this site. Never save private provider data.',
            ),
          );
          let remember = false;
          if (existing?.remember) {
            remember = true;
            feedback.append(note('This replaces the remembered public playlist.'));
          } else if (allowed)
            feedback.append(
              check('Remember on this browser', false, (v) => {
                remember = v;
              }),
            );
          else feedback.append(note('Session only. This list may contain sensitive links.'));
          const confirm = button(
            existing ? 'Replace playlist' : 'Add playlist',
            () => {
              const item = existing || source;
              if (!existing) library.items.push(item);
              else library.cancel(item);
              Object.assign(item, source, { remember, attempt: Date.now() });
              library.replace(item, data);
              selectSource(id);
              close();
            },
            'primary',
          );
          $('actions').replaceChildren(confirm);
        } catch (error) {
          feedback.textContent = errorText(error);
        } finally {
          preview.disabled = false;
          preview.textContent = 'Preview';
        }
      },
      'primary',
    );
    for (const input of [url, file, name])
      input.oninput = () => {
        controller?.abort();
        if (input === url) file.value = '';
        if (input === file) url.value = '';
        feedback.replaceChildren();
        $('actions').replaceChildren(preview);
      };
    $('actions').append(preview);
  }
  function sources() {
    const panel = sheet('Sources', () => {
      app.sourcesUpdated = null;
    });
    const body = el('div', null, 'source-items');
    panel.append(curated.tabs(false), app.checks.shortcut(), body);
    function draw() {
      body.replaceChildren(
        note('The four default lists come from IPTV-org. A failed refresh keeps your last usable copy.'),
      );
      for (const item of library.items) {
        const section = el('section', null, 'source-item');
        section.append(
          el('strong', item.label),
          note(
            (item.remember ? 'Saved' : 'This session') +
              ' · ' +
              (item.data ? describe(item.data) : 'No entries'),
          ),
          note('Last attempt · ' + age(item.attempt)),
          note('Last success · ' + age(item.success)),
        );
        if (item.partial)
          section.append(note('Showing the saved subset. Sensitive links are omitted from storage.'));
        if (item.error) section.append(el('p', (item.data ? 'Stale · ' : '') + item.error, 'error'));
        const actions = el('div', null, 'wrap');
        if (item.pending)
          actions.append(
            button('Review ' + item.pending.rows.length + ' entries', () => {
              const body = sheet('Review smaller playlist');
              body.append(
                note(
                  item.label +
                    ' dropped from ' +
                    item.data.rows.length +
                    ' to ' +
                    item.pending.rows.length +
                    ' entries.',
                ),
                note(describe(item.pending)),
                note(
                  item.pending.rows
                    .slice(0, 5)
                    .map((r) => r.name)
                    .join(' · '),
                ),
              );
              $('actions').append(
                button('Keep saved', () => {
                  library.cancel(item);
                  item.error = 'Kept saved playlist.';
                  app.changed(item, false);
                  sources();
                }),
                button(
                  'Replace',
                  () => {
                    library.replace(item, item.pending);
                    sources();
                  },
                  'primary',
                ),
              );
            }),
          );
        actions.append(button(item.enabled ? 'Disable' : 'Enable', () => manager.editSource(item)));
        if (item.url && item.enabled) {
          const refresh = button(item.loading ? 'Refreshing…' : 'Refresh', () => library.refresh(item));
          refresh.disabled = !!item.loading;
          actions.append(refresh);
        }
        if (!item.builtin) {
          actions.append(
            button('Rename', () => {
              const body = sheet('Rename playlist'),
                input = field('Name', item.label);
              input.maxLength = 60;
              body.append(label(input, 'Playlist name'));
              $('actions').append(
                button(
                  'Save',
                  () => {
                    if (!input.value.trim() || /[:/?=]|token|secret|passw/i.test(input.value)) {
                      input.setCustomValidity('Use a short name without links or credentials.');
                      input.reportValidity();
                      return;
                    }
                    item.label = input.value.trim();
                    app.changed(item, true);
                    sources();
                  },
                  'primary',
                ),
              );
            }),
            button('Replace', () => add(item)),
            button('Remove', () => manager.remove(item, sources)),
          );
        }
        section.append(actions);
        body.append(section);
      }
    }
    app.sourcesUpdated = draw;
    draw();
    $('actions').append(button('Add playlist', () => add(), 'primary'));
  }
  function review() {
    const body = sheet('Review old favourites');
    let cookie;
    try {
      cookie = document.cookie;
    } catch {
      cookie = '';
    }
    const matches = legacy(cookie, library.items);
    body.append(
      note(
        'These are guesses based on current playlist positions. Check each station before adding it. The original cookie stays unchanged.',
      ),
    );
    const choices = new Set();
    if (!matches.length) body.append(note('No readable old favourites on this host.'));
    for (const { id, old, name } of matches) {
      if (id && app.stations.some((s) => s.id === id)) {
        body.append(
          check(old + ' · ' + name + ' (possible match)', false, (v) =>
            v ? choices.add(id) : choices.delete(id),
          ),
        );
      } else {
        body.append(
          button(old + ' · Unknown — search manually', () => {
            app.clear();
            close();
            setTimeout(() => $('search').focus(), 0);
          }),
        );
      }
    }
    $('actions').append(
      button(
        'Add selected',
        () => {
          prefs.stars = [...new Set([...prefs.stars, ...choices])];
          save();
          render();
          close();
        },
        'primary',
      ),
    );
  }
  function settings() {
    const body = sheet('Settings');
    body.append(
      el('h3', 'Display'),
      check('Living-room mode', prefs.tvMode, (on) => {
        prefs.tvMode = on;
        save();
        render();
      }),
      button('Installation and offline files', app.offline),
      el('h3', 'Playback'),
      check('Start with the last successful channel', prefs.startLast, (on) => {
        prefs.startLast = on;
        save();
      }),
      check('Try one matching feed after a failure', prefs.autoSwitch, (on) => {
        prefs.autoSwitch = on;
        save();
      }),
      app.checks.shortcut(),
      check('Hide failed and restricted feeds for 30 minutes', prefs.hideFailed, (on) => {
        prefs.hideFailed = on;
        save();
        render();
      }),
      button('Sleep timer', () => app.player.tools()),
      el('h3', 'Viewing history'),
      check('Remember recent stations', prefs.history, (on) => {
        prefs.history = on;
        if (!on) {
          clearHistory(prefs);
          app.clearPrevious();
        }
        save();
        render();
      }),
      note(
        'Up to 25 successful stations on this browser. Turning history off clears saved history and the last station.',
      ),
      button('Clear history', (e) => {
        clearHistory(prefs);
        app.clearPrevious();
        save();
        render();
        e.target.textContent = 'History cleared';
      }),
      el('h3', 'Favourites'),
      button('Manage channels', manager.organise),
      button('Review old favourites', review),
      button('Backup and restore', manager.backups),
      el('h3', 'Local data'),
      note(
        'Public playlists and nearby public channel logos load from third parties. Playback contacts the selected provider. Custom logos stay off. Session playlists disappear on reload.',
      ),
      button('Reset v2 data', () => {
        const body = sheet('Reset v2 data?');
        body.append(
          note(
            'This removes v2 playlists, favourites, history, guide and preferences on this browser. Offline files will refresh on reload. The original player and other projects stay unchanged.',
          ),
        );
        body.append(button('Backup and restore', manager.backups));
        $('actions').append(button('Cancel', close), button('Reset v2 data', app.reset, 'primary'));
      }),
    );
  }
  return { add, filters, sources, settings };
}
