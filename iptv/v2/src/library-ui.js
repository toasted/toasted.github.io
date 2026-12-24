import { $, el, label, check, button, sheet, close } from './ui.js';
import { fold, readText } from './catalogue.js';
import { durable } from './storage.js';
import { backup, MAX_BACKUP, prepareRestore, validateBackup } from './backup.js';

export function downloadJSON(name, value) {
  const link = el('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(value)], { type: 'application/json' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
function redactedName(id) {
  const ref = JSON.parse(id);
  return ref[2] || 'Unavailable station';
}
export function manage(app) {
  const { library, prefs, save, render } = app;
  function editSource(item, remove = false) {
    library.cancel(item);
    if (remove || item.enabled) {
      app.player.release(item.id);
      prefs.filters.source = prefs.filters.source?.filter((id) => id !== item.id) || [];
    }
    if (remove) {
      if (!item.remember) {
        // Remove all ephemeral references while the source is still identifiable.
        const clean = durable(prefs, [item]);
        for (const k of ['stars', 'hidden', 'mappings', 'recent', 'last', 'previous', 'choices'])
          prefs[k] = clean[k];
      }
      library.remove(item);
    } else {
      item.enabled = !item.enabled;
      app.changed(item, true);
      if (item.enabled && !item.data && item.url) library.refresh(item);
    }
    save();
  }
  function remove(item, done) {
    const ids = prefs.stars.filter((id) => JSON.parse(id)[0] === item.id);
    const body = sheet('Remove playlist?');
    body.append(
      el('strong', item.label),
      el(
        'p',
        ids.length +
          ' affected favourites. ' +
          (item.remember
            ? 'Missing favourites stay available for relinking.'
            : 'Temporary favourites will disappear.'),
      ),
    );
    for (const id of ids.slice(0, 10))
      body.append(el('span', app.stations.find((s) => s.id === id)?.name || redactedName(id)));
    $('actions').append(
      button('Cancel', done),
      button(
        'Remove playlist',
        () => {
          editSource(item, true);
          done();
        },
        'primary',
      ),
    );
  }
  function relink(id) {
    const body = sheet('Relink favourite');
    const search = el('input'),
      matches = el('div', null, 'stack');
    search.type = 'search';
    function find() {
      const phrase = fold(search.value);
      matches.replaceChildren(
        ...app.stations
          .filter((s) => s.durable && fold(s.name).includes(phrase))
          .slice(0, 30)
          .map((s) =>
            button(s.name + ' · ' + s.variants[0].memberships[0].label, () => {
              prefs.stars = [...new Set(prefs.stars.map((key) => (key === id ? s.id : key)))];
              save();
              render();
              organise();
            }),
          ),
      );
      if (!matches.childNodes.length) matches.append(el('p', 'No matching saved channels.'));
    }
    body.append(
      el('p', 'Choose a replacement from a saved playlist for ' + redactedName(id) + '.'),
      label(search, 'Search saved channels'),
      matches,
    );
    search.oninput = find;
    find();
    search.focus();
  }
  function organise() {
    const body = sheet('Manage channels');
    const names = new Map(app.stations.map((s) => [s.id, s.name]));
    function change(fn, focus) {
      const top = body.scrollTop;
      fn();
      save();
      render();
      draw();
      body.scrollTop = top;
      if (focus)
        body
          .querySelectorAll('.favourite-row')
          [focus.index]?.querySelectorAll('button')
          [focus.which]?.focus({ preventScroll: true });
    }
    function draw() {
      body.replaceChildren(el('h3', 'Favourites'));
      if (!prefs.stars.length) body.append(el('p', 'Star a channel to arrange it here.'));
      prefs.stars.forEach((id, index) => {
        const row = el('div', null, 'row favourite-row');
        const name = names.get(id) || redactedName(id);
        row.append(el('span', name + (names.has(id) ? '' : ' · Unavailable')));
        if (!names.has(id)) row.append(button('Relink', () => relink(id)));
        else
          for (const dir of [-1, 1]) {
            const next = index + dir;
            const move = button(dir < 0 ? '↑' : '↓', () =>
              change(
                () => {
                  [prefs.stars[index], prefs.stars[next]] = [prefs.stars[next], id];
                },
                { index: next, which: dir < 0 ? 0 : 1 },
              ),
            );
            move.disabled = next < 0 || next >= prefs.stars.length;
            move.ariaLabel = (dir < 0 ? 'Move up ' : 'Move down ') + name;
            row.append(move);
          }
        const unstar = button('×', () => change(() => prefs.stars.splice(index, 1)));
        unstar.ariaLabel = 'Unstar ' + name;
        row.append(unstar);
        body.append(row);
      });
      body.append(el('h3', 'Hidden channels'));
      if (!prefs.hidden.length)
        body.append(el('p', 'Hide a channel from Stream info. Playback can continue.'));
      for (const id of prefs.hidden)
        body.append(
          button('Restore ' + (names.get(id) || redactedName(id)), () =>
            change(() => (prefs.hidden = prefs.hidden.filter((v) => v !== id))),
          ),
        );
    }
    draw();
  }
  function backups() {
    const body = sheet('Backup and restore');
    let include = false;
    const file = el('input');
    file.type = 'file';
    file.accept = '.json,application/json';
    const report = el('div', null, 'stack');
    body.append(
      el('h3', 'Export preferences'),
      el(
        'p',
        'Includes favourite order, hidden channels, saved guide links and preferences. History, private lists, streams and schedules stay out.',
      ),
      check('Include saved public playlist addresses', false, (on) => (include = on)),
      button('Download backup', () => {
        try {
          const data = backup(prefs, library.items, include);
          validateBackup(JSON.stringify(data));
          downloadJSON('iptv-preferences.json', data);
        } catch {
          report.textContent = 'This backup exceeds the supported size or contains unsupported data.';
        }
      }),
      el('h3', 'Restore from a file'),
      label(file, 'JSON backup · up to 1 MiB'),
      report,
    );
    file.onchange = async () => {
      report.replaceChildren();
      const selected = file.files[0];
      if (!selected) return;
      try {
        const value = validateBackup(await readText(selected, MAX_BACKUP));
        if (file.files[0] !== selected) return;
        const { added, conflicts } = prepareRestore(value, prefs, library.items);
        const missing = value.stars.filter((id) => !app.stations.some((s) => s.id === id)).length;
        report.append(
          el(
            'strong',
            value.stars.length +
              ' favourites · ' +
              value.hidden.length +
              ' hidden · ' +
              added.length +
              ' new playlists',
          ),
          el(
            'p',
            missing +
              ' unmatched favourites. ' +
              conflicts.length +
              ' conflicts. Existing playlists stay unchanged. New sources start disabled. Both options apply the imported settings. History will clear if disabled.',
          ),
        );
        for (const s of added) report.append(el('p', s.label + ' · ' + new URL(s.url).hostname));
        async function restore(replace) {
          const { next, added } = prepareRestore(value, prefs, library.items, replace);
          const result = await app.db.batch([
            ...added,
            { id: 'preferences', value: durable(next, [...library.items, ...added]) },
          ]);
          if (!result) {
            report.textContent = 'Could not save changes. Check storage access.';
            return;
          }
          Object.assign(prefs, next);
          library.items.push(...added);
          if (!prefs.history) app.clearPrevious();
          app.player.volume();
          app.rebuildIndex();
          close();
        }
        report.append(
          button('Merge favourites', () => restore(false), 'primary'),
          button('Replace favourites and links', () => {
            report.replaceChildren(
              el(
                'p',
                'Replace the current favourites, hidden list and guide mappings with this backup?',
              ),
              button('Cancel', backups),
              button('Confirm replace', () => restore(true), 'primary'),
            );
          }),
        );
      } catch {
        report.textContent = 'Invalid, oversized or unsupported backup. No changes made.';
      }
    };
  }
  return { editSource, remove, organise, backups };
}
