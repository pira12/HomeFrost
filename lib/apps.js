// Validation for manual apps, overrides of discovered apps, and bookmark groups.
import { randomUUID } from 'node:crypto';
import { str, validUrl, validIcon } from './validate.js';

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

export function appFields(body, { requireCore }) {
  const out = {};
  const errors = [];
  if ('title' in body) out.title = str(body.title, 80);
  if ('url' in body) { const u = validUrl(body.url); if (u === null) errors.push('URL must start with http:// or https://'); else out.url = u; }
  if ('icon' in body) { const i = validIcon(body.icon); if (i === null) errors.push('Icon must be an icon name or an http(s) URL'); else out.icon = i; }
  if ('group' in body) out.group = str(body.group, 40);
  if ('description' in body) out.description = str(body.description, 140);
  if ('order' in body) { const n = Number(body.order); out.order = Number.isFinite(n) ? Math.max(0, Math.min(9999, Math.round(n))) : 100; }
  if ('hidden' in body) out.hidden = body.hidden === true;
  if ('check' in body) out.check = body.check !== false;
  if ('checkUrl' in body) { const u = validUrl(body.checkUrl); if (u === null) errors.push('Status check URL must start with http:// or https://'); else out.checkUrl = u; }
  if (requireCore) {
    if (!out.title) errors.push('Name is required');
    if (!out.url) errors.push('URL is required');
  }
  return { fields: out, errors };
}

export const MAX_BOOKMARK_GROUPS = 50;
export const MAX_LINKS = 50;

export function cleanBookmarkGroup(body, existing) {
  const b = obj(body);
  const ex = obj(existing);
  const errors = [];
  const name = str('name' in b ? b.name : ex.name, 40);
  if (!name) errors.push('Name is required');
  const rawLinks = 'links' in b ? b.links : ex.links;
  const links = [];
  if (!Array.isArray(rawLinks)) errors.push('Links must be a list');
  else {
    if (rawLinks.length > MAX_LINKS) errors.push(`A group can have at most ${MAX_LINKS} links`);
    rawLinks.slice(0, MAX_LINKS).forEach((l, i) => {
      const o = obj(l);
      const title = str(o.title, 80);
      const url = validUrl(o.url);
      const icon = validIcon(o.icon);
      if (!title) errors.push(`Link ${i + 1}: name is required`);
      if (!url) errors.push(`Link ${i + 1}: URL must start with http:// or https://`);
      if (icon === null) errors.push(`Link ${i + 1}: icon must be an icon name or an http(s) URL`);
      links.push({ title, url: url || '', icon: icon || '' });
    });
  }
  let order = Number('order' in b ? b.order : ex.order);
  order = Number.isFinite(order) ? Math.max(0, Math.min(9999, Math.round(order))) : 0;
  const page = str('page' in b ? b.page : ex.page, 30);
  return {
    group: { id: typeof ex.id === 'string' ? ex.id : randomUUID(), name, page: /^[a-z0-9-]*$/.test(page) ? page : '', order, links },
    errors,
  };
}
