import { Player, mediaFactory } from './player.js';
import { $, avatar, button, close, details, el, sheet, star } from './ui.js';
import { downloadJSON } from './library-ui.js';
import { choices, compatible, measurements, SleepTimer } from './media.js';
import { label } from './ui.js';
import { setIcon } from './icons.js';
import { search } from './catalogue.js';
import { record } from './storage.js';
import { playbackState } from './health.js';

export function watch(app, toggle) {
  const { prefs, save, render, health } = app;
  const stage = $('stage'),
    video = stage.querySelector('video');
  let target,
    last = prefs.startLast ? prefs.last : null,
    previous = prefs.previous,
    recorded,
    infoTimer,
    hideTimer;
  const byId = (id) => app.stations.find((s) => s.id === id);
  const rowFor = (id) => byId(id) && search([byId(id)])[0];
  const player = new Player(mediaFactory(video), update);
  const timer = new SleepTimer(
    () => player.stop(),
    (minutes) => {
      $('timer').hidden = !minutes;
      $('timer').textContent = 'Sleep in ' + minutes + ' min';
    },
  );
  document.addEventListener('visibilitychange', () => timer.check());
  window.addEventListener('pageshow', () => timer.check());
  window.addEventListener('pagehide', () => {
    clearInterval(infoTimer);
    timer.set(0);
  });
  player.alternative = (old, reason) => {
    if (!prefs.autoSwitch || !old) return;
    const enabled = new Set(app.library.items.filter((s) => s.enabled).map((s) => s.id));
    const index = compatible(old, enabled);
    if (index === -1) return;
    health.observe(old.variant, playbackState(reason), old.route);
    target = choose(old.row, index);
    return target;
  };
  function release(source) {
    if (!target || !target.row.variants.some((v) => v.memberships.some((m) => m.source === source)))
      return;
    if (target.m.source === source) {
      target = null;
      player.stop('Ready');
      player.target = null;
      target = null;
    } else
      target.row = {
        ...target.row,
        variants: target.row.variants.filter(
          (v) => v.variant === target.variant || !v.memberships.some((m) => m.source === source),
        ),
      };
  }
  const returnId = () => (last === target?.station.id ? previous : last);
  const active = () =>
    ['Connecting', 'Buffering', 'Reconnecting', 'Playing', 'Paused', 'Press play'].includes(
      player.phase,
    );
  function choose(row, index) {
    const { station, variants } = row;
    const hint = prefs.choices[station.id];
    const preferred = hint && variants.find((v) => v.memberships.some((m) => m.row.hint === hint));
    const available = (v) => !['Failed', 'Restricted'].includes(health.state(v.variant));
    const choice =
      variants[index] ||
      (preferred && available(preferred) && preferred) ||
      variants.find((v) => health.state(v.variant) === 'Working') ||
      variants.find(available) ||
      preferred ||
      variants[0];
    return { station, variant: choice.variant, m: choice.memberships[0], row, route: health.active };
  }
  function tune(row, index) {
    if (!row) return;
    if (document.body.classList.contains('list-open')) document.body.classList.remove('list-open');
    target = choose(row, index);
    player.tune(target);
  }
  function update() {
    if (
      player.phase === 'Connecting' &&
      $('heading').textContent === 'Stream info' &&
      document.querySelector('dialog').open
    )
      close();
    if (target && (player.phase === 'Playing' || player.phase === 'Failed')) {
      const { station, variant } = target;
      const current = byId(station.id)?.variants.find((v) => v.url === variant.url) || variant;
      health.observe(
        current,
        player.phase === 'Failed' ? playbackState(player.detail) : 'Working',
        target.route,
      );
      if (player.phase === 'Playing' && recorded !== player.generation) {
        recorded = player.generation;
        if (last !== station.id) {
          previous = last;
          last = station.id;
        }
        if (station.durable) {
          record(prefs, station.id, Date.now());
          if (prefs.history && variant.hint) prefs.choices[station.id] = variant.hint;
          save();
        } else record(prefs, station.id, Date.now());
      }
    }
    render();
    reveal();
  }
  function play() {
    if (!target) return;
    if (!active()) {
      target.route = health.active;
      player.tune(target);
    } else if (player.suspended) player.play();
    else if (player.connection) player.pause();
  }
  function sync(rows) {
    if (player.phase === 'Stopped' || player.phase === 'Ended') timer.set(0);
    $('pip').hidden = !(
      player.success &&
      active() &&
      document.pictureInPictureEnabled &&
      video.requestPictureInPicture
    );
    if (player.phase === 'Ready') {
      const row = rows.find((r) => r.station.id === last) || rowFor(last) || rows[0];
      target = row && choose(row);
    }
    const phase = player.phase,
      message = $('message');
    const paused = ['Paused', 'Press play'].includes(phase);
    const playLabel = active() && !paused ? 'Pause' : 'Play';
    setIcon($('play'), playLabel.toLowerCase(), playLabel);
    $('play').disabled = !target || phase === 'Reconnecting';
    $('stop').disabled = !active() && phase !== 'Failed';
    $('previous').disabled = !byId(returnId());
    $('bigPlay').hidden = !target || (active() && !paused) || phase === 'Failed';
    $('phase').textContent = target
      ? phase + (player.switched && active() ? ' · Switched feed' : '')
      : 'Select a station';
    $('phase').dataset.state = phase;
    stage.classList.toggle('picture', active() && player.success && !!player.connection);
    message.hidden = phase !== 'Failed';
    if (message.hidden) message.replaceChildren();
    $('favourite').disabled = $('info').disabled = !target;
    if (!target) {
      $('title').textContent = 'Choose a channel';
      $('subtitle').textContent = '';
      $('logo').replaceChildren();
      $('feeds').hidden = true;
      return;
    }
    const { station, m, row } = target;
    $('title').textContent = station.name;
    const sub = [m.label, details(m)].join(' · ');
    $('subtitle').textContent = sub;
    if (m.row.resolution)
      $('subtitle').append(el('span', ' · ' + m.row.resolution + ' listed', 'quality'));
    $('subtitle').title = $('subtitle').textContent;
    $('logo').replaceChildren(avatar(m));
    star($('favourite'), station, prefs.stars);
    $('feeds').hidden = row.variants.length < 2;
    $('feeds').textContent = row.variants.length + ' feeds';
    if (phase === 'Failed') {
      const actions = [
        el('strong', 'Can’t play this stream'),
        el('p', player.detail),
        button('Retry', play, 'primary'),
      ];
      const alternative = row.variants.findIndex((v) => v.variant.url !== target.variant.url);
      if (alternative >= 0) actions.push(button('Another feed', () => tune(row, alternative)));
      if (byId(returnId())) actions.push(button('Return', goBack));
      message.replaceChildren(...actions);
    }
  }
  function goBack() {
    tune(rowFor(returnId()));
  }
  function info() {
    if (!target) return;
    const { station, m, variant } = target;
    const body = sheet('Stream info', () => clearInterval(infoTimer));
    const dl = el('dl');
    body.append(dl);
    let report;
    const previousSample = {};
    const sample = () => {
      const t = video.currentTime;
      let buffer;
      for (let i = 0; i < video.buffered.length; i++) {
        if (video.buffered.start(i) <= t && video.buffered.end(i) >= t)
          buffer = video.buffered.end(i) - t;
      }
      const values = {
        Station: m.builtin ? station.name : 'Custom station',
        Source: m.builtin ? variant.memberships.map((x) => x.label).join(', ') : 'Custom playlist',
        Edition: station.conflict
          ? 'Conflicting country tags'
          : m.builtin
            ? station.external || '—'
            : '—',
        Engine: player.engine,
        State: player.phase,
        'Video size': video.videoWidth ? video.videoWidth + ' × ' + video.videoHeight : '—',
        'Listed quality': m.row.resolution || '—',
        'Buffer ahead': buffer == null ? '—' : buffer.toFixed(1) + ' s',
        Elapsed:
          player.started == null
            ? '—'
            : Math.floor(((player.finished ?? performance.now()) - player.started) / 1000) + ' s',
        'Last failure': player.lastError || '—',
        ...measurements(video, player, previousSample, performance.now()),
      };
      const { Station, Source, Edition, ...safe } = values;
      report = safe;
      dl.replaceChildren(
        ...Object.entries(values).flatMap(([key, value]) => [el('dt', key), el('dd', value)]),
      );
    };
    body.append(el('p', health.active.name + ' · ' + health.state(variant)));
    sample();
    infoTimer = setInterval(sample, 1000);
    $('actions').append(
      button(prefs.hidden.includes(station.id) ? 'Unhide channel' : 'Hide channel', () => {
        if (prefs.hidden.includes(station.id))
          prefs.hidden = prefs.hidden.filter((id) => id !== station.id);
        else prefs.hidden.push(station.id);
        save();
        render();
        close();
      }),
      button('Save diagnostics', () => downloadJSON('stream-info.json', report)),
    );
    body.append(
      el('p', 'Quality in the playlist is advertised by the source. Video size comes from the player.'),
    );
  }
  function tools() {
    const body = sheet('Playback options');
    const connection = player.connection;
    const tracks = choices(video, connection?.hls);
    if (!tracks.length)
      body.append(
        el(
          'p',
          connection
            ? 'No alternative quality, audio or captions reported by this feed.'
            : 'Play a channel to see available tracks and quality.',
        ),
      );
    for (const control of tracks) {
      const select = el('select');
      control.values.forEach((title, i) => select.add(new Option(title, i)));
      select.selectedIndex = Math.max(0, control.index);
      select.onchange = () => {
        if (player.connection === connection) control.set(select.selectedIndex);
      };
      body.append(label(select, control.title));
    }
    body.append(
      el('h3', 'Sleep timer'),
      el(
        'p',
        timer.deadline
          ? 'Stopping in ' + Math.ceil((timer.deadline - Date.now()) / 60000) + ' min.'
          : 'Stop playback automatically after a set time.',
      ),
    );
    const buttons = el('div', null, 'wrap');
    for (const n of [15, 30, 60, 90])
      buttons.append(
        button(n + ' min', () => {
          timer.set(n);
          close();
        }),
      );
    body.append(buttons);
    if (timer.deadline)
      body.append(
        button('Cancel sleep timer', () => {
          timer.set(0);
          close();
        }),
      );
  }
  $('timer').onclick = $('options').onclick = tools;
  $('pip').onclick = async () => {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch {
      sheet('Picture in picture').append(el('p', 'The browser could not open a floating player.'));
    }
  };
  function volume() {
    video.muted = prefs.muted;
    try {
      video.volume = prefs.volume;
    } catch {
      $('volume').hidden = true;
    }
    $('volume').value = prefs.muted ? 0 : prefs.volume;
    setIcon($('mute'), prefs.muted ? 'muted' : 'volume', prefs.muted ? 'Unmute' : 'Mute');
  }
  function mute() {
    prefs.muted = !prefs.muted;
    if (!prefs.muted && !prefs.volume) prefs.volume = 0.7;
    volume();
    save();
  }
  function fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else if (stage.requestFullscreen) stage.requestFullscreen().catch(() => {});
    else video.webkitEnterFullscreen?.();
  }
  document.addEventListener('fullscreenchange', reveal);
  document.onfullscreenchange = () =>
    setIcon(
      $('full'),
      document.fullscreenElement ? 'exit' : 'full',
      document.fullscreenElement ? 'Leave fullscreen' : 'Fullscreen',
    );
  $('full').hidden = !document.fullscreenEnabled && !video.webkitEnterFullscreen;
  $('feeds').onclick = () => {
    const body = sheet('Choose a feed');
    target.row.variants.forEach(({ variant, memberships }, i) => {
      const m = memberships[0];
      const name = [
        'Feed ' + (i + 1),
        m.label,
        details(m),
        m.row.resolution,
        health.state(variant),
        variant === target.variant ? 'Selected' : '',
      ]
        .filter(Boolean)
        .join(' · ');
      body.append(
        button(name, () => {
          close();
          tune(target.row, i);
        }),
      );
    });
  };
  $('volume').oninput = () => {
    prefs.volume = Number($('volume').value);
    prefs.muted = !prefs.volume;
    volume();
    save();
  };
  $('mute').onclick = mute;
  $('favourite').onclick = () => toggle(target.station);
  $('info').onclick = info;
  $('play').onclick = $('bigPlay').onclick = play;
  $('previous').onclick = goBack;
  $('stop').onclick = () => player.stop();
  $('full').onclick = fullscreen;
  let touchControls = matchMedia('(pointer: coarse)').matches;
  function reveal(event) {
    if (event?.pointerType) touchControls = event.pointerType !== 'mouse';
    clearTimeout(hideTimer);
    stage.classList.remove('quiet');
    if (player.phase === 'Playing') {
      hideTimer = setTimeout(() => stage.classList.add('quiet'), touchControls ? 4000 : 2800);
    }
  }
  stage.onpointermove = stage.onpointerdown = stage.onpointerup = stage.onfocusin = reveal;
  stage.onpointerleave = (event) => {
    // Touch and pen also fire pointerleave on lift. Keep the timer from pointerup.
    if (event.pointerType === 'mouse' && !event.buttons && player.phase === 'Playing') {
      clearTimeout(hideTimer);
      stage.classList.add('quiet');
    }
  };
  stage.ondblclick = (e) => {
    if (e.target === stage || e.target === video) fullscreen();
  };
  volume();
  app.clearPrevious = () => {
    last = previous = null;
  };
  return {
    tune,
    release,
    volume,
    tools,
    open: (id) => tune(rowFor(id)),
    sync,
    stop: () => player.stop(),
    get active() {
      return active();
    },
    get phase() {
      return player.phase;
    },
    get selected() {
      return target?.station.id;
    },
    key(e) {
      const action = { m: mute, p: goBack, i: info, f: fullscreen, ' ': play }[e.key.toLowerCase()];
      if (!action || (e.key === ' ' && e.target.closest('button'))) return;
      e.preventDefault();
      action();
    },
  };
}
