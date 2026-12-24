const paths = {
  health: 'M2 12h4l3-8 5 16 3-8h5',
  options: 'M3 5h8m4 0h6M3 12h3m4 0h11M3 19h11m4 0h3M11 3h4v4h-4zM6 10h4v4H6zM14 17h4v4h-4z',
  guide: 'M3 4h18v16H3zM3 9h18M3 14h18M9 4v16M15 9v5',
  pip: 'M3 4h18v16H3zM12 11h6v6h-6z',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',
  panel: 'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2M9 4v16',
  sources: 'm12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
  plus: 'M12 5v14M5 12h14',
  x: 'M6 6l12 12M6 18 18 6',
  settings:
    'm10 2-.6 2.5-2.7 1.6L4.2 5.4l-2 3.4L4 10.6v2.8l-1.8 1.8 2 3.4 2.5-.7 2.7 1.6.6 2.5h4l.6-2.5 2.7-1.6 2.5.7 2-3.4-1.8-1.8v-2.8l1.8-1.8-2-3.4-2.5.7-2.7-1.6L14 2zM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  tv: 'M4 4h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V6q0-2 2-2M8 21h8',
  star: 'm12 2.2 3 6.3 7 1-5 4.9 1.2 7L12 18l-6.2 3.4 1.2-7-5-4.9 7-1z',
  recent: 'M3 11a9 9 0 1 1 2.3 7M3 5v6h6m3-4v5l3 2',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
  filters: 'M3 7h3m4 0h11M3 17h11m4 0h3M6 5h4v4H6zM14 15h4v4h-4z',
  down: 'm6 9 6 6 6-6',
  refresh: 'M20 11a8 8 0 0 0-14-5L3 9m0-5v5h5m-4 4a8 8 0 0 0 14 5l3-3m0 5v-5h-5',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v5M12 7.5v.1',
  volume: 'M11 4 6 9H2v6h4l5 5zM15 8a6 6 0 0 1 0 8m3.5-11a10 10 0 0 1 0 14',
  muted: 'M11 4 6 9H2v6h4l5 5zM16 9l6 6m0-6-6 6',
  previous: 'M5 5v14m14-14L8 12l11 7z',
  play: 'M6 4.2a1 1 0 0 1 1.5-.8l13 7.8a1 1 0 0 1 0 1.6l-13 7.8A1 1 0 0 1 6 19.8Z',
  pause: 'M5 4h4v16H5zM15 4h4v16h-4z',
  stop: 'M5 5h14v14H5z',
  theatre: 'M2 5h20v14H2z',
  full: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  exit: 'M9 3v6H3m12-6v6h6M9 21v-6H3m12 6v-6h6',
  bars: 'M4 9v6m5-11v16m5-13v10m5-8v6',
  check: 'M4 12l5 5L20 6',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-8 10 0 20 8-10 0-20',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', paths[name]);
  if (['play', 'pause', 'stop', 'previous'].includes(name)) path.setAttribute('fill', 'currentColor');
  svg.append(path);
  return svg;
}
export function setIcon(btn, name, label) {
  btn.replaceChildren(icon(name));
  btn.setAttribute('aria-label', label);
  btn.title = label;
}
