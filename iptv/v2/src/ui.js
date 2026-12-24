import { icon } from './icons.js';
import { display } from './catalogue.js';
export const $ = (id) => document.getElementById(id);
export function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
export function button(text, fn, cls = 'outline') {
  const b = el('button', text, cls);
  b.onclick = fn;
  return b;
}
export function label(input, title) {
  const l = el('label', title, 'field');
  l.append(input);
  return l;
}
export function check(title, checked, onchange) {
  const box = el('input');
  box.type = 'checkbox';
  box.checked = checked;
  const l = el('label', null, 'check');
  l.append(box, title);
  box.onchange = () => onchange(box.checked);
  return l;
}
export function star(button, station, stars) {
  const saved = stars.includes(station.id);
  button.setAttribute('aria-pressed', String(saved));
  button.title = (saved ? 'Remove favourite' : 'Add favourite') + ' · ' + station.name;
  button.setAttribute('aria-label', button.title);
}
export function avatar(m) {
  const name = m.row.name;
  const letters = name
    .split(/[\s-]+/)
    .slice(0, 2)
    .map((x) => x[0])
    .join('')
    .toUpperCase();
  const initials = el('span', letters, 'avatar tint' + ((name.codePointAt(0) + name.length) % 7));
  if (m.builtin && m.row.logo?.startsWith('https://')) {
    const img = el('img');
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      initials.className = 'avatar branded';
      initials.replaceChildren(img);
    };
    img.onerror = () => img.remove();
    img.src = m.row.logo;
    initials.append(img);
  }
  return initials;
}
export const details = (m) =>
  [
    m.genre[0] === 'unknown' ? 'Uncategorised' : m.genre[0],
    ...m.language.filter((v) => v !== 'unknown').map((v) => display('language', v)),
  ].join(' · ');

const dialog = document.querySelector('dialog');
let cleanup, opener;
export function sheet(heading, dispose) {
  if (!dialog.open) opener = document.activeElement;
  cleanup?.();
  cleanup = dispose;
  $('heading').textContent = heading;
  $('body').replaceChildren();
  $('actions').replaceChildren();
  if (!dialog.open) dialog.showModal();
  $('body').scrollTop = 0;
  $('close').focus();
  return $('body');
}
export function close() {
  dialog.close();
}
dialog.onclose = () => {
  // The browser queues this event. The user may already be in another sheet
  // or typing in search after the dialog restored its original focus.
  if (dialog.open) return;
  cleanup?.();
  cleanup = null;
  if (document.activeElement === document.body && opener?.isConnected)
    opener.focus({ preventScroll: true });
  opener = null;
};
$('close').onclick = close;
dialog.onclick = (e) => {
  if (e.target === dialog && !dialog.matches(':hover')) close();
};
export const modalOpen = () => dialog.open;
export function initIcons() {
  for (const node of document.querySelectorAll('[data-icon]')) {
    node.prepend(icon(node.dataset.icon));
    if (node.ariaLabel) node.title = node.ariaLabel;
  }
}

// Keep focus attached to a station, not its former row number.
export class Directory {
  constructor(tune, toggle) {
    this.tune = tune;
    this.toggle = toggle;
    this.rows = [];
    $('scroll').onscroll = () => this.paint();
    $('list').onkeydown = (e) => {
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const index = this.rows.findIndex((r) => r.station.id === this.focus);
      if (index === 0 && e.key === 'ArrowUp') {
        $('filters').focus();
        return;
      }
      const next =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? this.rows.length - 1
            : index + (e.key === 'ArrowUp' ? -1 : 1);
      this.move(next, true);
    };
  }
  move(index, focus = false) {
    if (!this.rows[index]) return;
    const viewport = $('scroll');
    const y = index * this.height;
    if (y < viewport.scrollTop) viewport.scrollTop = y;
    if (y + this.height > viewport.scrollTop + viewport.clientHeight)
      viewport.scrollTop = y + this.height - viewport.clientHeight;
    this.focus = this.rows[index].station.id;
    this.paint(true);
    if (focus) $('list').querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
  }
  update(rows, stars, selected, phase, reset = false) {
    this.rows = rows;
    this.stars = stars;
    this.selected = selected;
    this.phase = phase;
    this.height = parseInt(getComputedStyle($('list')).getPropertyValue('--height'));
    if (reset) $('scroll').scrollTop = 0;
    if (!rows.some((r) => r.station.id === this.focus)) this.focus = rows[0]?.station.id;
    $('list').style.height = rows.length * this.height + 'px';
    this.paint(true);
  }
  resize() {
    const rowHeight = parseInt(getComputedStyle($('list')).getPropertyValue('--height'));
    if (this.height && rowHeight !== this.height) {
      const pos = $('scroll').scrollTop / this.height;
      this.height = rowHeight;
      $('list').style.height = this.rows.length * this.height + 'px';
      $('scroll').scrollTop = pos * this.height;
    }
    this.paint(true);
  }
  paint(force = false) {
    if (!this.height) return;
    const viewport = $('scroll'),
      list = $('list');
    const start = Math.max(0, Math.floor(viewport.scrollTop / this.height) - 4);
    const end = Math.min(this.rows.length, start + Math.ceil(viewport.clientHeight / this.height) + 9);
    if (!force && start === this.start && this.end === end) return;
    this.start = start;
    this.end = end;
    const refocus = list.contains(document.activeElement);
    const starFocused = document.activeElement.classList.contains('star');
    const fragment = document.createDocumentFragment();
    for (let i = start; i < end; i++) {
      const row = this.rows[i],
        { station, variants } = row;
      const m = variants[0].memberships[0];
      const line = el('div', null, 'channel');
      line.style.top = i * this.height + 'px';
      line.setAttribute('role', 'listitem');
      line.setAttribute('aria-setsize', this.rows.length);
      line.setAttribute('aria-posinset', i + 1);
      const active = station.id === this.selected;
      const btn = button('', () => this.tune(row), 'tune');
      const fav = button('', () => this.toggle(station), 'star');
      fav.append(icon('star'));
      star(fav, station, this.stars);
      const text = el('span', null, 'text');
      text.append(
        el('strong', station.name),
        el(
          'small',
          this.programme?.(station) ||
            details(m) + (variants.length > 1 ? ' · ' + variants.length + ' feeds' : ''),
        ),
      );
      // A station can have a failed primary and a working alternate.
      const state = ['Working', 'Reachable', 'Untested', 'Unclear', 'Restricted', 'Failed'].find(
        (status) => variants.some((v) => v.state === status),
      );
      if (state && state !== 'Untested') {
        const mark = el('span', state + ' · ', 'feed-state');
        mark.dataset.health = state;
        text.querySelector('small').prepend(mark);
      }
      btn.append(avatar(m), text);
      btn.title = station.name;
      if (active) {
        line.classList.add('active');
        btn.setAttribute('aria-current', 'true');
        btn.append(icon(this.phase === 'Playing' ? 'bars' : 'play'));
      }
      line.append(btn, fav);
      btn.tabIndex = fav.tabIndex = this.focus === station.id ? 0 : -1;
      line.onfocusin = () => {
        for (const old of list.querySelectorAll('[tabindex="0"]')) old.tabIndex = -1;
        this.focus = station.id;
        btn.tabIndex = fav.tabIndex = 0;
      };
      fragment.append(line);
    }
    if (!fragment.querySelector('[tabindex="0"]') && fragment.firstChild) {
      this.focus = this.rows[start].station.id;
      for (const b of fragment.firstChild.children) b.tabIndex = 0;
    }
    list.replaceChildren(fragment);
    if (refocus)
      list
        .querySelector((starFocused ? '.star' : '.tune') + '[tabindex="0"]')
        ?.focus({ preventScroll: true });
  }
}
