// Admin "Widgets" tab: list, catalog, generated editor, live test.
// Everything is built from the catalog metadata (type.fields / views / sizes / options), so new widget types
// need no changes here.
//
// Field enhancer hook (for type-specific UI such as the weather city picker):
//   import { fieldEnhancers } from './admin-widgets.js';
//   fieldEnhancers.weather = ({ type, widget, fields, form }) => { ... };
// Called once after the editor form for that type has been built. `fields` is a Map<key, handle> over the
// type's `fields` (not options); a handle is { key, field, root, input, get(), set(value) }. `form` is the
// element holding all generic and type fields (append extra UI to it or to handle.root).
import { api, el, iconEl, resolveUrl, toast } from './common.js';
import { mountWidget, unmountWidget } from './widgets/host.js';
import { pageOptions } from './admin-more.js';

export const fieldEnhancers = {};

fieldEnhancers.weather = ({ fields, form }) => {
  const place = fields.get('place');
  const lat = fields.get('lat');
  const lon = fields.get('lon');
  if (!place || !lat || !lon) return;
  const row = el('div', 'field weather-place-search');
  const search = el('button', 'btn ghost small', 'Find city');
  search.type = 'button';
  const results = el('select', 'input hidden');
  results.setAttribute('aria-label', 'City search results');
  const status = el('small', 'muted');
  search.addEventListener('click', async () => {
    const q = place.get().trim();
    if (q.length < 2) { status.textContent = 'Enter at least two characters.'; return; }
    search.disabled = true;
    status.textContent = 'Searching…';
    results.classList.add('hidden');
    try {
      const places = await api(`/api/admin/geocode?q=${encodeURIComponent(q)}`);
      results.replaceChildren();
      for (const p of places) {
        const option = el('option', null, [p.name, p.admin1, p.country].filter(Boolean).join(', '));
        option.value = JSON.stringify({ name: p.name, lat: p.lat, lon: p.lon });
        results.append(option);
      }
      if (!places.length) status.textContent = 'No matching places found.';
      else { results.classList.remove('hidden'); status.textContent = 'Choose a result to fill its coordinates.'; }
    } catch (e) { status.textContent = e.message; }
    search.disabled = false;
  });
  results.addEventListener('change', () => {
    try {
      const p = JSON.parse(results.value);
      place.set(p.name); lat.set(p.lat); lon.set(p.lon);
      status.textContent = `${p.lat}, ${p.lon}`;
    } catch { status.textContent = 'Could not read that place.'; }
  });
  row.append(search, results, status);
  place.root.append(row);
};

const CATEGORIES = ['Built-in', 'Media', 'Downloads', 'Network', 'Home & Monitoring', 'Files & Photos', 'Other'];
const SIZE_LABEL = { small: 'Small', medium: 'Medium', large: 'Large' };
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICONS = {
  up: svg('<path d="M18 15l-6-6-6 6"/>'),
  down: svg('<path d="M6 9l6 6 6-6"/>'),
  trash: svg('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/>'),
  x: svg('<path d="M18 6L6 18M6 6l12 12"/>'),
};

const $ = (id) => document.getElementById(id);
let ctx = null; // { getState, svgButton, ICONS }
let data = { widgets: [], catalog: [], status: {} };
let loaded = false;
let pollTimer = null;

const typeOf = (id) => data.catalog.find((t) => t.id === id);
const optValue = (o) => (typeof o === 'object' ? o.value : o);
const optLabel = (o) => (typeof o === 'object' ? (o.label ?? o.value) : o);

// ---------------- list ----------------
async function load() {
  try {
    data = await api('/api/admin/widgets');
    loaded = true;
    renderList();
  } catch (e) { if (e.status !== 401) toast(e.message, true); }
}

function renderList() {
  const list = $('widget-list');
  list.replaceChildren();
  const ws = [...data.widgets].sort((a, b) => (a.order - b.order) || a.title.localeCompare(b.title));
  if (!ws.length) list.append(el('div', 'empty-row', 'No widgets yet. Add one to show live info above your apps.'));
  ws.forEach((w, i) => {
    const type = typeOf(w.type);
    const row = el('div', 'row');
    row.dataset.id = w.id;
    row.append(iconEl({ title: w.title, icon: type?.icon || '' }, true));
    const info = el('div', 'info');
    const title = el('div', 'title', w.unknown ? `Unknown widget (${w.type})` : w.title);
    const st = data.status[w.id];
    if (!w.unknown) {
      const d = el('span', `dot ${st?.error ? 'error' : st?.updatedAt ? 'ok' : ''}`);
      d.title = st?.error ? 'Error' : st?.updatedAt ? 'Working' : 'Not run yet';
      title.append(d);
    }
    info.append(title);
    const sub = w.unknown ? 'This widget type is not installed. It can only be deleted.'
      : st?.error ? st.error : (type?.name || w.type);
    info.append(el('div', st?.error ? 'url err' : 'url', sub));
    row.append(info);
    if (!w.unknown) row.append(el('span', 'group-name', SIZE_LABEL[w.size] || w.size));

    const actions = el('div', 'row-actions');
    if (!w.unknown) {
      const up = ctx.svgButton(ICONS.up, `Move ${w.title} up`);
      const down = ctx.svgButton(ICONS.down, `Move ${w.title} down`);
      up.disabled = i === 0; down.disabled = i === ws.length - 1;
      up.addEventListener('click', () => move(ws, i, -1));
      down.addEventListener('click', () => move(ws, i, 1));
      const edit = ctx.svgButton(ctx.ICONS.edit, `Edit ${w.title}`);
      edit.addEventListener('click', () => openEditor(type, w));
      actions.append(up, down, edit);
    }
    const del = ctx.svgButton(ICONS.trash, `Delete ${w.unknown ? w.type : w.title}`);
    del.addEventListener('click', () => remove(w));
    actions.append(del);
    row.append(actions);
    list.append(row);
  });
}

async function move(ws, i, d) {
  const ids = ws.map((w) => w.id);
  [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
  try {
    await api('/api/admin/widgets/reorder', { method: 'POST', body: { ids } });
    await load();
  } catch (e) { toast(e.message, true); }
}

async function remove(w) {
  if (!confirm(`Delete ${w.unknown ? `unknown widget (${w.type})` : w.title}?`)) return;
  try {
    await api(`/api/admin/widgets/${encodeURIComponent(w.id)}`, { method: 'DELETE' });
    await load();
    toast('Deleted');
  } catch (e) { toast(e.message, true); }
}

// ---------------- catalog ----------------
const cat = { dlg: null, term: '', chip: 'All' };

function catalogOrder(a, b) {
  const custom = (t) => (/^custom/.test(t.id) ? 1 : 0);
  const ci = (t) => { const i = CATEGORIES.indexOf(t.category); return i < 0 ? 99 : i; };
  return custom(a) - custom(b) || ci(a) - ci(b) || a.name.localeCompare(b.name);
}

function renderCatalog() {
  const types = [...data.catalog].sort(catalogOrder);
  const cats = CATEGORIES.filter((c) => types.some((t) => t.category === c));
  const chips = $('catalog-chips');
  chips.replaceChildren();
  for (const c of ['All', ...cats]) {
    const b = el('button', 'seg-btn', c);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(cat.chip === c));
    b.addEventListener('click', () => { cat.chip = c; renderCatalog(); });
    chips.append(b);
  }
  const grid = $('catalog-grid');
  grid.replaceChildren();
  const term = cat.term.trim().toLowerCase();
  const shown = types.filter((t) => (cat.chip === 'All' || t.category === cat.chip)
    && (!term || `${t.name} ${t.description} ${t.category}`.toLowerCase().includes(term)));
  if (!shown.length) grid.append(el('div', 'empty-row', 'No widgets match.'));
  for (const t of shown) {
    const b = el('button', 'cat-card');
    b.type = 'button';
    b.append(iconEl({ title: t.name, icon: t.icon }, true));
    const txt = el('div', 'cat-text');
    txt.append(el('div', 'cat-name', t.name), el('div', 'cat-desc', t.description || t.category));
    b.append(txt);
    b.addEventListener('click', () => { cat.dlg.close(); openEditor(t, null); });
    grid.append(b);
  }
}

function openCatalog() {
  cat.term = ''; cat.chip = 'All';
  $('catalog-search').value = '';
  renderCatalog();
  cat.dlg.showModal();
  $('catalog-search').focus();
}

// ---------------- editor ----------------
const ed = { dlg: null, form: null, type: null, widget: null, generic: {}, fields: new Map(), optFields: new Map(), clear: new Set() };

function labelWrap(f, control, extra) {
  const wrap = el('div', 'field');
  const id = `wf-${Math.random().toString(36).slice(2, 8)}`;
  const label = el('label', null, f.label || f.key);
  label.append(el('span', null, f.required ? ' *' : ''));
  if (control.id !== undefined && control.tagName) { control.id = id; label.htmlFor = id; }
  wrap.append(label, control);
  if (extra) wrap.append(extra);
  if (f.help) wrap.append(el('small', null, f.help));
  return wrap;
}

function defaultFor(f) {
  if (f.default !== undefined) return f.default;
  if (f.type === 'boolean') return false;
  if (f.type === 'number') return null;
  if (f.type === 'list') return [];
  if (f.type === 'select') return optValue((f.options || [])[0] ?? '');
  return '';
}

/** Build one control. Returns a handle { key, field, root, input, get(), set(v) }. `secretSet` only applies to secrets. */
function buildField(f, value, secretSet, inList = false) {
  const h = { key: f.key, field: f };
  const t = f.type;
  if (t === 'boolean') {
    const input = el('input', 'switch');
    input.type = 'checkbox';
    input.checked = value === true;
    const row = el('label', 'row-toggle');
    const span = el('span', null, f.label || f.key);
    if (f.help) span.append(el('small', null, f.help));
    row.append(span, input);
    Object.assign(h, { root: row, input, get: () => input.checked, set: (v) => { input.checked = v === true; } });
    return h;
  }
  if (t === 'list') return buildList(f, h, Array.isArray(value) ? value : [], secretSet);
  let input;
  if (t === 'select') {
    input = el('select', 'input');
    for (const o of f.options || []) { const op = el('option', null, optLabel(o)); op.value = optValue(o); input.append(op); }
    input.value = String(value ?? '');
  } else if (t === 'textarea') {
    input = el('textarea', 'input');
    input.value = value ?? '';
    input.maxLength = 8000;
  } else {
    input = el('input', 'input');
    input.type = t === 'number' ? 'number' : t === 'secret' ? 'password' : 'text';
    if (t === 'number') { input.step = 'any'; if (f.min != null) input.min = f.min; if (f.max != null) input.max = f.max; input.value = value ?? ''; }
    else if (t !== 'secret') { input.value = value ?? ''; input.maxLength = 500; }
    input.spellcheck = false;
    // A service's key or login, never the one for Butler: browsers ignore "off" on password fields and would fill in
    // the saved Butler password (and password managers their own), which then gets saved as the service's secret.
    input.autocomplete = t === 'secret' ? 'new-password' : 'off';
    for (const a of ['data-1p-ignore', 'data-bwignore']) input.setAttribute(a, '');
    input.setAttribute('data-lpignore', 'true');
    input.setAttribute('data-form-type', 'other');
  }
  if (f.placeholder) input.placeholder = f.placeholder;
  if (f.required && t !== 'secret') input.required = true;
  h.input = input;
  h.get = () => (t === 'number' ? (input.value === '' ? null : Number(input.value)) : input.value);
  h.set = (v) => { input.value = v ?? ''; };
  if (t === 'secret') {
    const saved = secretSet && !ed.clear.has(f.key);
    input.placeholder = saved ? 'Saved — type to replace' : (f.placeholder || '');
    h.root = labelWrap(f, input);
    // Secrets inside list rows have no Remove button: deleting the row removes its secret.
    if (secretSet && !inList) {
      const rm = el('button', 'btn ghost small', 'Remove');
      rm.type = 'button';
      rm.addEventListener('click', () => {
        ed.clear.add(f.key); input.value = ''; input.placeholder = 'Removed on save'; rm.classList.add('hidden');
      });
      h.root.querySelector('label').after(rm);
      h.root.classList.add('has-remove');
    }
    input.addEventListener('input', () => { if (input.value) ed.clear.delete(f.key); });
    h.get = () => input.value.trim();
  } else {
    h.root = labelWrap(f, input);
  }
  return h;
}

function buildList(f, h, items, setMap) {
  const root = el('div', 'field list-field');
  root.append(el('span', 'list-label', f.label || f.key));
  const rowsBox = el('div', 'list-rows');
  const add = el('button', 'btn ghost small', f.addLabel || 'Add');
  add.type = 'button';
  const rows = [];
  const MAX = 20;
  const sync = () => { add.disabled = rows.length >= MAX; };
  const addRow = (vals = {}) => {
    const r = el('div', 'list-row');
    const handles = (f.itemFields || []).map((sf) => {
      // secret item values are never sent to the browser: `setMap` ({ rowKey: true }) says which rows already have one
      const isSet = sf.type === 'secret' && setMap && typeof setMap === 'object' && Object.hasOwn(setMap, vals[f.itemFields[0].key]);
      const sh = buildField(sf, sf.type === 'secret' ? '' : (vals[sf.key] ?? defaultFor(sf)), isSet, true);
      if (sf.type !== 'boolean') sh.input?.setAttribute('aria-label', sf.label || sf.key);
      return sh;
    });
    // A saved secret belongs to its row name: renaming the row drops it, so show that a value is needed again.
    const keyH = handles[0], secH = handles.find((x) => x.field.type === 'secret');
    if (keyH?.input && secH?.input && setMap && Object.hasOwn(setMap, vals[f.itemFields[0].key])) {
      const orig = vals[f.itemFields[0].key];
      const savedHint = secH.input.placeholder;
      keyH.input.addEventListener('input', () => {
        const same = keyH.input.value.trim() === orig;
        secH.input.placeholder = same ? savedHint : (secH.field.placeholder || 'Enter the value again');
        secH.input.required = !same;
      });
    }
    const cells = el('div', 'list-cells');
    for (const sh of handles) cells.append(sh.root);
    const rm = ctx.svgButton(ICONS.x, `Remove ${f.label || f.key} row`);
    rm.classList.add('list-rm');
    const entry = { handles, node: r };
    rm.addEventListener('click', () => { rows.splice(rows.indexOf(entry), 1); r.remove(); sync(); });
    r.append(cells, rm);
    rows.push(entry);
    rowsBox.append(r);
    sync();
  };
  add.addEventListener('click', () => { addRow({}); rowsBox.lastChild.querySelector('input,select,textarea')?.focus(); });
  items.slice(0, MAX).forEach(addRow);
  root.append(rowsBox, add);
  if (f.help) root.append(el('small', null, f.help));
  Object.assign(h, {
    root,
    get: () => rows.map((r) => Object.fromEntries(r.handles.map((sh) => [sh.key, sh.get()]))),
    set: (v) => { rows.length = 0; rowsBox.replaceChildren(); (v || []).slice(0, MAX).forEach(addRow); },
  });
  return h;
}

function segmented(name, label, values, current) {
  const box = el('div', 'seg');
  box.setAttribute('role', 'radiogroup');
  box.setAttribute('aria-label', label);
  for (const [v, text] of values) {
    const l = el('label');
    const r = el('input');
    r.type = 'radio'; r.name = name; r.value = v; r.checked = v === current;
    l.append(r, el('span', null, text));
    box.append(l);
  }
  return box;
}

// A new widget for a service Butler already found: its URL comes from that app, the container's own address when
// there is one (a widget talks to the service directly, not through a reverse proxy's sign-in), and its badge goes on it.
export function appForType(type, apps) {
  const keys = new Set([type.id, type.icon].filter(Boolean).map((k) => String(k).toLowerCase().replace(/[^a-z0-9]/g, '')));
  const fits = (a) => [...(a.iconCandidates || []), a.icon].some((k) => k && keys.has(String(k).toLowerCase().replace(/[^a-z0-9]/g, '')));
  const found = apps.filter((a) => !a.hidden && fits(a));
  return found.find((a) => a.source === 'docker') || found[0] || null;
}

function prefillFromApp(type) {
  const url = ed.fields.get('url');
  if (!url || url.input.value) return;
  const st = ctx.getState();
  const app = appForType(type, st.apps || []);
  if (!app) return;
  const href = resolveUrl(app.directUrl || app.url, st.settings?.publicHost);
  if (!/^https?:\/\//.test(href)) return;
  url.input.value = href;
  url.root.append(el('small', 'filled-from', `Filled in from ${app.title}. Check it, then press Test.`));
  if (ed.generic.badgeApp && !ed.generic.badgeApp.value) ed.generic.badgeApp.value = app.id;
}

function openEditor(type, widget) {
  if (!type) return;
  ed.type = type; ed.widget = widget; ed.fields = new Map(); ed.optFields = new Map(); ed.clear = new Set();
  const form = ed.form;
  form.replaceChildren();
  const cfg = widget?.config || {};
  const set = widget?.secretsSet || {};

  $('wedit-title').textContent = widget ? `Edit ${widget.title}` : `Add ${type.name}`;
  $('wedit-sub').textContent = type.description || type.category;
  $('wedit-icon').replaceChildren(iconEl({ title: type.name, icon: type.icon }));
  $('wedit-error').classList.add('hidden');
  clearPreview();
  $('wedit-preview').classList.add('hidden');

  const g = (ed.generic = {});
  // title
  g.title = el('input', 'input');
  g.title.maxLength = 60; g.title.placeholder = type.name; g.title.value = widget?.title || '';
  g.page = el('select', 'input');
  const hasPages = pageOptions(g.page, widget?.page || '');
  if (hasPages) {
    const two = el('div', 'two');
    two.append(labelWrap({ label: 'Title' }, g.title), labelWrap({ label: 'Page' }, g.page));
    form.append(two);
  } else form.append(labelWrap({ label: 'Title' }, g.title));

  // view + size
  const views = Object.entries(type.views || {});
  const row2 = el('div', 'two');
  if (views.length > 1) {
    g.view = el('select', 'input');
    for (const [k, v] of views) { const o = el('option', null, v); o.value = k; g.view.append(o); }
    g.view.value = widget?.view && (type.views || {})[widget.view] ? widget.view : views[0][0];
    row2.append(labelWrap({ label: 'View' }, g.view));
  }
  if (type.sizes.length > 1) {
    g.size = segmented('wsize', 'Size', type.sizes.map((s) => [s, SIZE_LABEL[s] || s]), widget?.size && type.sizes.includes(widget.size) ? widget.size : type.sizes[0]);
    const w = el('div', 'field');
    w.append(el('span', 'list-label', 'Size'), g.size);
    row2.append(w);
  }
  if (row2.children.length) form.append(row2);

  // type fields
  for (const f of type.fields) {
    const h = buildField(f, cfg[f.key] ?? defaultFor(f), f.type === 'list' ? set[f.key] : !!set[f.key]);
    ed.fields.set(f.key, h);
    form.append(h.root);
  }
  // options
  for (const f of type.options || []) {
    const h = buildField(f, widget?.options?.[f.key] ?? defaultFor(f), false);
    ed.optFields.set(f.key, h);
    form.append(h.root);
  }

  // refresh interval
  g.interval = el('input', 'input');
  g.interval.type = 'number'; g.interval.min = type.minInterval || 10; g.interval.max = 3600;
  g.interval.placeholder = String(type.interval || 30);
  g.interval.value = widget ? widget.interval : '';
  const advanced = el('div', 'two');
  advanced.append(labelWrap({ label: 'Refresh every (seconds)', help: `${type.minInterval || 10} to 3600.` }, g.interval));

  if (type.badge) {
    g.badgeApp = el('select', 'input');
    const none = el('option', null, 'None'); none.value = '';
    g.badgeApp.append(none);
    for (const a of ctx.getState().apps) { const o = el('option', null, a.title); o.value = a.id; g.badgeApp.append(o); }
    const saved = widget?.badgeApp || '';
    if (saved && !ctx.getState().apps.some((a) => a.id === saved)) {
      // the app is gone for now (stopped container, discovery off): keep the choice instead of clearing it on save
      const o = el('option', null, `(unavailable) ${saved}`); o.value = saved; g.badgeApp.append(o);
    }
    g.badgeApp.value = saved;
    advanced.append(labelWrap({ label: `Show ${type.badge} as badge on` }, g.badgeApp));
  }
  form.append(advanced);

  if (type.fields.some((f) => f.type === 'url')) {
    g.verifyTls = el('input', 'switch');
    g.verifyTls.type = 'checkbox';
    g.verifyTls.checked = widget ? widget.verifyTls !== false : true;
    const r = el('label', 'row-toggle');
    const s = el('span', null, 'Verify certificate');
    s.append(el('small', null, 'Turn off for a self-signed certificate.'));
    r.append(s, g.verifyTls);
    form.append(r);
  }

  if (!widget) prefillFromApp(type);

  const enhance = fieldEnhancers[type.id];
  if (enhance) { try { enhance({ type, widget, fields: ed.fields, form }); } catch (e) { console.warn('field enhancer failed', e); } }

  ed.dlg.showModal();
  setTimeout(() => g.title.focus(), 50);
}

function collect() {
  const g = ed.generic;
  const body = { type: ed.type.id, config: {}, options: {}, secrets: {}, verifyTls: g.verifyTls ? g.verifyTls.checked : true };
  body.title = g.title.value.trim() || ed.type.name;
  body.page = g.page.value;
  if (g.view) body.view = g.view.value;
  if (g.size) body.size = g.size.querySelector('input:checked')?.value;
  if (g.interval.value !== '') body.interval = Number(g.interval.value);
  if (g.badgeApp) body.badgeApp = g.badgeApp.value;
  for (const [k, h] of ed.fields) {
    if (h.field.type === 'secret') { const v = h.get(); if (v) body.secrets[k] = v; } else body.config[k] = h.get();
  }
  for (const [k, h] of ed.optFields) body.options[k] = h.get();
  const clear = [...ed.clear].filter((k) => !body.secrets[k]);
  if (clear.length) body.clearSecrets = clear;
  return body;
}

function showError(msg) {
  const e = $('wedit-error');
  e.textContent = msg;
  e.classList.remove('hidden');
}

async function save(e) {
  e.preventDefault();
  $('wedit-error').classList.add('hidden');
  const body = collect();
  const btn = $('wedit-save');
  btn.disabled = true;
  try {
    if (ed.widget) await api(`/api/admin/widgets/${encodeURIComponent(ed.widget.id)}`, { method: 'PUT', body });
    else await api('/api/admin/widgets', { method: 'POST', body });
    ed.dlg.close();
    await load();
    toast(ed.widget ? 'Saved' : 'Widget added');
  } catch (ex) { showError(ex.message); }
  btn.disabled = false;
}

// Stop the previewed widget's timers before its card is replaced or the dialog closes.
function clearPreview() {
  const box = $('wedit-preview');
  for (const c of box.children) unmountWidget(c);
  box.replaceChildren();
}

async function runTest() {
  const box = $('wedit-preview');
  const btn = $('wedit-test');
  $('wedit-error').classList.add('hidden');
  if (!$('wedit-form').reportValidity()) return;
  const body = collect();
  if (ed.widget) body.id = ed.widget.id;
  box.classList.remove('hidden');
  clearPreview();
  box.replaceChildren(el('div', 'muted', 'Testing…'));
  btn.disabled = true;
  try {
    const r = await api('/api/admin/widgets/test', { method: 'POST', body });
    const card = el('article');
    clearPreview();
    box.replaceChildren(card);
    box.dataset.size = body.size || ed.type.sizes[0];
    await mountWidget(card, {
      id: 'preview', type: ed.type.id, renderer: ed.type.renderer || undefined, view: body.view || Object.keys(ed.type.views || {})[0],
      title: body.title, size: body.size || ed.type.sizes[0], icon: ed.type.icon, data: r.data ?? null, error: null,
    });
    if (r.badge != null) box.append(el('p', 'hint', `Badge: ${r.badge}`));
  } catch (ex) {
    const msg = el('p', 'error', ex.message);
    msg.setAttribute('role', 'alert');
    clearPreview();
    box.replaceChildren(msg);
  }
  btn.disabled = false;
}

// ---------------- init ----------------
export function initWidgets(deps) {
  ctx = deps;
  cat.dlg = $('catalog');
  ed.dlg = $('wedit');
  ed.form = $('wedit-fields');

  $('add-widget').addEventListener('click', () => (loaded ? openCatalog() : load().then(openCatalog)));
  $('catalog-close').addEventListener('click', () => cat.dlg.close());
  $('catalog-search').addEventListener('input', (e) => { cat.term = e.target.value; renderCatalog(); });
  $('wedit-cancel').addEventListener('click', () => ed.dlg.close());
  ed.dlg.addEventListener('close', clearPreview);
  $('wedit-test').addEventListener('click', runTest);
  $('wedit-form').addEventListener('submit', save);

  // keep status dots fresh while the tab is open
  const tab = document.querySelector('[data-tab="widgets"][role=tab]');
  tab.addEventListener('click', load);
  clearInterval(pollTimer);
  pollTimer = setInterval(() => {
    const visible = !document.querySelector('section[data-tab="widgets"]').classList.contains('hidden');
    if (visible && !document.hidden && !cat.dlg.open && !ed.dlg.open) load();
  }, 10000);
}

export const refreshWidgets = load;
