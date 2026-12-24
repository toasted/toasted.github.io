import { $, button, check, close, el, label, sheet } from './ui.js';
import { icon } from './icons.js';
import { states, scanPlan } from './health.js';
import { Scan } from './scanner.js';

const note = (text) => el('p', text);
const count = (n) => n.toLocaleString() + (n === 1 ? ' feed' : ' feeds');
const help = {
  Working: 'Playback advanced on this network within the last 24 hours.',
  Reachable: 'The feed responded within six hours. Playback still needs verification.',
  Unclear:
    'A redirect, timeout, browser restriction or unsupported format prevented a verdict. Try playing the feed.',
  Failed: 'The playlist or media failed on this network. Try again later.',
  Restricted: 'The provider denied access. A region limit or sign-in may apply.',
  Untested: 'No recent result for this network.',
};

function totals(plan, health, onPick) {
  const grid = el('div', null, 'health-stats');
  const counts = new Map(states.map((s) => [s, 0]));
  for (const { variant } of plan) {
    const state = health.state(variant);
    counts.set(state, counts.get(state) + 1);
  }
  for (const [state, n] of counts) {
    const tile = button(null, () => onPick(state), 'health-stat');
    tile.dataset.health = state;
    tile.ariaLabel = state + ' · ' + count(n);
    tile.append(el('strong', n.toLocaleString()), el('span', state));
    grid.append(tile);
  }
  return grid;
}

export function healthPanel(app) {
  const { health, library, prefs } = app;
  let scope, scan, redraw, selectionChanged;
  const getPlan = () => scanPlan(app.stations, scope, prefs.stars, health);
  const hasSource = (id) => library.items.some((s) => s.id === id && s.enabled);
  function open() {
    const ids = prefs.filters.source || [];
    scope = prefs.view === 'stars' ? 'stars' : ids.length === 1 && hasSource(ids[0]) ? ids[0] : 'all';
    dashboard();
  }
  function shortcut() {
    const b = button('Channel health', open, 'health-shortcut');
    b.prepend(icon('health'));
    const text = el('span', health.active.name);
    text.setAttribute('aria-hidden', 'true');
    b.append(text, icon('arrow'));
    return b;
  }
  function dashboard(message = '') {
    const body = sheet('Channel health', () => {
      redraw = null;
    });
    const network = el('select'),
      selection = el('select');
    const settings = button('Manage', profiles);
    const top = el('div', null, 'row health-top');
    const stats = el('div', null, 'health-overview');
    const start = button(
      'Scan channels',
      () => review(getPlan(), selection.selectedOptions[0].text),
      'primary',
    );
    for (const profile of health.profiles) network.add(new Option(profile.name, profile.id));
    network.value = health.active.id;
    network.onchange = () => {
      health.select(network.value);
      app.render(true);
    };
    top.append(label(network, 'Network profile'), settings);
    const hide = check('Hide failed and restricted feeds for 30 minutes', prefs.hideFailed, (on) => {
      prefs.hideFailed = on;
      app.save();
      app.render(true);
    });
    const remember = check('Remember results on this browser', health.remember, (on) => {
      health.remember = on;
      health.save();
    });
    body.append(
      top,
      note('After changing exit nodes, switch profiles here.'),
      label(selection, 'Check feeds from'),
      stats,
      hide,
      remember,
      note(
        'Saved public feeds only. Working lasts 24 hours, Reachable 6 hours and other results 30 minutes.',
      ),
    );
    if (message) body.prepend(el('p', message, 'health-summary'));
    function draw() {
      selection.replaceChildren(
        new Option('All enabled playlists', 'all'),
        new Option('Favourites', 'stars'),
        new Option('Retry failed, restricted or unclear', 'retry'),
      );
      for (const item of library.items) if (item.enabled) selection.add(new Option(item.label, item.id));
      selection.value = scope;
      if (!selection.value) selection.value = scope = 'all';
      const plan = getPlan();
      start.disabled = !plan.length;
      const title = el('div', null, 'row health-line');
      title.append(el('strong', count(plan.length)), el('small', 'Tap a status for details'));
      stats.replaceChildren(
        title,
        totals(plan, health, (state) => details(plan, state, () => dashboard())),
      );
      if (!plan.length)
        stats.append(
          note(
            scope === 'stars'
              ? 'Star a channel to include it here.'
              : scope === 'retry'
                ? 'No feeds need a retry on this profile.'
                : 'No enabled feeds in this selection.',
          ),
        );
    }
    selection.onchange = () => {
      scope = selection.value;
      draw();
    };
    redraw = draw;
    draw();
    $('actions').append(button('Done', close), start);
  }
  function profiles() {
    const body = sheet('Network profiles');
    body.append(
      note(
        'Switch your connection in Tailscale or on your device, then select the matching profile here. Profile names are stored on this browser.',
      ),
    );
    for (const p of health.profiles) {
      const line = el('div', null, 'row profile-row');
      const select = button(
        p.name,
        () => {
          health.select(p.id);
          app.render(true);
          dashboard();
        },
        'profile-name',
      );
      select.setAttribute('aria-pressed', String(health.active === p));
      if (health.active === p) select.prepend(icon('check'));
      line.append(
        select,
        button('Edit', () => edit(p)),
      );
      body.append(line);
    }
    const add = button('Add profile', () => edit(), 'primary');
    add.disabled = health.profiles.length >= 20;
    $('actions').append(
      button('Back', () => dashboard()),
      add,
    );
  }
  function edit(profile) {
    const body = sheet(profile ? 'Edit profile' : 'New profile');
    const input = el('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.placeholder = 'US VPS';
    input.maxLength = 32;
    input.value = profile?.name || '';
    const warning = el('p', null, 'error');
    warning.setAttribute('role', 'alert');
    const save = button(
      profile ? 'Save' : 'Create profile',
      () => {
        if (!health.change(input.value, profile)) {
          warning.textContent = 'Use a unique name without addresses or credentials.';
          input.focus();
          return;
        }
        app.render(true);
        dashboard();
      },
      'primary',
    );
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) save.click();
    };
    body.append(
      label(input, 'Profile name'),
      note('Use a short label like Home or US VPS. No IP address or login is needed.'),
      warning,
    );
    if (profile) {
      function confirm(remove) {
        const action = remove ? 'Delete profile' : 'Clear results';
        const panel = sheet(action + '?');
        panel.append(
          el('strong', profile.name),
          note(
            remove
              ? 'This removes the profile and its checks. Playlists and favourites stay intact.'
              : 'Remove all checks for this profile? Your channels and other profiles stay intact.',
          ),
        );
        $('actions').append(
          button('Cancel', () => edit(profile)),
          button(
            action,
            () => {
              if (remove) health.remove(profile);
              else {
                profile.records.clear();
                health.save();
              }
              app.render(true);
              dashboard();
            },
            'primary',
          ),
        );
      }
      body.append(button('Clear results', () => confirm(false)));
      if (health.profiles.length > 1) body.append(button('Delete profile', () => confirm(true)));
    }
    $('actions').append(button('Back', profiles), save);
    if (!profile) input.focus();
  }
  function details(plan, state, back) {
    const body = sheet(state + ' feeds');
    const entries = plan.filter((t) => health.state(t.variant) === state);
    body.append(el('strong', health.active.name + ' · ' + count(entries.length)), note(help[state]));
    const list = el('div', null, 'health-results');
    body.append(list);
    let shown = 0;
    const more = button('Show more', append);
    function append() {
      for (const { name, variant } of entries.slice(shown, shown + 40)) {
        const line = el('div', null, 'health-entry');
        line.dataset.health = state;
        const time = health.get(variant)?.at;
        const meta = [
          variant.memberships[0].label,
          variant.memberships[0].row.resolution,
          time && new Date(time).toLocaleString(),
        ].filter(Boolean);
        line.append(el('strong', name), el('small', meta.join(' · ')));
        list.append(line);
      }
      shown += 40;
      more.hidden = shown >= entries.length;
    }
    append();
    body.append(more);
    const show = button(
      'View channels',
      () => {
        prefs.filters = {
          source: ['all', 'retry', 'stars'].includes(scope) ? [] : [scope],
          status: [state],
        };
        prefs.view = scope === 'stars' ? 'stars' : 'all';
        $('search').value = '';
        app.save();
        app.render(true);
        close();
      },
      'primary',
    );
    show.disabled = !entries.length;
    $('actions').append(button('Back', back), show);
  }
  function review(plan, title) {
    const body = sheet('Review scan', () => {
      redraw = null;
    });
    const mode = el('select');
    mode.add(new Option('Quick check', 'quick'));
    mode.add(new Option('Muted playback test', 'play'));
    const cost = note('');
    const warning = note('');
    const start = button(
      'Start scan',
      () => {
        if (mode.value === 'play' && app.player.active) return;
        run(plan, title, mode.value === 'play', changed);
      },
      'primary',
    );
    body.append(
      el('strong', health.active.name + ' · ' + title),
      el('div', count(plan.length), 'scan-count'),
      label(mode, 'Check method'),
      cost,
      warning,
      note(
        'Only check streams you have permission to access. Each provider can see your connection. Checks run one at a time. Closing this window stops the scan.',
      ),
    );
    // Loading another region or enriching station metadata must not interrupt a
    // scan of an already loaded playlist. Stop if the reviewed data is replaced.
    const sources = library.items.filter((s) => s.enabled && (!hasSource(scope) || s.id === scope));
    const snapshot = sources.map((s) => s.data);
    const changed = () =>
      sources.some((s, i) => !s.enabled || !library.items.includes(s) || s.data !== snapshot[i]);
    function update() {
      const deep = mode.value === 'play';
      const stale = changed();
      const pending = sources.some((s) => s.loading);
      cost.textContent = deep
        ? 'Briefly plays each feed on mute to verify playback. This can use substantial mobile data. Use Wi-Fi for large lists.'
        : 'Reads a small part of each playlist or media response. Reachable feeds still need playback verification.';
      start.disabled = (deep && app.player.active) || stale || pending || !navigator.onLine;
      warning.textContent = stale
        ? 'The playlists changed. Go back to review the updated list.'
        : pending
          ? 'Waiting for the selected playlists to finish loading.'
          : !navigator.onLine
            ? 'Reconnect before scanning.'
            : deep && app.player.active
              ? 'Stop the current stream before a playback test, or use Quick check.'
              : plan.length > 100
                ? 'Large scans can take a long time. Try Favourites first.'
                : '';
      warning.hidden = !warning.textContent;
      warning.className = 'overlap';
    }
    mode.onchange = redraw = update;
    update();
    $('actions').append(
      button('Back', () => dashboard()),
      start,
    );
  }
  function run(plan, title, deep, changed) {
    let current;
    const body = sheet('Channel scan', () => {
      selectionChanged = null;
      scan = null;
      current.cancel();
      app.render();
    });
    const video = deep ? el('video') : undefined;
    const bar = el('progress');
    bar.max = plan.length;
    bar.ariaLabel = 'Scan progress';
    const number = el('strong', null, 'scan-count');
    const status = el('p');
    status.setAttribute('role', 'status');
    const name = el('strong', null, 'scan-name');
    const pause = button('Pause', () => {
      if (current.phase === 'Paused') {
        if (navigator.onLine && !document.hidden) current.start();
      } else current.pause();
    });
    const cancel = button('Cancel scan', () => current.cancel());
    body.append(el('strong', health.active.name + ' · ' + title), number, bar, status, name);
    if (video) {
      video.className = 'scan-video';
      video.muted = true;
      video.playsInline = true;
      body.append(video);
    }
    body.append(note('Switching apps pauses the scan. Closing it keeps completed checks.'));
    $('actions').append(cancel, pause);
    function draw(job) {
      if (job !== scan) return;
      if (job.phase === 'Complete' || job.phase === 'Cancelled') {
        scan = null;
        app.render();
        complete(plan, job.position, job.phase);
        return;
      }
      bar.value = job.position;
      number.textContent = job.position.toLocaleString() + ' / ' + plan.length.toLocaleString();
      status.textContent =
        job.phase === 'Paused' ? job.message : deep ? 'Testing playback…' : 'Checking response…';
      name.textContent = plan[job.position]?.name || '';
      pause.textContent = job.phase === 'Paused' ? 'Resume' : 'Pause';
    }
    selectionChanged = changed;
    current = scan = new Scan(plan, health, draw, { video });
    current.start();
  }
  function complete(plan, done, phase) {
    const back = () => complete(plan, done, phase);
    const body = sheet('Scan ' + phase.toLowerCase());
    body.append(
      el(
        'strong',
        health.active.name + ' · ' + done.toLocaleString() + ' of ' + count(plan.length) + ' checked',
      ),
      note('Current results for this selection. Tap a status to review the feeds.'),
      totals(plan, health, (state) => details(plan, state, back)),
      note(
        'Working means playback advanced. Reachable means the feed responded. Unclear results stay visible.',
      ),
      check('Hide failed and restricted feeds for 30 minutes', prefs.hideFailed, (on) => {
        prefs.hideFailed = on;
        app.save();
        app.render(true);
      }),
    );
    $('actions').append(
      button('Channel health', () => dashboard()),
      button('Done', close, 'primary'),
    );
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) scan?.pause('Paused while the player was in the background.');
  });
  window.addEventListener('offline', () => {
    scan?.pause('Offline. Reconnect to resume.');
    redraw?.();
  });
  window.addEventListener('online', () => redraw?.());
  return {
    open,
    shortcut,
    update: () => redraw?.(),
    changed: () => {
      if (selectionChanged?.()) scan?.cancel();
    },
    cancel: () => scan?.cancel(),
  };
}
