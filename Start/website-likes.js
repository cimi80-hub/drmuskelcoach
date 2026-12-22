(() => {
  'use strict';
  const root = document.querySelector('[data-website-like]');
  if (!root) return;
  const endpoint = 'https://muskel-coach-server.cimi80.workers.dev/website-likes';
  const storageKey = 'dmc_website_like_v1';
  const button = root.querySelector('[data-like-button]');
  const label = root.querySelector('[data-like-label]');
  const count = root.querySelector('[data-like-count]');
  const status = root.querySelector('[data-like-status]');
  const formatter = new Intl.NumberFormat(document.documentElement.lang || 'de');
  const valid = value => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value || '');
  let ready = false, busy = false, liked = false;
  function readToken() {
    try { const token = localStorage.getItem(storageKey); return valid(token) ? token : null; } catch { return null; }
  }
  function newToken() {
    const value = crypto.randomUUID();
    try { localStorage.setItem(storageKey, value); if (localStorage.getItem(storageKey) !== value) throw new Error(); }
    catch { throw new Error('storage'); }
    return value;
  }
  async function getState(action, token) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const options = { cache: 'no-store', credentials: 'omit', signal: controller.signal };
      if (token) Object.assign(options, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, token })
      });
      const response = await fetch(endpoint, options);
      const data = await response.json();
      if (response.status === 429) throw new Error('rate');
      if (!response.ok || data.ok !== true || !Number.isSafeInteger(data.count) || data.count < 0 ||
          (token && typeof data.liked !== 'boolean')) throw new Error('server');
      return { count: data.count, liked: Boolean(data.liked) };
    } finally { clearTimeout(timeout); }
  }
  function render(state) {
    liked = state.liked;
    ready = true;
    count.textContent = formatter.format(state.count);
    button.setAttribute('aria-pressed', String(liked));
    label.textContent = root.dataset.action;
    status.textContent = liked ? root.dataset.liked : '';
  }
  function fail(err) {
    ready = false;
    label.textContent = root.dataset.retry;
    status.textContent = err.message === 'rate' ? root.dataset.rate : err.message === 'storage' ? root.dataset.storage : root.dataset.error;
  }
  function setBusy(value) {
    busy = value;
    button.disabled = value;
    root.setAttribute('aria-busy', String(value));
  }
  async function refresh() {
    if (busy) return;
    setBusy(true);
    try { const token = readToken(); render(await getState('status', token)); }
    catch (err) { fail(err); }
    finally { setBusy(false); }
  }
  button.addEventListener('click', async () => {
    if (busy) return;
    if (!ready) { await refresh(); return; }
    setBusy(true);
    try {
      const token = readToken() || newToken();
      const next = await getState(liked ? 'unlike' : 'like', token);
      render(next);
      if (!next.liked) {
        try { if (readToken() === token) localStorage.removeItem(storageKey); } catch {}
        status.textContent = root.dataset.removed;
      }
    } catch (err) { fail(err); }
    finally { setBusy(false); }
  });
  window.addEventListener('storage', event => { if (event.key === storageKey && !busy) refresh(); });
  window.addEventListener('pageshow', event => { if (event.persisted && !busy) refresh(); });
  refresh();
})();
