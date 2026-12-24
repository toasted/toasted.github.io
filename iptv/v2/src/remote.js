import { $, close, modalOpen } from './ui.js';

function focusable(root) {
  return [
    ...root.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href]'),
  ].filter((el) => el.getClientRects().length && el.tabIndex !== -1);
}
function centre(el) {
  const { x, y, width, height } = el.getBoundingClientRect();
  return { x: x + width / 2, y: y + height / 2 };
}
function nearest(elements, target, dx, dy) {
  const origin = centre(target);
  let choice,
    best = Infinity;
  for (const el of elements) {
    const point = centre(el);
    const x = point.x - origin.x,
      y = point.y - origin.y;
    const forward = x * dx + y * dy,
      side = Math.abs(y * dx - x * dy);
    if (forward < 4) continue;
    const distance = forward + side * 3;
    if (distance < best) {
      best = distance;
      choice = el;
    }
  }
  return choice;
}
export function navigation() {
  const dialog = document.querySelector('dialog');
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const target = e.target instanceof Element ? e.target : document.activeElement;
    const input = target.matches('input,textarea,[contenteditable]');
    if (['BrowserBack', 'GoBack', 'Escape', 'Backspace'].includes(e.key)) {
      if (input && e.key === 'Backspace') return;
      if (modalOpen()) {
        e.preventDefault();
        close();
      } else if (document.fullscreenElement) {
        e.preventDefault();
        document.exitFullscreen();
      } else if (document.body.classList.contains('list-open')) {
        e.preventDefault();
        document.body.classList.remove('list-open');
        $('panel').focus();
      } else if (document.body.classList.contains('collapsed')) {
        e.preventDefault();
        $('panel').click();
        $('panel').focus();
      }
      return;
    }
    if (e.key === 'OK' || e.key === 'Select') {
      if (target.matches('button')) {
        e.preventDefault();
        target.click();
      }
      return;
    }
    const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const step = directions[e.key];
    if (!step) return;
    const [dx, dy] = step;
    if (target.matches('select') && !dx) return;
    if (
      input &&
      ((e.target.type === 'checkbox' && !modalOpen()) || (dx && e.target.type !== 'checkbox'))
    )
      return;
    const root = modalOpen() ? dialog : document.fullscreenElement || document;
    const controls = focusable(root);
    const tune = $('list').querySelector('.tune[tabindex="0"]');
    let next;
    if (target === document.body) next = tune || controls[0];
    else if (target.closest('#list') && dx) {
      if (dx > 0) next = target.classList.contains('star') ? $('play') : target.nextElementSibling;
      else next = target.classList.contains('star') ? target.previousElementSibling : $('filters');
    } else if (
      !modalOpen() &&
      target.closest('#controls') &&
      dx < 0 &&
      target === $('play') &&
      tune?.getClientRects().length
    )
      next = tune;
    else if (target.closest('.guide-row') && dx) {
      const row = target.closest('.guide-row');
      const buttons = focusable(row);
      next = buttons[buttons.indexOf(target) + dx];
      if (!next && !row.closest('.compact')) {
        const shift = dialog.querySelector(
          dx < 0 ? '[aria-label="Previous half hour"]' : '[aria-label="Next half hour"]',
        );
        if (shift && !shift.disabled) {
          e.preventDefault();
          shift.click();
          shift.focus();
          return;
        }
      }
    } else next = nearest(controls, target, dx, dy);
    if (!next || next.disabled || !next.getClientRects().length) return;
    e.preventDefault();
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
}
