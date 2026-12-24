import { $, button, el, sheet, close } from './ui.js';
const scope = new URL('./', location.href).href;
const prefix = 'toasted.iptv.v2.shell-';
export async function cleanup() {
  if (!navigator.serviceWorker) return;
  const registrations = await navigator.serviceWorker.getRegistrations();
  for (const registration of registrations)
    if (registration.scope === scope) await registration.unregister();
  if ('caches' in window)
    for (const key of await caches.keys()) if (key.startsWith(prefix)) await caches.delete(key);
}
export function offline(app) {
  let registration,
    prompt,
    waiting,
    reload = false;
  let state = 'Checking browser support…';
  const supported = 'serviceWorker' in navigator && window.isSecureContext && 'caches' in window;
  const status = () => {
    $('offline').hidden = navigator.onLine;
  };
  status();
  window.addEventListener('offline', status);
  window.addEventListener('online', status);
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    prompt = e;
  });
  window.addEventListener('appinstalled', () => {
    prompt = null;
  });
  function update(worker) {
    if (!worker || !registration?.active) return;
    waiting = worker;
    $('update').hidden = false;
  }
  async function register() {
    if (!supported) {
      state = 'Offline files are unavailable in this browser.';
      return;
    }
    if (!app.prefs.offline) {
      state = 'Offline files are off.';
      return;
    }
    try {
      const existing = await navigator.serviceWorker.getRegistrations();
      if (existing.some((r) => r.scope !== scope && scope.startsWith(r.scope))) {
        state = 'An existing site worker covers this address. Offline setup skipped.';
        return;
      }
      registration = await navigator.serviceWorker.register('./sw.js', {
        scope: './',
        updateViaCache: 'none',
      });
      if (registration.scope !== scope) throw Error();
      function installing() {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && registration.active) update(worker);
          if (worker.state === 'activated') state = 'Offline player files are ready.';
          if (worker.state === 'redundant' && !registration.active)
            state = 'Could not save player files. Try again online.';
        });
      }
      state = registration.active ? 'Offline player files are ready.' : 'Saving player files…';
      installing();
      registration.addEventListener('updatefound', installing);
      update(registration.waiting);
    } catch {
      state = 'Offline files unavailable. You can still watch online.';
    }
  }
  if (supported)
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reload) location.reload();
      else if (waiting) {
        waiting = null;
        $('update').hidden = true;
        app.notice('Update ready. Reload when you finish watching.');
      }
    });
  $('update').onclick = () => {
    const body = sheet('Player update');
    body.append(
      el(
        'p',
        'Updating reloads this tab and stops the current stream. Your saved playlists and preferences remain.',
      ),
    );
    $('actions').append(
      button('Later', close),
      button(
        'Update and reload',
        () => {
          if (!waiting) return;
          reload = true;
          waiting.postMessage('activate-v2');
        },
        'primary',
      ),
    );
  };
  function settings() {
    const body = sheet('Installation and offline files');
    body.append(
      el('strong', state),
      el(
        'p',
        'A saved player can reopen your stored directory offline. Live playback still needs a connection. Media is never added to the offline cache.',
      ),
    );
    if (prompt)
      body.append(
        button(
          'Install player',
          async () => {
            const event = prompt;
            prompt = null;
            await event.prompt();
            close();
          },
          'primary',
        ),
      );
    else if (!matchMedia('(display-mode: standalone)').matches)
      body.append(el('p', 'If supported, choose Install or Add to Home Screen from the browser menu.'));
    if (supported)
      body.append(
        button(app.prefs.offline ? 'Remove offline files' : 'Enable offline files', async () => {
          try {
            if (app.prefs.offline) {
              await cleanup();
              registration = null;
              waiting = null;
              $('update').hidden = true;
              app.prefs.offline = false;
              state = 'Offline files removed. Close all player tabs to release the active worker.';
            } else {
              app.prefs.offline = true;
              await register();
            }
            app.save();
            settings();
          } catch {
            app.notice('Could not change offline files. Check storage access.');
          }
        }),
      );
  }
  register();
  return settings;
}
