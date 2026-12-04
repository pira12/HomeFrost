// HTTP routes for widgets. server.js has already blocked cross-site writes (sameOrigin)
// before calling this; the dashboard routes follow the requireLogin gate and the admin
// routes need an admin session. Secrets never appear in any response.
import { handleWidgetImage } from './images.js';
import { validateWidget, publicWidget } from './validate.js';
import { WidgetError } from './http.js';
import { wallActions } from './actions.js';

const MAX_WIDGETS = 100;

// deps: { getState, persist, engine, registry: { getType, catalog }, authed(req), send, fail, readJson }
export function widgetRoutes({ getState, persist, engine, registry, authed, send, fail, readJson }) {
  const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.title).localeCompare(String(b.title));

  function dashboard(res) {
    const state = getState();
    const hidden = state.settings.showWidgets === false;
    // with widgets hidden, poll only if one of them still feeds an app badge
    if (!hidden || engine.widgets().some((w) => w.badgeApp)) engine.touch();
    const results = engine.results();
    const widgets = [];
    const badges = {};
    for (const w of [...engine.widgets()].sort(byOrder)) {
      const type = registry.getType(w.type);
      const r = results.get(w.id);
      if (!type || !r) continue;
      if (w.badgeApp && r.badge !== null && r.badge !== undefined) badges[w.badgeApp] = r.badge;
      widgets.push({ id: w.id, type: w.type, ...(type.renderer ? { renderer: type.renderer } : {}), view: w.view, title: w.title, size: w.size, icon: type.icon, page: w.page || '', local: typeof type.local === 'function', ...(type.actions ? { actions: wallActions(type) } : {}), data: r.data, error: r.error, stale: r.stale, updatedAt: r.updatedAt });
    }
    return send(res, 200, { widgets: hidden ? [] : widgets, badges });
  }

  function adminList(res) {
    engine.touch();
    const results = engine.results();
    const status = {};
    for (const [id, r] of results) status[id] = { error: r.error, updatedAt: r.updatedAt };
    const widgets = [...getState().widgets].sort(byOrder).map((w) => (registry.getType(w.type) ? publicWidget(w) : { ...publicWidget(w), unknown: true }));
    return send(res, 200, { widgets, catalog: registry.catalog(), status });
  }

  async function create(req, res) {
    const body = await readJson(req);
    const type = registry.getType(body.type);
    if (!type) return fail(res, 400, 'Unknown widget type');
    const state = getState();
    if (state.widgets.length >= MAX_WIDGETS) return fail(res, 400, `You can add at most ${MAX_WIDGETS} widgets`);
    const { widget, errors } = validateWidget(body, type);
    if (errors.length) return fail(res, 400, errors.join('. '));
    if (!('order' in body)) widget.order = state.widgets.reduce((m, w) => Math.max(m, (w.order ?? 0) + 1), 0);
    state.widgets.push(widget);
    persist();
    return send(res, 201, publicWidget(widget));
  }

  async function test(req, res) {
    const body = await readJson(req);
    const type = registry.getType(body.type);
    if (!type) return fail(res, 400, 'Unknown widget type');
    const saved = typeof body.id === 'string' ? getState().widgets.find((w) => w.id === body.id && w.type === type.id) : undefined;
    const { widget, errors } = validateWidget(body, type, saved);
    if (errors.length) return fail(res, 400, errors.join('. '));
    try {
      return send(res, 200, await engine.runOnce(widget));
    } catch (e) {
      return fail(res, 400, e instanceof WidgetError ? e.message : 'Widget failed: unexpected error');
    }
  }

  async function reorder(req, res) {
    const { ids } = await readJson(req);
    if (!Array.isArray(ids)) return fail(res, 400, 'ids must be a list');
    const state = getState();
    const pos = new Map(ids.filter((id) => typeof id === 'string').map((id, i) => [id, i]));
    // Listed widgets take the given order; any others keep their relative order after them.
    const sorted = [...state.widgets].sort((a, b) => (pos.get(a.id) ?? Infinity) - (pos.get(b.id) ?? Infinity) || byOrder(a, b));
    sorted.forEach((w, i) => { w.order = i; });
    persist();
    return send(res, 200, { ok: true });
  }

  async function one(req, res, rawId) {
    let id;
    try { id = decodeURIComponent(rawId); } catch { return fail(res, 400, 'Bad widget id'); }
    const state = getState();
    const idx = state.widgets.findIndex((w) => w.id === id);
    if (idx < 0) return fail(res, 404, 'Widget not found');
    if (req.method === 'DELETE') {
      state.widgets.splice(idx, 1);
      engine.forget(id);
      persist();
      return send(res, 200, { ok: true });
    }
    if (req.method === 'PUT') {
      const existing = state.widgets[idx];
      const type = registry.getType(existing.type);
      if (!type) return fail(res, 400, 'This widget type is no longer available; it can only be deleted');
      const { widget, errors } = validateWidget(await readJson(req), type, existing);
      if (errors.length) return fail(res, 400, errors.join('. '));
      state.widgets[idx] = widget;
      engine.forget(id);
      persist();
      return send(res, 200, publicWidget(widget));
    }
    return fail(res, 405, 'Method not allowed');
  }

  // Returns true when the request was a widget route (handled), false otherwise.
  return async function handle(req, res, url) {
    const p = url.pathname;
    const m = req.method;
    const isPublic = p === '/api/widgets' || p.startsWith('/api/widget-image/');
    const isAdmin = p === '/api/admin/widgets' || p.startsWith('/api/admin/widgets/');
    if (!isPublic && !isAdmin) return false;

    if (isPublic) {
      if (getState().settings.requireLogin && !authed(req)) { fail(res, 401, 'Sign in required'); return true; }
      if (m !== 'GET' && m !== 'HEAD') { fail(res, 405, 'Method not allowed'); return true; }
      if (p === '/api/widgets') dashboard(res);
      else await handleWidgetImage(req, res, p.slice('/api/widget-image/'.length));
      return true;
    }

    if (!authed(req)) { fail(res, 401, 'Sign in required'); return true; }
    if (p === '/api/admin/widgets' && m === 'GET') adminList(res);
    else if (p === '/api/admin/widgets' && m === 'POST') await create(req, res);
    else if (p === '/api/admin/widgets/test' && m === 'POST') await test(req, res);
    else if (p === '/api/admin/widgets/reorder' && m === 'POST') await reorder(req, res);
    else if (p.startsWith('/api/admin/widgets/') && p !== '/api/admin/widgets/test' && p !== '/api/admin/widgets/reorder') await one(req, res, p.slice('/api/admin/widgets/'.length));
    else fail(res, 404, 'Not found');
    return true;
  };
}
