import { initWidgets, refreshWidgets } from './admin-widgets.js';
import { initMore, fillMore } from './admin-more.js';
import { initTheme, fillTheme } from './admin-theme.js';
import { api, resolveUrl, iconEl, el, applyWallpaper, toast } from './common.js';
import { LANGUAGES } from './languages.js';
import { initForms, fillable, savedForms, saveFailed, updateFolds } from './admin-forms.js';

const $ = (id) => document.getElementById(id);
const nextParam = new URLSearchParams(location.search).get('next');
// Where to go after signing in: the dashboard or the wall display; anything else stays here.
const next = nextParam === '/' || nextParam === '/wall' ? nextParam : null;
let st = null; // { settings, apps, status }

const ICONS = {
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
};
const svgButton = (svg, label) => {
  const b = el('button');
  b.type = 'button';
  b.title = label;
  b.setAttribute('aria-label', label);
  // static, trusted SVG markup only
  b.innerHTML = svg;
  return b;
};

// ---------------- auth ----------------
async function boot() {
  const s = await api('/api/session');
  if (s.oidc) {
    $('sso-btn').classList.remove('hidden');
    $('sso-btn').textContent = `Sign in with ${s.oidc.label}`;
    $('sso-btn').href = `/api/auth/oidc/start?next=${next || '/admin'}`;
  }
  const ssoError = new URLSearchParams(location.search).get('sso_error');
  if (ssoError) {
    $('auth-error').textContent = ssoError;
    $('auth-error').classList.remove('hidden');
    history.replaceState(null, '', location.pathname);
  }
  if (s.authenticated) {
    if (next) { location.href = next; return; }
    return openPanel();
  }
  showAuth(s.needsSetup);
}

function showAuth(setup) {
  $('panel').classList.add('hidden');
  $('auth').classList.remove('hidden');
  $('auth-title').textContent = setup ? 'Welcome to HomeFrost' : 'Sign in';
  $('auth-sub').textContent = setup ? 'Create the admin password. You\'ll only do this once.' : 'Enter your admin password.';
  $('code-field').classList.toggle('hidden', !setup);
  $('confirm-field').classList.toggle('hidden', !setup);
  $('pw-label').textContent = setup ? 'New password' : 'Password';
  $('password').autocomplete = setup ? 'new-password' : 'current-password';
  $('auth-submit').textContent = setup ? 'Create password' : 'Sign in';
  if (setup) $('sso-btn').classList.add('hidden');
  $('auth-form').dataset.mode = setup ? 'setup' : 'login';
  (setup ? $('code') : $('password')).focus();
}

$('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('auth-error');
  err.classList.add('hidden');
  const setup = e.target.dataset.mode === 'setup';
  const password = $('password').value;
  try {
    if (setup) {
      if (password.length < 10) throw new Error('Use at least 10 characters.');
      if (password !== $('confirm').value) throw new Error('The passwords don\'t match.');
      await api('/api/setup', { method: 'POST', body: { code: $('code').value.trim(), password } });
    } else {
      await api('/api/login', { method: 'POST', body: { password } });
    }
    $('password').value = ''; $('confirm').value = '';
    if (next) { location.href = next; return; }
    openPanel();
  } catch (ex) {
    err.textContent = ex.message;
    err.classList.remove('hidden');
  }
});

$('logout').addEventListener('click', async () => {
  await api('/api/logout', { method: 'POST' });
  const s = await api('/api/session');
  if (s.authenticated) { toast(`Signed in by your proxy as ${s.proxyUser}: sign out there`); return; }
  showAuth(false);
});

// ---------------- panel ----------------
async function refresh() {
  try {
    st = await api('/api/admin/state');
  } catch (e) {
    if (e.status === 401) { showAuth(false); return; }
    throw e;
  }
  applyWallpaper(st.settings);
  renderApps();
  renderGroups();
  fillForms();
  if (!$('panel').classList.contains('hidden')) refreshWidgets();
  loadRules();
}

// ---- rules: listed here, set up through the assistant ----
async function loadRules() {
  try { drawRules((await api('/api/admin/rules')).rules); } catch { /* the list just stays as it was */ }
}
function drawRules(rules) {
  const box = $('rules-list');
  if (!rules.length) { box.replaceChildren(el('p', 'muted', 'No rules yet.')); return; }
  box.replaceChildren(...rules.map((r) => {
    const row = el('div', 'list-row rule-row');
    const main = el('div', 'rule-main');
    const name = el('strong', null, r.name);
    if (r.firing) name.append(el('span', 'badge-firing', 'Firing'));
    const now = r.value == null ? 'no value yet' : `now ${typeof r.value === 'string' ? `“${r.value}”` : r.value}`;
    main.append(name, el('div', 'muted small', `${r.rule} · ${now}`));
    const on = el('input', 'switch');
    on.type = 'checkbox';
    on.checked = r.enabled;
    on.setAttribute('aria-label', `Rule “${r.name}” on`);
    on.addEventListener('change', async () => {
      try { drawRules((await api(`/api/admin/rules/${encodeURIComponent(r.id)}`, { method: 'PATCH', body: { enabled: on.checked } })).rules); }
      catch (e) { on.checked = !on.checked; toast(e.message, true); }
    });
    const rm = el('button', 'btn ghost small', 'Remove');
    rm.type = 'button';
    rm.setAttribute('aria-label', `Remove the rule “${r.name}”`);
    rm.addEventListener('click', async () => {
      if (!confirm(`Remove the rule “${r.name}”?`)) return;
      try { drawRules((await api(`/api/admin/rules/${encodeURIComponent(r.id)}`, { method: 'DELETE' })).rules); toast('Rule removed'); }
      catch (e) { toast(e.message, true); }
    });
    row.append(main, on, rm);
    return row;
  }));
}

async function openPanel() {
  $('auth').classList.add('hidden');
  $('panel').classList.remove('hidden');
  await refresh();
  const want = location.hash.slice(1);
  if (want) showTab(OLD_TABS[want] || want);
}

// tabs: the open one is in the address (#look, #connections…), so a reload or a link lands there
const OLD_TABS = { discovery: 'connections', appearance: 'look' }; // links from before the tabs were regrouped
function showTab(name) {
  const b = document.querySelector(`[role=tab][data-tab="${CSS.escape(name)}"]`);
  if (b) b.click();
}
window.addEventListener('hashchange', () => { const want = location.hash.slice(1); showTab(OLD_TABS[want] || want); });
for (const b of document.querySelectorAll('[role=tab]')) {
  b.addEventListener('click', () => {
    if (location.hash.slice(1) !== b.dataset.tab) history.replaceState(null, '', `#${b.dataset.tab}`);
    for (const t of document.querySelectorAll('[role=tab]')) t.setAttribute('aria-selected', String(t === b));
    for (const s of document.querySelectorAll('section.tab')) s.classList.toggle('hidden', s.dataset.tab !== b.dataset.tab);
  });
}

// ---------------- apps tab ----------------
const SOURCE = { docker: 'Docker', truenas: 'TrueNAS', manual: 'Manual', traefik: 'Traefik', npm: 'Nginx Proxy Manager', k8s: 'Kubernetes' };

// The last 24 hours of status checks: one segment per hour, coloured by how many checks were answered.
function uptimeBar(status) {
  const wrap = el('div', 'uptime');
  const bar = el('div', 'uptime-bar');
  const hourNow = new Date().getHours();
  status.history.forEach((h, i) => {
    const seg = el('span', h.up == null ? 'none' : h.up === 100 ? 'ok' : h.up >= 95 ? 'warn' : 'bad');
    const hour = (hourNow - status.history.length + 1 + i + 24) % 24;
    seg.title = `${String(hour).padStart(2, '0')}:00 · ${h.up == null ? 'not checked' : `${h.up}% up${h.ms != null ? ` · ${h.ms} ms` : ''}`}`;
    bar.append(seg);
  });
  wrap.append(bar, el('span', 'uptime-text', status.uptime != null ? `${status.uptime}% · 24 h` : ''));
  wrap.setAttribute('aria-label', `Up ${status.uptime ?? '?'}% of checks in the last 24 hours`);
  return wrap;
}

function renderApps() {
  const list = $('app-list');
  list.replaceChildren();
  const term = $('app-filter').value.trim().toLowerCase();
  const show = $('app-show').value;
  const isDown = (a) => !a.hidden && ((a.status && !a.status.up) || a.state === 'stopped' || a.state === 'error');
  const counts = { all: st.apps.length, down: st.apps.filter(isDown).length, hidden: st.apps.filter((a) => a.hidden).length };
  for (const o of $('app-show').options) o.textContent = `${{ all: 'All apps', down: 'Not responding', hidden: 'Hidden' }[o.value]} (${counts[o.value]})`;
  const apps = [...st.apps]
    .filter((a) => show === 'all' || (show === 'down' ? isDown(a) : a.hidden))
    .filter((a) => !term || `${a.title} ${a.group} ${a.url}`.toLowerCase().includes(term))
    .sort((a, b) => (a.group || '').localeCompare(b.group || '') || a.title.localeCompare(b.title));

  if (!apps.length) {
    const none = { down: 'Every visible app is responding.', hidden: 'No hidden apps.' }[show];
    list.append(el('div', 'empty-row', !st.apps.length ? 'No apps yet. Turn on discovery or add one.' : !term && none ? none : 'No apps match.'));
  }
  const downShown = show === 'down' ? apps : [];
  $('app-bulk').classList.toggle('hidden', !downShown.length);
  $('app-bulk-text').textContent = `${downShown.length} app${downShown.length === 1 ? '' : 's'} not responding.`;
  $('app-hide-down').onclick = () => hideApps(downShown);
  for (const app of apps) {
    const row = el('div', `row${app.hidden ? ' is-hidden' : ''}`);
    row.append(iconEl(app, true));
    const info = el('div', 'info');
    const title = el('div', 'title', app.title);
    title.append(el('span', `chip ${app.source}`, SOURCE[app.source] || app.source));
    if (app.overridden) title.append(el('span', 'chip edited', 'Edited'));
    if (app.state && app.state !== 'link') { const d = el('span', `dot ${app.state}`); d.title = app.state; title.append(d); }
    if (app.hidden) title.append(el('span', 'chip', 'Hidden'));
    else if (isDown(app)) {
      const why = app.status && !app.status.up && app.status.error ? app.status.error : '';
      const chip = el('span', 'chip down', app.state === 'stopped' ? 'Stopped' : why ? `Not responding: ${why}` : 'Not responding');
      if (app.status) chip.title = `HomeFrost checks ${app.checkUrl || app.url} from its own container. Set a Check URL in the app's settings if that address only works from your browser.`;
      title.append(chip);
    }
    info.append(title, el('div', 'url', resolveUrl(app.url, st.settings.publicHost) || 'No link'));
    if (app.status?.history?.some((h) => h.up != null)) info.append(uptimeBar(app.status));
    row.append(info, el('span', 'group-name', app.group || ''));

    const actions = el('div', 'row-actions');
    const vis = el('button', 'btn ghost small', app.hidden ? 'Show' : 'Hide');
    vis.type = 'button';
    vis.title = app.hidden ? 'Show on the dashboard again' : 'Hide from the dashboard';
    vis.addEventListener('click', () => saveApp(app, { hidden: !app.hidden }, app.hidden ? `${app.title} is shown again` : `${app.title} hidden`));
    const edit = svgButton(ICONS.edit, 'Edit');
    edit.addEventListener('click', () => openEditor(app));
    actions.append(vis, edit);
    row.append(actions);
    list.append(row);
  }

  const groups = [...new Set([...st.apps.map((a) => a.group), ...(st.settings.customGroups || [])].filter(Boolean))].sort();
  $('group-list').replaceChildren(...groups.map((g) => { const o = el('option'); o.value = g; return o; }));
}
$('app-filter').addEventListener('input', renderApps);
$('app-show').addEventListener('change', renderApps);

function renderGroups() {
  const counts = new Map();
  for (const a of st.apps) if (!a.hidden) counts.set(a.group || 'Apps', (counts.get(a.group || 'Apps') || 0) + 1);
  for (const g of st.settings.customGroups || []) if (![...counts.keys()].some((k) => k.toLowerCase() === g.toLowerCase())) counts.set(g, 0);
  const folders = new Set((st.settings.groupFolders || []).map((g) => g.toLowerCase()));
  const rows = [...counts.keys()].sort((a, b) => a.localeCompare(b)).map((g) => {
    const row = el('div', 'row group-row');
    const name = el('input', 'input');
    name.value = g;
    name.maxLength = 40;
    name.setAttribute('aria-label', `Name of the ${g} group`);
    name.addEventListener('change', async () => {
      const to = name.value.trim();
      if (!to || to === g) { name.value = g; return; }
      try {
        const r = await api('/api/admin/groups/rename', { method: 'POST', body: { from: g, to } });
        await refresh();
        toast(counts.has(r.name) && r.name.toLowerCase() !== g.toLowerCase() ? `Merged ${g} into ${r.name}` : `Renamed to ${r.name}`);
      } catch (e) { name.value = g; toast(e.message, true); }
    });
    const n = counts.get(g);
    const fold = el('label', 'fold');
    const box = el('input', 'switch');
    box.type = 'checkbox';
    box.checked = folders.has(g.toLowerCase());
    box.addEventListener('change', async () => {
      const list = (st.settings.groupFolders || []).filter((x) => x.toLowerCase() !== g.toLowerCase());
      if (box.checked) list.push(g);
      if (!(await saveSettings({ groupFolders: list }, box.checked ? `${g} is now a folder` : `${g} shows its apps again`))) box.checked = !box.checked;
    });
    fold.append(el('span', null, 'Folder'), box);
    const remove = el('button', 'btn ghost small', 'Remove');
    remove.type = 'button';
    remove.addEventListener('click', async () => {
      const into = g.toLowerCase() === 'apps' ? 'Other' : 'Apps';
      if (n && !confirm(`Remove ${g}? Its ${n} app${n === 1 ? '' : 's'} move to ${into}, and so do apps found for it later.`)) return;
      try {
        await api('/api/admin/groups/remove', { method: 'POST', body: { name: g, into } });
        await refresh();
        toast(`Removed ${g}`);
      } catch (e) { toast(e.message, true); }
    });
    row.append(name, el('span', 'group-name', `${n} app${n === 1 ? '' : 's'}`), fold, remove);
    return row;
  });
  const add = el('form', 'row group-row group-add-row');
  const input = el('input', 'input');
  input.placeholder = 'New group';
  input.maxLength = 40;
  input.setAttribute('aria-label', 'Name of a new group');
  const btn = el('button', 'btn small', 'Add group');
  btn.type = 'submit';
  add.append(input, btn);
  add.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!input.value.trim()) return;
    try {
      const r = await api('/api/admin/groups', { method: 'POST', body: { name: input.value } });
      await refresh();
      toast(`Added ${r.name}. Move apps into it by editing them, or drag them there on the dashboard.`);
    } catch (err) { toast(err.message, true); }
  });
  $('group-rows').replaceChildren(...rows, add);
}

async function hideApps(apps) {
  if (!apps.length) return;
  try {
    for (const app of apps) await api(`/api/admin/apps/${encodeURIComponent(app.id)}`, { method: 'PUT', body: { hidden: true } });
    await refresh();
    toast(`Hid ${apps.length} app${apps.length === 1 ? '' : 's'}. Find them under Hidden.`);
  } catch (e) { toast(e.message, true); await refresh(); }
}

async function saveApp(app, fields, message) {
  try {
    await api(`/api/admin/apps/${encodeURIComponent(app.id)}`, { method: 'PUT', body: fields });
    await refresh();
    toast(message || 'Saved');
  } catch (e) { toast(e.message, true); }
}

$('scan').addEventListener('click', async () => {
  $('scan').disabled = true;
  try {
    await api('/api/admin/discover', { method: 'POST' });
    await refresh();
    const n = st.apps.filter((a) => a.source !== 'manual').length;
    toast(`Found ${n} app${n === 1 ? '' : 's'}`);
  } catch (e) { toast(e.message, true); }
  $('scan').disabled = false;
});

// ---------------- editor ----------------
const dlg = $('editor');
const form = $('editor-form');
let editing = null;

function editorIcon() {
  const f = form.elements;
  const d = editing?.detected || {};
  const preview = {
    title: f.title.value || d.title || 'App',
    icon: f.icon.value || d.icon || '',
    iconCandidates: f.icon.value ? [] : (d.iconCandidates || []),
  };
  $('editor-icon').replaceChildren(iconEl(preview));
}

function openEditor(app) {
  editing = app || null;
  const discovered = app && app.source !== 'manual';
  const d = discovered ? app.detected : {};
  const f = form.elements;
  form.reset();
  $('editor-error').classList.add('hidden');
  $('editor-title').textContent = app ? `Edit ${app.title}` : 'Add app';
  $('editor-sub').textContent = discovered ? `Found by ${SOURCE[app.source]}` : app ? 'Added manually' : 'Add any link: a service, a router, a website.';
  $('editor-hint').classList.toggle('hidden', !discovered);
  $('editor-delete').classList.toggle('hidden', !(app && !discovered));
  $('editor-reset').classList.toggle('hidden', !(discovered && app.overridden));

  f.check.checked = !app || app.check !== false;
  f.checkUrl.value = app?.checkUrl || '';
  for (const k of ['title', 'url', 'icon', 'group', 'description']) {
    if (discovered) {
      // show only what the user changed; detected values appear as placeholders
      f[k].value = app[k] !== d[k] ? (app[k] || '') : '';
      f[k].placeholder = d[k] || '';
    } else {
      f[k].value = app ? (app[k] || '') : '';
      f[k].placeholder = k === 'url' ? 'http://192.168.1.10:8096' : k === 'icon' ? 'jellyfin' : '';
    }
  }
  f.order.value = app && app.order !== 100 ? app.order : '';
  editorIcon();
  dlg.showModal();
  setTimeout(() => f.title.focus(), 50);
}

form.elements.icon.addEventListener('input', editorIcon);
form.elements.title.addEventListener('input', editorIcon);
$('add-app').addEventListener('click', () => openEditor(null));
$('editor-cancel').addEventListener('click', () => dlg.close());

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = form.elements;
  const body = {};
  for (const k of ['title', 'url', 'icon', 'group', 'description']) body[k] = f[k].value.trim();
  body.order = f.order.value === '' ? 100 : Number(f.order.value);
  body.check = f.check.checked;
  body.checkUrl = f.checkUrl.value.trim();
  try {
    if (editing) await api(`/api/admin/apps/${encodeURIComponent(editing.id)}`, { method: 'PUT', body });
    else await api('/api/admin/apps', { method: 'POST', body });
    dlg.close();
    await refresh();
    toast(editing ? 'Saved' : 'App added');
  } catch (ex) {
    $('editor-error').textContent = ex.message;
    $('editor-error').classList.remove('hidden');
  }
});

$('editor-delete').addEventListener('click', async () => {
  if (!editing || !confirm(`Delete ${editing.title}?`)) return;
  try {
    await api(`/api/admin/apps/${encodeURIComponent(editing.id)}`, { method: 'DELETE' });
    dlg.close(); await refresh(); toast('Deleted');
  } catch (e) { toast(e.message, true); }
});

$('editor-reset').addEventListener('click', async () => {
  try {
    await api(`/api/admin/apps/${encodeURIComponent(editing.id)}`, { method: 'DELETE' });
    dlg.close(); await refresh(); toast('Reset to detected values');
  } catch (e) { toast(e.message, true); }
});

// ---------------- settings forms ----------------
function statusLine(box, s) {
  box.replaceChildren();
  if (!s) return;
  const cls = s.state === 'ok' ? 'ok' : s.state === 'error' ? 'error' : '';
  box.append(el('span', `dot ${cls}`));
  const text = s.state === 'ok' ? `${s.message} · ${s.count} app${s.count === 1 ? '' : 's'}` : s.message || 'Off';
  box.append(el('span', null, text));
}

function fillForms() {
  const s = st.settings;
  const secretInput = (input, isSet, label) => { input.value = ''; input.placeholder = isSet ? 'Saved. Leave empty to keep it.' : label; };
  // A form with changes you haven't saved keeps them: saving another form must not wipe them.
  if (fillable('docker-form')) {
    const dk = $('docker-form').elements;
    dk.enabled.checked = s.docker.enabled;
    dk.endpoint.value = s.docker.endpoint || '';
  }
  statusLine($('docker-status'), st.status.docker);

  if (fillable('truenas-form')) {
    const tn = $('truenas-form').elements;
    tn.enabled.checked = s.truenas.enabled;
    tn.host.value = s.truenas.host || '';
    tn.apiKey.value = '';
    tn.apiKey.placeholder = s.truenas.apiKeySet ? 'Saved. Leave empty to keep it.' : 'Paste your API key';
    tn.verifyTls.checked = s.truenas.verifyTls;
  }
  $('clear-key').classList.toggle('hidden', !s.truenas.apiKeySet);
  statusLine($('truenas-status'), st.status.truenas);

  if (fillable('host-form')) $('host-form').elements.publicHost.value = s.publicHost || '';
  if (fillable('status-form')) $('status-form').elements.statusChecks.checked = !!s.statusChecks;
  if (fillable('alerts-form')) fillAlerts(s.alerts);
  if (fillable('assistant-form')) {
    const af = $('assistant-form').elements;
    const a = s.assistant;
    af.enabled.checked = a.enabled; af.provider.value = a.provider; af.model.value = a.model; af.models.value = (a.models || []).join(', '); af.baseUrl.value = a.baseUrl;
    af.access.value = a.access; af.notes.value = a.notes;
    secretInput(af.apiKey, a.apiKeySet, '');
    assistantHelp();
  }
  $('assistant-form').querySelector('[data-clear]').classList.toggle('hidden', !s.assistant.apiKeySet);

  if (fillable('traefik-form')) {
    const tf = $('traefik-form').elements;
    tf.enabled.checked = s.traefik.enabled; tf.url.value = s.traefik.url; tf.username.value = s.traefik.username;
    tf.entrypoints.value = s.traefik.entrypoints; tf.verifyTls.checked = s.traefik.verifyTls;
    secretInput(tf.password, s.traefik.passwordSet, '');
  }
  $('traefik-form').querySelector('[data-clear]').classList.toggle('hidden', !s.traefik.passwordSet);
  statusLine($('traefik-status'), st.status.traefik);
  if (fillable('npm-form')) {
    const nf = $('npm-form').elements;
    nf.enabled.checked = s.npm.enabled; nf.url.value = s.npm.url; nf.email.value = s.npm.email; nf.verifyTls.checked = s.npm.verifyTls;
    secretInput(nf.password, s.npm.passwordSet, '');
  }
  $('npm-form').querySelector('[data-clear]').classList.toggle('hidden', !s.npm.passwordSet);
  statusLine($('npm-status'), st.status.npm);
  if (fillable('kubernetes-form')) {
    const kf = $('kubernetes-form').elements;
    kf.enabled.checked = s.kubernetes.enabled; kf.apiUrl.value = s.kubernetes.apiUrl; kf.verifyTls.checked = s.kubernetes.verifyTls;
    secretInput(kf.token, s.kubernetes.tokenSet, '');
  }
  $('kubernetes-form').querySelector('[data-clear]').classList.toggle('hidden', !s.kubernetes.tokenSet);
  statusLine($('kubernetes-status'), st.status.kubernetes);

  if (fillable('oidc-form')) {
    const of = $('oidc-form').elements;
    of.enabled.checked = s.oidc.enabled; of.issuer.value = s.oidc.issuer; of.clientId.value = s.oidc.clientId; of.label.value = s.oidc.label;
    of.allowedUsers.value = s.oidc.allowedUsers.join('\n'); of.allowedGroups.value = s.oidc.allowedGroups.join('\n');
    secretInput(of.clientSecret, s.oidc.clientSecretSet, '');
  }
  $('oidc-form').querySelector('[data-clear]').classList.toggle('hidden', !s.oidc.clientSecretSet);
  $('oidc-redirect').value = st.redirectUri || '';
  if (fillable('header-form')) {
    const xf = $('header-form').elements;
    xf.enabled.checked = s.headerAuth.enabled; xf.header.value = s.headerAuth.header; xf.allowedUsers.value = s.headerAuth.allowedUsers.join('\n');
  }
  $('header-warning').textContent = st.trustProxy ? '' : 'HomeFrost must run with TRUST_PROXY=1 for this to work, and must only be reachable through the proxy.';
  $('header-warning').classList.toggle('hidden', !!st.trustProxy);

  if (fillable('search-form')) {
    const sf = $('search-form').elements;
    sf.engine.value = s.search.engine; sf.customUrl.value = s.search.customUrl; sf.suggestions.checked = s.search.suggestions;
    $('search-custom').classList.toggle('hidden', s.search.engine !== 'custom');
  }
  if (fillable('wall-form')) {
    const wf = $('wall-form').elements;
    const w = s.wall;
    wf.every.value = w.every; wf.status.checked = w.status; wf.nightFrom.value = w.nightFrom; wf.nightTo.value = w.nightTo; wf.dim.value = w.dim;
    const box = $('wall-pages');
    const pages = s.pages.length ? s.pages : [{ id: '', name: 'Home' }];
    box.replaceChildren(...pages.map((p) => {
      const label = document.createElement('label');
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.value = p.id; cb.checked = w.pages.includes(p.id) || (!p.id && !w.pages.length);
      cb.disabled = !p.id;
      const name = document.createElement('span');
      name.textContent = p.name;
      label.append(cb, name);
      return label;
    }));
  }
  if (fillable('css-form')) $('css-form').elements.customCss.value = s.customCss || '';

  if (fillable('look-form')) {
    const lk = $('look-form').elements;
    lk.title.value = s.title;
    lk.openInNewTab.checked = s.openInNewTab;
    lk.showSystem.checked = s.showSystem;
    lk.showWidgets.checked = s.showWidgets !== false;
    lk.units.value = s.units || 'metric';
    lk.language.value = s.language || 'auto';
    lk.pageWidth.value = s.pageWidth || 'standard';
    lk.widgetsPosition.value = s.widgetsPosition || 'top';
    lk.groupsSideBySide.checked = s.groupsSideBySide !== false;
    lk.groupOrder.value = (s.groupOrder || []).join('\n');
  }

  if (fillable('privacy-form')) $('privacy-form').elements.requireLogin.checked = s.requireLogin;
  fillMore(st);
  fillTheme(st);
  updateFolds();
}

async function saveSettings(body, message = 'Saved') {
  try {
    const r = await api('/api/admin/settings', { method: 'PUT', body });
    st.settings = r.settings; st.status = r.status;
    savedForms();
    await refresh();
    toast(message);
    return true;
  } catch (e) { saveFailed(); toast(e.message, true); return false; }
}

$('docker-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.elements;
  saveSettings({ docker: { enabled: f.enabled.checked, endpoint: f.endpoint.value.trim() } });
});

$('truenas-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const btn = e.submitter; if (btn) btn.disabled = true;
  saveSettings({
    truenas: { enabled: f.enabled.checked, host: f.host.value.trim(), apiKey: f.apiKey.value.trim(), verifyTls: f.verifyTls.checked },
  }).finally(() => { if (btn) btn.disabled = false; });
});
$('clear-key').addEventListener('click', () => {
  if (confirm('Remove the saved TrueNAS API key?')) saveSettings({ truenas: { clearApiKey: true, enabled: false } }, 'Key removed');
});

$('host-form').addEventListener('submit', (e) => {
  e.preventDefault();
  saveSettings({ publicHost: e.target.elements.publicHost.value.trim() });
});
$('status-form').addEventListener('submit', (e) => {
  e.preventDefault();
  saveSettings({ statusChecks: e.target.elements.statusChecks.checked });
});

// ---------- alerts ----------
const ALERT_HELP = {
  ntfy: { placeholder: 'https://ntfy.sh/my-homelab', url: 'Your ntfy server and topic. Pick a topic name nobody can guess on the public ntfy.sh.', token: 'Only for a protected topic: an access token (tk_…).', label: 'Access token' },
  gotify: { placeholder: 'http://192.168.1.2:8070', url: 'Your Gotify server.', token: 'Gotify → Apps → create an application and copy its token.', label: 'App token' },
  discord: { placeholder: 'https://discord.com/api/webhooks/…', url: 'Channel settings → Integrations → Webhooks → New webhook → Copy webhook URL.', token: '', label: '' },
  telegram: { placeholder: 'https://api.telegram.org', url: 'The Bot API address. Keep it as it is unless you run your own Bot API server.', token: 'Message @BotFather, send /newbot and paste the token it gives you.', label: 'Bot token' },
  webhook: { placeholder: 'https://example.com/hooks/homefrost', url: 'HomeFrost POSTs JSON: { event, title, text, apps, at }. Works with Home Assistant webhooks, n8n, Node-RED and others.', token: 'Optional: sent as "Authorization: Bearer …".', label: 'Bearer token' },
};
function alertHelp(kind) {
  const h = ALERT_HELP[kind] || ALERT_HELP.webhook;
  const f = $('alerts-form').elements;
  f.url.placeholder = h.placeholder;
  $('alerts-url-help').textContent = h.url;
  $('alerts-token-field').classList.toggle('hidden', !h.token);
  $('alerts-token-label').textContent = h.label;
  $('alerts-token-help').textContent = h.token;
  $('alerts-telegram').classList.toggle('hidden', kind !== 'telegram');
  f.kind.dataset.was = kind;
  if (kind === 'telegram' && !f.url.value.trim()) f.url.value = h.placeholder;
}
function fillAlerts(a) {
  const f = $('alerts-form').elements;
  f.enabled.checked = a.enabled; f.kind.value = a.kind; f.url.value = a.url; f.recovery.checked = a.recovery; f.chatId.value = a.chatId || ''; f.chat.checked = !!a.chat;
  f.graceMinutes.value = [...f.graceMinutes.options].some((o) => Number(o.value) === a.graceMinutes) ? String(a.graceMinutes) : '3';
  f.token.value = '';
  f.token.placeholder = a.tokenSet ? 'Saved. Leave empty to keep it.' : '';
  $('alerts-form').querySelector('[data-clear]').classList.toggle('hidden', !a.tokenSet);
  alertHelp(a.kind);
  const box = $('alerts-status');
  const err = st.alertError;
  box.classList.toggle('hidden', !err);
  if (err) box.replaceChildren(el('span', 'dot error'), el('span', null, `Last alert not sent: ${err.message}`));
}
const readAlerts = (f) => ({ enabled: f.enabled.checked, kind: f.kind.value, url: f.url.value.trim(), token: f.token.value.trim(), chatId: f.chatId.value.trim(), chat: f.chat.checked, graceMinutes: Number(f.graceMinutes.value), recovery: f.recovery.checked });
$('alerts-form').addEventListener('change', (e) => {
  if (e.target.name !== 'kind') return;
  // the Bot API address is for Telegram only: switching to or from it starts the URL afresh
  const was = e.target.dataset.was;
  if ((e.target.value === 'telegram') !== (was === 'telegram')) e.target.form.elements.url.value = '';
  alertHelp(e.target.value);
});
$('alerts-test').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    await api('/api/admin/alerts/test', { method: 'POST', body: readAlerts($('alerts-form').elements) });
    toast('Test alert sent. Check that it arrived.');
  } catch (ex) { toast(ex.message, true); }
  finally { btn.disabled = false; }
});

// The assistant: placeholders and help follow the model server picked.
const ASSISTANT_HELP = {
  openai: {
    model: 'The model to use, as the server names it: for Ollama, for example qwen3:8b or llama3.1:8b (pick one that supports tools).',
    url: 'Where its OpenAI-compatible API is, ending in /v1: Ollama http://ollama:11434/v1, LM Studio http://host:1234/v1, OpenRouter https://openrouter.ai/api/v1, OpenAI https://api.openai.com/v1.',
    key: 'Only if the server asks for one (OpenRouter and OpenAI do; Ollama does not).',
  },
  anthropic: {
    model: 'Leave empty for Claude Opus 5.5 (claude-opus-5-5), or name another, such as claude-sonnet-5-5 or claude-haiku-5-5.',
    url: 'Leave empty for https://api.anthropic.com.',
    key: 'From the Claude Console: Settings → API keys.',
  },
};
function assistantHelp() {
  const f = $('assistant-form').elements;
  const kind = f.provider.value;
  const d = st.settings?.assistant?.defaults?.[kind] || {};
  const h = ASSISTANT_HELP[kind] || ASSISTANT_HELP.openai;
  f.baseUrl.placeholder = d.baseUrl || '';
  f.model.placeholder = d.model || (kind === 'openai' ? 'qwen3:8b' : '');
  $('assistant-model-help').textContent = h.model;
  $('assistant-url-help').textContent = h.url;
  $('assistant-key-help').textContent = `${h.key} A saved key is only sent to the server it was entered for: changing the model server or address removes it.`;
}
const readAssistant = (f) => ({ enabled: f.enabled.checked, provider: f.provider.value, model: f.model.value.trim(), models: f.models.value, baseUrl: f.baseUrl.value.trim(), apiKey: f.apiKey.value.trim(), access: f.access.value, notes: f.notes.value });
$('assistant-form').addEventListener('change', (e) => {
  if (e.target.name !== 'provider') return;
  // another kind of server: its own address and model, and the key field starts empty
  const f = e.target.form.elements;
  f.baseUrl.value = ''; f.model.value = ''; f.apiKey.value = '';
  assistantHelp();
});
$('assistant-test').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = 'Testing…';
  try {
    const r = await api('/api/admin/assistant/test', { method: 'POST', body: readAssistant($('assistant-form').elements) });
    toast(r.reply ? `It answered: “${r.reply.slice(0, 80)}”` : 'It answered (with nothing to say).');
  } catch (ex) { toast(ex.message, true); }
  finally { btn.disabled = false; btn.textContent = 'Test'; }
});

// Traefik, Nginx Proxy Manager, Kubernetes, single sign-on: same pattern, secrets are write-only.
const lines = (v) => v.split('\n').map((x) => x.trim()).filter(Boolean);
const forms = {
  traefik: (f) => ({ enabled: f.enabled.checked, url: f.url.value.trim(), username: f.username.value.trim(), password: f.password.value, entrypoints: f.entrypoints.value, verifyTls: f.verifyTls.checked }),
  npm: (f) => ({ enabled: f.enabled.checked, url: f.url.value.trim(), email: f.email.value.trim(), password: f.password.value, verifyTls: f.verifyTls.checked }),
  kubernetes: (f) => ({ enabled: f.enabled.checked, apiUrl: f.apiUrl.value.trim(), token: f.token.value.trim(), verifyTls: f.verifyTls.checked }),
  alerts: (f) => readAlerts(f),
  assistant: (f) => readAssistant(f),
  oidc: (f) => ({ enabled: f.enabled.checked, issuer: f.issuer.value.trim(), clientId: f.clientId.value.trim(), clientSecret: f.clientSecret.value.trim(), label: f.label.value.trim(), allowedUsers: lines(f.allowedUsers.value), allowedGroups: lines(f.allowedGroups.value) }),
};
for (const [key, read] of Object.entries(forms)) {
  const form = $(`${key}-form`);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const btn = e.submitter; if (btn) btn.disabled = true;
    saveSettings({ [key]: read(form.elements) }).finally(() => { if (btn) btn.disabled = false; });
  });
  const clear = form.querySelector('[data-clear]');
  clear?.addEventListener('click', () => {
    const name = clear.dataset.clear;
    if (confirm('Remove the saved value?')) saveSettings({ [key]: { [`clear${name[0].toUpperCase()}${name.slice(1)}`]: true } }, 'Removed');
  });
}
$('header-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.elements;
  saveSettings({ headerAuth: { enabled: f.enabled.checked, header: f.header.value.trim(), allowedUsers: lines(f.allowedUsers.value) } });
});
$('search-form').addEventListener('change', (e) => {
  if (e.target.name === 'engine') $('search-custom').classList.toggle('hidden', e.target.value !== 'custom');
});
$('search-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.elements;
  saveSettings({ search: { engine: f.engine.value, customUrl: f.customUrl.value.trim(), suggestions: f.suggestions.checked } });
});
$('wall-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const pages = [...$('wall-pages').querySelectorAll('input:checked')].map((c) => c.value).filter(Boolean);
  saveSettings({ wall: { pages, every: Number(f.every.value), status: f.status.checked, nightFrom: f.nightFrom.value, nightTo: f.nightTo.value, dim: Number(f.dim.value) } });
});
$('css-form').addEventListener('submit', (e) => {
  e.preventDefault();
  saveSettings({ customCss: e.target.elements.customCss.value }).then((ok) => { if (ok) reloadCustomCss(); });
});
function reloadCustomCss() {
  const link = document.querySelector('link[href^="/custom.css"]');
  if (link) link.href = `/custom.css?v=${Date.now()}`;
}
$('look-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.elements;
  saveSettings({
    title: f.title.value.trim(),
    openInNewTab: f.openInNewTab.checked,
    showSystem: f.showSystem.checked,
    showWidgets: f.showWidgets.checked,
    units: f.units.value,
    language: f.language.value,
    pageWidth: f.pageWidth.value,
    widgetsPosition: f.widgetsPosition.value,
    groupsSideBySide: f.groupsSideBySide.checked,
    groupOrder: f.groupOrder.value.split('\n').map((s) => s.trim()).filter(Boolean),
  });
});

$('privacy-form').addEventListener('submit', (e) => {
  e.preventDefault();
  saveSettings({ requireLogin: e.target.elements.requireLogin.checked });
});

$('password-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  if (f.next.value !== f.confirm.value) { toast('The new passwords don\'t match', true); return; }
  try {
    await api('/api/admin/password', { method: 'POST', body: { current: f.current.value, next: f.next.value } });
    e.target.reset();
    toast('Password changed. Other sessions were signed out.');
  } catch (ex) { toast(ex.message, true); }
});

$('logout-all').addEventListener('click', async () => {
  if (!confirm('Sign out every browser, including this one?')) return;
  await api('/api/admin/logout-all', { method: 'POST' });
  showAuth(false);
});

for (const [code, name] of Object.entries(LANGUAGES)) {
  const o = el('option', null, name);
  o.value = code;
  $('language-select').append(o);
}

initForms();
initWidgets({ getState: () => st, svgButton, ICONS });
initMore({ getState: () => st, refresh, saveSettings, svgButton, ICONS });
initTheme({ getState: () => st, setState: (settings) => { st.settings = settings; }, saveSettings });
boot().catch((e) => toast(e.message, true));
