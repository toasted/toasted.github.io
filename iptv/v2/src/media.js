import { publicURL } from './catalogue.js';

export class SleepTimer {
  constructor(
    stop,
    report,
    clock = { now: Date.now, set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) },
  ) {
    this.stop = stop;
    this.report = report;
    this.clock = clock;
  }
  set(minutes) {
    this.deadline = minutes ? this.clock.now() + minutes * 60000 : 0;
    this.check();
  }
  check() {
    this.clock.clear(this.job);
    if (!this.deadline) {
      this.report(0);
      return;
    }
    const left = this.deadline - this.clock.now();
    if (left <= 0) {
      this.deadline = 0;
      this.report(0);
      this.stop();
      return;
    }
    this.report(Math.ceil(left / 60000));
    this.job = this.clock.set(() => this.check(), Math.min(left, 15000));
  }
}
export function compatible(target, enabledSources) {
  const { row, variant, m } = target;
  if (
    !m.builtin ||
    !enabledSources.has(m.source) ||
    !publicURL(variant.url) ||
    m.language.includes('unknown')
  )
    return -1;
  return row.variants.findIndex(
    (other) =>
      other.variant.url !== variant.url &&
      publicURL(other.variant.url) &&
      other.memberships.some(
        (entry) =>
          entry.source === m.source &&
          entry.language.length === m.language.length &&
          entry.language.every((code) => m.language.includes(code)),
      ),
  );
}
export function choices(video, hls) {
  const controls = [];
  if (hls?.levels?.length > 1)
    controls.push({
      title: 'Quality',
      values: [
        'Auto',
        ...hls.levels.map((level, i) =>
          [
            level.height ? level.height + 'p' : 'Level ' + (i + 1),
            level.bitrate ? Math.round(level.bitrate / 1000) + ' kb/s' : '',
          ].join(' '),
        ),
      ],
      index: hls.autoLevelEnabled ? 0 : hls.currentLevel + 1,
      set: (i) => (hls.currentLevel = i - 1),
    });
  const audio = Array.from(hls?.audioTracks?.length ? hls.audioTracks : video.audioTracks || []);
  const title = (track, i) =>
    track.name || track.label || track.lang || track.language || 'Track ' + (i + 1);
  if (audio.length > 1)
    controls.push({
      title: 'Audio',
      values: audio.map(title),
      index: hls?.audioTracks?.length ? hls.audioTrack : audio.findIndex((t) => t.enabled),
      set: (i) => {
        if (hls?.audioTracks?.length) hls.audioTrack = i;
        else audio.forEach((t, n) => (t.enabled = i === n));
      },
    });
  const captions = Array.from(
    hls?.subtitleTracks?.length ? hls.subtitleTracks : video.textTracks || [],
  ).filter((t) => !t.kind || ['subtitles', 'captions'].includes(t.kind));
  if (captions.length)
    controls.push({
      title: 'Captions',
      values: ['Off', ...captions.map(title)],
      index:
        1 +
        (hls?.subtitleTracks?.length
          ? hls.subtitleTrack
          : captions.findIndex((t) => t.mode === 'showing')),
      set: (i) => {
        if (hls?.subtitleTracks?.length) hls.subtitleTrack = i - 1;
        else captions.forEach((t, n) => (t.mode = n === i - 1 ? 'showing' : 'disabled'));
      },
    });
  return controls;
}
export function measurements(video, player, last, now) {
  const hls = player.connection?.hls;
  const level = hls?.levels?.[hls.currentLevel];
  const stats = video.getVideoPlaybackQuality?.();
  const kbps = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v / 1000) + ' kb/s' : '—');
  const frames = stats?.totalVideoFrames;
  const dt = now - last.at;
  const fps =
    dt >= 900 && frames > last.frames && !video.paused && !globalThis.document?.hidden
      ? ((frames - last.frames) * 1000) / dt
      : null;
  last.frames = frames;
  last.at = now;
  const edge = hls?.latency;
  return {
    Level: level ? (hls.autoLevelEnabled ? 'Auto · ' : '') + (hls.currentLevel + 1) : '—',
    'Listed bitrate': kbps(level?.bitrate),
    'Bandwidth estimate': kbps(hls?.bandwidthEstimate),
    Codecs:
      [level?.videoCodec, level?.audioCodec]
        .filter((x) => typeof x === 'string' && /^[a-z0-9.,-]{1,48}$/i.test(x))
        .join(' / ') || '—',
    'Dropped / total': stats ? stats.droppedVideoFrames + ' / ' + frames : '—',
    'Measured FPS': fps ? fps.toFixed(1) : '—',
    'Behind live': level?.details?.live && Number.isFinite(edge) ? edge.toFixed(1) + ' s' : '—',
    Reconnects: player.reconnects ?? 0,
  };
}
