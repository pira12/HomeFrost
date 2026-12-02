// App tiles, bookmark cards and the server box, and keeping their live values (status, uptime) current.
import { api, resolveUrl, iconEl, el, formatUptime, formatBytes, toast } from '../common.js';
import { $, st } from './state.js';
import { pageOf } from './pages.js';
import { updateFolder } from './groups.js';
import { showPage } from './view.js';
import { locale, t } from '../i18n.js';

let lastSys = null;
export function renderSystem(sys) {
  const box = $('sys');
  const sig = JSON.stringify(sys && [sys.hostname, formatUptime(sys.uptime), sys.load != null ? sys.load.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '', formatBytes(sys.memTotal)]);
  if (sig === lastSys) return;
  lastSys = sig;
  box.replaceChildren();
  if (!sys) { box.classList.add('hidden'); return; }
  const host = el('span', 'host');
  host.append(el('span', 'dot ok'), el('span', null, sys.hostname || t('Server')));
  box.append(host);
  const stat = (label, value, opt) => {
    if (!value && value !== 0) return;
    const s = el('span', `stat${opt ? ' opt' : ''}`);
    s.append(`${label} `, el('b', null, value));
    box.append(s);
  };
  stat(t('Up'), formatUptime(sys.uptime));
  stat(t('Load'), sys.load != null ? sys.load.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '', true);
  stat('RAM', formatBytes(sys.memTotal), true);
  box.classList.remove('hidden');
}

function statusText(app) {
  const s = app.status;
  if (!s) return app.state === 'link' ? '' : stateText(app.state);
  const uptime = s.uptime != null && s.uptime < 100 ? ` · ${t('{pct}% up in 24 h', { pct: s.uptime.toLocaleString(locale) })}` : '';
  return (s.up ? `${t('Up')}${s.ms != null ? ` · ${s.ms} ms` : ''}` : `${t('Down')}${s.error ? `: ${s.error}` : ''}`) + uptime;
}

// A container's state, as words.
function stateText(state) {
  return { running: t('Running'), stopped: t('Stopped'), error: t('Needs attention'), starting: t('Starting'), stopping: t('Stopping') }[state] || state;
}

// In edit mode each tile gets a hide button: for apps that are down for now, or sites a proxy still lists.
function hideButton(app) {
  const b = el('button', 'tile-hide', t('Hide'));
  b.type = 'button';
  b.setAttribute('aria-label', t('Hide {app}', { app: app.title }));
  b.addEventListener('click', async (e) => {
    e.preventDefault(); e.stopPropagation();
    b.disabled = true;
    try {
      await api(`/api/admin/apps/${encodeURIComponent(app.id)}`, { method: 'PUT', body: { hidden: true } });
      const t = b.closest('.tile');
      const grid = t.parentElement;
      t.remove();
      const g = grid.dataset.group;
      const grids = st.editState.grids;
      // Not a layout change: keep the group counted as untouched unless something else in it moved.
      if (g in grids) grids[g] = grids[g].split('\n').filter((id) => id !== app.id).join('\n');
      showPage();
      toast(t('{app} hidden. Show it again under Admin → Apps → Hidden.', { app: app.title }));
    } catch (err) { b.disabled = false; toast(err.message, true); }
  });
  return b;
}

// The parts of a tile that change with every status check. Updated in place, so polling never rebuilds the page.
function updateTile(a, app) {
  const down = app.status && !app.status.up;
  // A failed status check shows in the dot and tooltip only; the subtitle stays. A stopped or unhealthy container says so.
  const text = app.state === 'stopped' ? t('Stopped') : app.state === 'error' && !down ? t('Needs attention') : a.dataset.host;
  const sub = a.querySelector('.sub');
  if (sub.textContent !== text) sub.textContent = text;
  a.title = [app.description || app.title, statusText(app)].filter(Boolean).join(' — ');
  a.querySelector('.dot').title = statusText(app) || stateText(app.state);
  a.classList.toggle('is-down', !!down);
}

export function updateLive() {
  renderSystem(st.data.system);
  const byId = new Map(st.data.apps.map((app) => [app.id || '', app]));
  for (const a of document.querySelectorAll('#groups .tile')) {
    const app = byId.get(a.dataset.appid);
    if (app) updateTile(a, app);
  }
  for (const f of document.querySelectorAll('.folder-tile')) updateFolder(f);
}

// Everything that decides what is on the page, without the values that change on every poll.
export function shapeOf(d) {
  return JSON.stringify({ ...d, system: d.system && { hostname: d.system.hostname }, apps: d.apps.map(({ status, ...app }) => app) });
}

export function tile(app, i, settings) {
  const a = el('a', `tile glass${app.state === 'stopped' || app.state === 'error' ? ' is-stopped' : ''}`);
  const url = resolveUrl(app.url, settings.publicHost);
  if (url) a.href = url;
  if (settings.openInNewTab) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  a.style.setProperty('--i', i);
  a.dataset.search = `${app.title} ${app.group} ${app.description || ''}`.toLowerCase();
  a.dataset.appid = app.id || '';

  const iconWrap = el('div', 'tile-icon');
  iconWrap.append(iconEl(app));
  a.append(iconWrap);
  const meta = el('div', 'meta');
  const name = el('div', 'name', app.title);
  if (app.upgrade) name.append(el('span', 'badge', t('Update')));
  let sub = app.description;
  if (!sub && url) { try { sub = new URL(url).host; } catch { sub = ''; } }
  a.dataset.host = sub || '';
  meta.append(name, el('div', 'sub'));
  a.append(meta);
  a.append(el('span', `dot ${app.state}`));
  if (st.data.admin && app.id) a.append(hideButton(app));
  updateTile(a, app);

  a.addEventListener('pointermove', (e) => {
    const r = a.getBoundingClientRect();
    a.style.setProperty('--mx', `${e.clientX - r.left}px`);
    a.style.setProperty('--my', `${e.clientY - r.top}px`);
  });
  return a;
}

export function bookmarkCard(g, settings) {
  const card = el('article', 'bm-group glass');
  card.dataset.bmid = g.id;
  card.dataset.page = pageOf(g.page);
  card.append(el('h3', 'bm-title', g.name));
  const ul = el('ul', 'bm-links');
  for (const l of g.links) {
    const li = el('li');
    const a = el('a', 'bm-link');
    a.href = resolveUrl(l.url, settings.publicHost);
    if (settings.openInNewTab) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    a.dataset.search = `${l.title} ${g.name} ${l.url}`.toLowerCase();
    if (l.icon) a.append(iconEl({ title: l.title, icon: l.icon }, true));
    else a.append(el('span', 'bm-dot'));
    a.append(el('span', 'bm-name', l.title));
    li.append(a);
    ul.append(li);
  }
  card.append(ul);
  return card;
}

export const byOrder = (a, b) => (a.order ?? 100) - (b.order ?? 100) || a.title.localeCompare(b.title);
export const groupApps = (name) => (st.data?.apps || []).filter((a) => (a.group || 'Apps') === name).sort(byOrder);
// Down the way the tile's dot shows it: a stopped or unhealthy container, or a link whose check failed (its
// state is 'error' then). A running container whose check can't reach it keeps its green dot, and isn't counted.
export const isDown = (app) => app.state === 'stopped' || app.state === 'error';
