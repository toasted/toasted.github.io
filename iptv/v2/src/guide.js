import { $, el, check, label, button, sheet, close } from './ui.js';
import { readGuide } from './guide-reader.js';
import { fold, safeURL } from './catalogue.js';
import { HALF, HORIZON, current, guideKey, listings, prune, restoreGuide } from './xmltv.js';
import { keepAvailable, regionNames, regions } from './guide-sources.js';

const unavailable = (failed) => (failed?.length ? 'Unavailable · ' + failed.join(', ') : '');

export function guide(app, saved, now = Date.now) {
  const { prefs, db } = app;
  let guide = restoreGuide(saved);
  if (saved && !guide) app.notice('The saved guide could not be read. Add it again from TV guide.');
  let transient = {},
    useWorker = !!globalThis.Worker,
    lastAttempt = 0,
    error = '',
    job,
    saving = false,
    saveFailed = false,
    updatePage,
    timer;
  let selected,
    syncedStations = app.stations,
    offset = 0,
    page = 0,
    query = '',
    list = false;
  const reminders = new Map();
  const locale = (options) =>
    new Intl.DateTimeFormat('en-CA', { ...options, timeZone: prefs.zone || undefined });
  const day = (ms) => locale({ weekday: 'short', month: 'short', day: 'numeric' }).format(ms);
  const time = (ms, zone = false) =>
    locale({ hour: 'numeric', minute: '2-digit', timeZoneName: zone ? 'short' : undefined }).format(ms);
  const mapping = (station) => (guide?.remember && station.durable ? prefs.mappings : transient);
  const schedule = (station) => listings(guide?.data, station, mapping(station));
  const due = () => Math.floor(now() / HALF) * HALF;
  const lookup = (id) => app.stations.find((s) => s.id === id);
  function analyse(data, sample) {
    const hidden = new Set(prefs.hidden);
    const active = app.stations.filter((s) => !hidden.has(s.id));
    let matched = 0,
      currentCount = 0;
    const stamp = now();
    for (const station of active) {
      const rows = listings(data, station, data === guide?.data ? mapping(station) : {});
      if (rows.length) {
        matched++;
        if (sample && sample.length < 4) sample.push(station.name);
      }
      if (current(rows, stamp).item) currentCount++;
    }
    return {
      matched,
      total: active.length,
      currentCount,
      summary: matched + ' of ' + active.length + ' channels matched · ' + currentCount + ' on now',
    };
  }
  async function write() {
    if (!guide?.remember) return;
    const target = guide;
    saving = true;
    const id = await db.put(target);
    if (guide !== target) return;
    saving = false;
    saveFailed = id !== 'guide';
    if (saveFailed) target.remember = false;
    updatePage?.();
  }
  function cancelRead() {
    if (!job) return;
    const active = job;
    job = null;
    clearTimeout(active.timeout);
    clearTimeout(active.startup);
    active.worker?.terminate();
    active.controller.abort();
  }
  function read(input, callback, progress) {
    cancelRead();
    const active = { controller: new AbortController() };
    job = active;
    lastAttempt = now();
    active.timeout = setTimeout(
      () => finish({ error: 'Guide import timed out.' }),
      35000 * (input.regions?.length * 2 || 1),
    );
    function finish(result) {
      if (job !== active) return;
      cancelRead();
      callback(result);
    }
    function report(text) {
      if (job === active) progress?.(text);
    }
    // Some desktop browsers and preview hosts block module workers. Retry
    // locally only for a worker failure, never for invalid XML or HTTP errors.
    function inPage() {
      if (job !== active || active.inPage) return;
      active.inPage = true;
      useWorker = false;
      clearTimeout(active.startup);
      active.worker?.terminate();
      report('Reading schedule in this tab…');
      readGuide(input, report, active.controller.signal).then(finish);
    }
    if (!useWorker) return inPage();
    try {
      const worker = new Worker(new URL('./guide-worker.js', import.meta.url), { type: 'module' });
      active.worker = worker;
      active.startup = setTimeout(inPage, 5000);
      worker.onmessage = ({ data }) => {
        if (job !== active || active.inPage) return;
        clearTimeout(active.startup);
        if (data.progress) report(data.progress);
        else finish(data);
      };
      worker.onerror = (event) => {
        event.preventDefault();
        inPage();
      };
      worker.onmessageerror = inPage;
      worker.postMessage(input);
    } catch {
      inPage();
    }
  }
  function refresh() {
    if ((!guide?.url && !guide?.regions) || job) return;
    const original = guide;
    read(
      { url: original.url, regions: original.regions, now: now() },
      ({ result, error: message, canSave, failed }) => {
        if (guide !== original) return;
        if (result) {
          keepAvailable(result, original.data, failed);
          prune(result, now());
        }
        if (message || !result?.schedules.size || (!canSave && guide.remember)) {
          error = message || 'No current or upcoming public listings returned.';
        } else {
          guide.data = result;
          guide.updated = now();
          error = unavailable(failed);
        }
        guide.error = error;
        write();
        app.render();
        updatePage?.();
      },
    );
    updatePage?.();
  }
  function openImport() {
    let reading = false;
    const body = sheet('Add TV guide', () => {
      if (reading) cancelRead();
    });
    const options = el('div', null, 'stack');
    const input = el('input'),
      file = el('input'),
      status = el('div', null, 'stack');
    file.type = 'file';
    file.accept = '.xml,.gz,.xmltv';
    input.type = 'text';
    input.placeholder = 'https://…';
    input.autocomplete = 'off';
    status.setAttribute('role', 'status');
    const presets = el('div', null, 'collection-group');
    presets.setAttribute('role', 'group');
    presets.ariaLabel = 'Regional guides';
    const preferred = regions.filter((r) => prefs.filters.source?.includes(r.id)).map((r) => r.id);
    const selected = new Set(guide?.regions || (preferred.length ? preferred : ['CA']));
    for (const region of regions) {
      const row = el('label', null, 'collection guide-region');
      const flag = el('span', region.flag, 'collection-icon');
      flag.setAttribute('aria-hidden', 'true');
      const copy = el('span', null, 'collection-copy');
      copy.append(el('strong', region.name), el('small', region.detail));
      const box = el('input');
      box.type = 'checkbox';
      box.ariaLabel = region.name;
      box.checked = selected.has(region.id);
      box.onchange = () => {
        if (box.checked) {
          selected.add(region.id);
          input.value = file.value = '';
        } else selected.delete(region.id);
        status.replaceChildren();
      };
      row.append(flag, copy, box);
      presets.append(row);
    }
    options.append(
      el('h3', 'Regional guides'),
      el('p', 'Select one or more regions to see channel coverage.'),
      presets,
      el('p', 'Preview uses EPG.pw and i.mjh.nz (via GitHub) for personal viewing.'),
      el('h3', 'Or use your own XMLTV'),
      label(input, 'Guide URL'),
      label(file, 'Or choose a guide file'),
      el('p', 'Trusted HTTPS feeds, XML or gzip files up to 32 MiB each after decompression.'),
    );
    body.append(options, status);
    for (const field of [file, input]) {
      field.oninput = () => {
        if (field === file) input.value = '';
        else file.value = '';
        selected.clear();
        for (const box of presets.querySelectorAll('input')) box.checked = false;
        status.replaceChildren();
      };
    }
    function back(message) {
      options.hidden = false;
      $('heading').textContent = 'Add TV guide';
      status.replaceChildren();
      if (message) status.append(el('p', message, 'error'));
      $('actions').replaceChildren(preview);
      if (message) status.scrollIntoView({ block: 'nearest' });
      else body.scrollTop = 0;
      preview.focus({ preventScroll: true });
    }
    const preview = button(
      'Preview guide',
      () => {
        const url = safeURL(input.value.trim());
        const ids = selected.size
          ? regions.filter((r) => selected.has(r.id)).map((r) => r.id)
          : undefined;
        if (!ids && !url && !file.files.length) {
          back('Select a region, choose a guide file or enter a valid HTTPS URL.');
          return;
        }
        const title = ids ? regionNames(ids) : 'Custom XMLTV';
        const progress = el('p', 'Reading schedule…');
        options.hidden = true;
        $('heading').textContent = 'Guide preview';
        status.replaceChildren(el('h3', title), progress);
        body.scrollTop = 0;
        reading = true;
        $('actions').replaceChildren(
          button('Cancel', () => {
            cancelRead();
            reading = false;
            back();
          }),
        );
        read(
          { file: file.files[0], url, regions: ids, now: now() },
          ({ result, error: message, canSave, failed }) => {
            reading = false;
            if (message) return back(message);
            prune(result, now());
            if (!result.schedules.size)
              return back('No current or upcoming listings. Check the schedule dates.');
            let remember = false;
            const sample = [];
            const coverage = analyse(result, sample);
            status.replaceChildren(el('h3', title));
            if (ids) {
              const stats = el('div', null, 'collection-stats guide-coverage');
              for (const [count, label] of [
                [coverage.matched, 'Matched'],
                [coverage.currentCount, 'On now'],
                [coverage.total, 'Channels'],
              ]) {
                const metric = el('div');
                metric.append(el('strong', count.toLocaleString()), el('small', label));
                stats.append(metric);
              }
              status.append(stats);
            } else status.append(el('strong', coverage.summary));
            if (failed?.length) status.append(el('p', unavailable(failed), 'error'));
            if (ids && sample.length) {
              const examples = el('ul', null, 'sample-stations');
              for (const station of sample) examples.append(el('li', station));
              status.append(el('h3', 'Channel sample'), examples);
            }
            if (!sample.length)
              status.append(
                el(
                  'p',
                  'No automatic matches yet. After import, use Guide settings → Link guide channels to match stations manually.',
                ),
              );
            if (!ids || result.skipped || result.overlaps)
              status.append(
                el(
                  'p',
                  result.skipped +
                    ' skipped · ' +
                    result.overlaps +
                    (result.overlaps === 1 ? ' overlap.' : ' overlaps.'),
                ),
              );
            if (canSave)
              status.append(
                check('Remember this public guide on this browser', false, (on) => (remember = on)),
              );
            status.append(
              el(
                'p',
                canSave
                  ? 'Session only by default. Other apps on this site can read saved listings.' +
                      (ids || url ? ' Saved feeds refresh automatically.' : '')
                  : 'This guide can only be used for this session.',
              ),
            );
            if (guide)
              status.append(
                el(
                  'p',
                  'Using this guide replaces the current schedule and clears manual links and reminders.',
                ),
              );
            const use = button(
              'Use guide',
              () => {
                if (guide) {
                  prefs.mappings = {};
                  app.save();
                }
                transient = {};
                reminders.clear();
                guide = {
                  id: 'guide',
                  remember,
                  data: result,
                  url,
                  regions: ids,
                  updated: now(),
                  error: unavailable(failed),
                };
                saving = saveFailed = false;
                if (remember) write();
                else db.delete('guide');
                error = '';
                offset = page = 0;
                query = '';
                app.render();
                open();
              },
              'primary',
            );
            $('actions').replaceChildren(
              button('Back', () => back()),
              use,
            );
            use.focus({ preventScroll: true });
          },
          (text) => {
            progress.textContent = text;
          },
        );
      },
      'primary',
    );
    $('actions').append(preview);
  }
  function links() {
    const body = sheet('Link guide channels');
    const stationFilter = el('input'),
      channelFilter = el('input'),
      stationSelect = el('select'),
      channels = el('select');
    channels.ariaLabel = 'Guide channel';
    stationSelect.ariaLabel = 'Station';
    stationFilter.type = channelFilter.type = 'search';
    stationFilter.placeholder = 'Station name';
    channelFilter.placeholder = 'Guide channel or ID';
    const note = el('p');
    function fill() {
      const phrase = fold(stationFilter.value);
      const rows = app.stations.filter((s) => fold(s.name).includes(phrase));
      stationSelect.replaceChildren(...rows.slice(0, 200).map((s) => new Option(s.name, s.id)));
      if (rows.slice(0, 200).some((s) => s.id === app.player.selected))
        stationSelect.value = app.player.selected;
      chooseChannel();
    }
    function chooseChannel() {
      const s = lookup(stationSelect.value);
      const phrase = fold(channelFilter.value);
      const options = Array.from(guide.data.channels).filter(([id, name]) =>
        fold(name + ' ' + id).includes(phrase),
      );
      const match = s && guideKey(guide.data, s, mapping(s));
      if (s)
        options.sort(
          ([a, an], [b, bn]) =>
            Number(b === match) - Number(a === match) ||
            Number(fold(bn) === fold(s.name)) - Number(fold(an) === fold(s.name)),
        );
      channels.replaceChildren(
        ...options.slice(0, 200).map(([id, name]) => new Option(name + ' · ' + id, id)),
      );
      note.textContent = !s
        ? 'No matching station'
        : mapping(s)[s.id]
          ? 'Linked to ' + mapping(s)[s.id]
          : schedule(s).length
            ? 'Exact match · ' + match
            : 'No exact match. Check the proposed channel before linking.';
      link.disabled = !s || !channels.value;
      unlink.disabled = !s || !mapping(s)[s.id];
    }
    function assign(key) {
      const station = lookup(stationSelect.value);
      if (!station) return;
      const map = mapping(station);
      if (key) map[station.id] = key;
      else delete map[station.id];
      if (map === prefs.mappings) app.save();
      app.render();
      chooseChannel();
    }
    const link = button('Link channel', () => assign(channels.value), 'primary');
    const unlink = button('Unlink', () => assign(null));
    stationFilter.oninput = fill;
    stationSelect.onchange = channelFilter.oninput = chooseChannel;
    body.append(
      label(stationFilter, 'Find station'),
      label(stationSelect, 'Station'),
      note,
      label(channelFilter, 'Find guide channel'),
      label(channels, 'Guide channel'),
      el(
        'p',
        'Links persist only when both the guide and playlist are saved. Search to narrow long lists.',
      ),
    );
    $('actions').append(button('Guide', open), unlink, link);
    fill();
  }
  function manage() {
    const body = sheet('Guide settings');
    const zone = el('select');
    zone.add(new Option('Device time', ''));
    const zones = new Set([
      'UTC',
      'America/Toronto',
      ...(Intl.supportedValuesOf?.('timeZone') || []),
      prefs.zone,
    ]);
    for (const name of zones) if (name) zone.add(new Option(name, name));
    zone.value = prefs.zone;
    zone.onchange = () => {
      prefs.zone = zone.value;
      app.save();
      sync(selected);
    };
    body.append(
      label(zone, 'Display time zone'),
      button('Link guide channels', links),
      button('Replace guide', openImport),
    );
    if (guide.regions) body.prepend(el('strong', regionNames(guide.regions)));
    if (guide.url || guide.regions)
      body.append(
        button('Refresh guide', () => {
          open();
          refresh();
        }),
      );
    body.append(
      button('Remove guide', () => {
        sheet('Remove guide?').append(
          el('p', 'Remove the current schedule, saved links and open reminders?'),
        );
        $('actions').append(
          button('Cancel', manage),
          button(
            'Remove guide',
            () => {
              cancelRead();
              guide = null;
              transient = {};
              prefs.mappings = {};
              reminders.clear();
              db.delete('guide');
              app.save();
              app.render();
              close();
            },
            'primary',
          ),
        );
      }),
    );
    $('actions').append(button('Back to guide', open));
  }
  function details(station, item) {
    const body = sheet('Programme details');
    body.append(
      el('p', station.name + ' · ' + day(item.start)),
      el('h3', item.title),
      el('strong', time(item.start, true) + ' – ' + (item.end ? time(item.end, true) : 'End unknown')),
    );
    if (item.desc) body.append(el('p', item.desc));
    const key = JSON.stringify([station.id, item.start]);
    if (item.start > now()) {
      const reminder = button('', () => {
        if (reminders.has(key)) reminders.delete(key);
        else reminders.set(key, item);
        refreshLabel();
        scheduleTick();
      });
      const refreshLabel = () =>
        (reminder.textContent = reminders.has(key) ? 'Cancel reminder' : 'Remind me');
      refreshLabel();
      body.append(reminder, el('p', 'Reminders appear while this player is open.'));
    }
    $('actions').append(
      button('Back to guide', open),
      button(
        'Watch channel',
        () => {
          close();
          app.player.open(station.id);
        },
        'primary',
      ),
    );
  }
  function gridRow(station, entries, start, end, compact) {
    const row = el('div', null, 'guide-row');
    const stationName = button(
      station.name,
      () => {
        close();
        app.player.open(station.id);
      },
      'guide-name',
    );
    stationName.title = 'Watch ' + station.name;
    stationName.dataset.focusKey = station.id;
    row.append(stationName);
    const lane = el('div', null, 'lane');
    for (const item of entries) {
      const block = button(item.title, () => details(station, item), 'programme');
      block.prepend(el('small', time(item.start, true)));
      block.title = item.title + ' · ' + time(item.start, true);
      block.ariaLabel = station.name + ' · ' + block.title;
      block.dataset.focusKey = JSON.stringify([station.id, item.start, item.title]);
      if (item.start <= now() && item.end > now()) {
        block.classList.add('airing');
        block.setAttribute('aria-current', 'time');
        block.querySelector('small').prepend('Now · ');
      }
      if (!compact) {
        const left = Math.max(item.start, start);
        const right = Math.min(end, item.end ?? item.start + HALF);
        block.style.left = ((left - start) * 100) / (end - start) + '%';
        block.style.width = Math.max(0, ((right - left) * 100) / (end - start)) + '%';
      }
      lane.append(block);
    }
    if (!entries.length) lane.append(el('small', 'No listings'));
    row.append(lane);
    return row;
  }
  function open() {
    if (!guide) {
      openImport();
      return;
    }
    const body = sheet('TV guide', () => {
      media.onchange = null;
      updatePage = null;
      document.querySelector('dialog').classList.remove('wide');
    });
    document.querySelector('dialog').classList.add('wide');
    const summary = el('p'),
      controls = el('div', null, 'guide-tools'),
      search = el('input');
    const nav = el('div', null, 'wrap guide-nav'),
      grid = el('div', null, 'schedule'),
      range = el('strong');
    search.type = 'search';
    search.placeholder = 'Search programmes';
    search.ariaLabel = 'Search guide';
    search.value = query;
    const shift = (n) => {
      offset = Math.min(95, Math.max(0, offset + n));
      page = 0;
      draw();
    };
    const back = button('‹', () => shift(-1));
    back.ariaLabel = 'Previous half hour';
    const next = button('›', () => shift(1));
    next.ariaLabel = 'Next half hour';
    const date = el('select');
    date.ariaLabel = 'Guide date';
    const mode = button('', () => {
      list = !list;
      page = 0;
      draw();
    });
    const media = matchMedia('(max-width:700px)');
    const previous = button('Previous', () => {
      page--;
      draw();
    });
    const more = button('Next', () => {
      page++;
      draw();
    });
    const pages = el('span');
    date.onchange = () => {
      offset = Number(date.value);
      page = 0;
      draw();
    };
    controls.append(search, mode, button('Guide settings', manage));
    nav.append(
      button('Now', () => {
        offset = page = 0;
        query = search.value = '';
        draw();
      }),
      back,
      next,
      date,
      range,
    );
    body.append(controls, summary, nav, grid);
    $('actions').append(pages, previous, more);
    function draw() {
      const focused = grid.contains(document.activeElement)
        ? document.activeElement.dataset.focusKey
        : null;
      const start = due() + offset * HALF;
      const compact = list || media.matches;
      const end = start + 4 * HALF;
      const cutoff = Math.min(end, now() + HORIZON);
      const phrase = fold(query);
      summary.textContent =
        analyse(guide.data).summary +
        ' · ' +
        (job
          ? 'Refreshing…'
          : error || guide.error
            ? 'Stale · ' + (error || guide.error)
            : 'Updated ' + day(guide.updated) + ' ' + time(guide.updated)) +
        ' · ' +
        (saving
          ? 'Saving…'
          : saveFailed
            ? 'Could not save on this browser. Session only.'
            : guide.remember
              ? 'Saved on this browser'
              : 'Session only');
      mode.hidden = media.matches;
      mode.textContent = compact ? 'Grid' : 'List';
      grid.classList.toggle('compact', compact || !!phrase);
      back.disabled = offset === 0;
      next.disabled = offset === 95;
      const dates = new Map();
      for (let i = 0; i < 96; i++) {
        const label = day(due() + i * HALF);
        if (!dates.has(label)) dates.set(label, i);
      }
      date.replaceChildren(...Array.from(dates, ([d, i]) => new Option(d, i, false, d === day(start))));
      range.textContent = phrase ? 'Next 48 hours' : time(start, true);
      const hidden = new Set(prefs.hidden);
      const filtered = app.stations
        .filter((s) => !hidden.has(s.id))
        .map((station) => {
          const rows = schedule(station);
          const match = fold(station.name).includes(phrase);
          const entries = rows.filter((r) =>
            phrase
              ? (r.end ?? r.start) > now() &&
                r.start < now() + HORIZON &&
                (match || fold(r.title).includes(phrase))
              : (r.end ?? r.start) > start && r.start < cutoff,
          );
          return { station, entries, matched: !!rows.length, match };
        })
        .filter((v) => v.match || v.entries.length)
        .sort((a, b) => Number(b.matched) - Number(a.matched));
      const total = Math.max(1, Math.ceil(filtered.length / 16));
      page = Math.min(page, total - 1);
      pages.textContent = page + 1 + ' / ' + total;
      previous.disabled = !page;
      more.disabled = page + 1 >= total;
      grid.replaceChildren();
      if (!compact && !phrase) {
        const axis = el('div', null, 'axis');
        for (let ms = start; ms < end; ms += HALF) axis.append(el('span', time(ms)));
        grid.append(axis);
        const stamp = now();
        if (stamp >= start && stamp < end) {
          const marker = el('span', null, 'now-marker');
          marker.setAttribute('aria-hidden', 'true');
          marker.style.setProperty('--fraction', String((stamp - start) / (end - start)));
          grid.append(marker);
        }
      }
      if (!filtered.length) grid.append(el('p', 'No matches.'));
      for (const { station, entries } of filtered.slice(page * 16, page * 16 + 16))
        grid.append(gridRow(station, entries, start, end, compact || !!phrase));
      if (focused)
        (
          Array.from(grid.querySelectorAll('button')).find((b) => b.dataset.focusKey === focused) ||
          search
        ).focus({ preventScroll: true });
    }
    search.oninput = () => {
      query = search.value;
      page = 0;
      draw();
    };
    media.onchange = draw;
    updatePage = draw;
    draw();
  }
  function sync(id) {
    selected = id;
    // Saved schedules may open before the playlist has refilled temporary feeds.
    if (syncedStations !== app.stations) {
      syncedStations = app.stations;
      updatePage?.();
    }
    const strip = $('listings'),
      station = lookup(id);
    strip.hidden = !guide || !station;
    if (strip.hidden) return;
    const { item, next, progress } = current(schedule(station), now());
    const meter = el('progress');
    meter.ariaLabel = 'Programme progress';
    meter.max = 1;
    meter.value = progress;
    strip.replaceChildren(
      el('strong', item ? 'Now · ' + item.title : 'No listings'),
      el('span', next ? 'Next · ' + time(next.start) + ' ' + next.title : ''),
    );
    if (item) strip.append(meter);
    strip.onclick = () => (item ? details(station, item) : open());
  }
  function scheduleTick() {
    clearTimeout(timer);
    const stamp = now(),
      deadlines = Array.from(reminders.values(), (r) => r.start);
    timer = setTimeout(
      tick,
      Math.max(0, Math.min(60000 - (stamp % 60000), ...deadlines.map((t) => t - stamp))),
    );
  }
  function tick() {
    const stamp = now();
    for (const [key, item] of reminders)
      if (item.start <= stamp) {
        reminders.delete(key);
        if (!item.end || item.end > stamp) app.notice('Starting now · ' + item.title);
      }
    if (guide) {
      prune(guide.data, stamp);
      if (
        guide.remember &&
        (guide.url || guide.regions) &&
        stamp - guide.updated >= 43200000 &&
        stamp - lastAttempt > 300000
      )
        refresh();
      sync(selected);
      updatePage?.();
      app.repaint();
    }
    scheduleTick();
  }
  $('guide').onclick = open;
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) tick();
  });
  window.addEventListener('pagehide', () => {
    clearTimeout(timer);
    cancelRead();
  });
  window.addEventListener('pageshow', () => tick());
  if (guide) prune(guide.data, now());
  scheduleTick();
  return {
    sync,
    stop: () => {
      clearTimeout(timer);
      cancelRead();
      guide = null;
      reminders.clear();
    },
    programme: (station) => guide && current(schedule(station), now()).item?.title,
  };
}
