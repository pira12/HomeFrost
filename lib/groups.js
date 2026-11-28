// App groups: renaming a group everywhere it is used, and the names given to automatic groups.
import { str } from './validate.js';

const key = (s) => String(s || '').trim().toLowerCase();

/** The name a group is shown under: an automatic group ("Media") can carry the name the admin gave it. */
export function groupName(names, group) {
  const n = names && Object.hasOwn(names, key(group)) ? names[key(group)] : '';
  return n || group;
}

// Replaces `from` (any letter case) in a list of group names, keeping the first of any duplicates.
function swap(list, from, to) {
  const seen = new Set();
  const out = [];
  for (const g of list) {
    const v = key(g) === from ? to : g;
    if (seen.has(key(v))) continue;
    seen.add(key(v));
    out.push(v);
  }
  return out;
}

/**
 * Renames group `from` to `to` in `state`, in place: apps that are in it now, apps discovered into it later,
 * the group order, the page it is on and whether it is a folder. Renaming to an existing group merges them.
 */
export function renameGroup(state, from, to) {
  const f = key(from);
  const t = str(to, 40);
  if (!f) return { error: 'Which group?' };
  if (!t) return { error: 'Give the group a name' };
  const s = state.settings;
  const names = { ...(s.groupNames || {}) };
  for (const [k, v] of Object.entries(names)) if (key(v) === f) names[k] = t;
  names[f] = t;
  for (const [k, v] of Object.entries(names)) if (k === key(v)) delete names[k]; // back to its own name
  s.groupNames = Object.fromEntries(Object.entries(names).slice(-200));
  for (const o of Object.values(state.overrides || {})) if (o && key(o.group) === f) o.group = t;
  for (const a of state.apps || []) if (key(a.group || 'Links') === f) a.group = t;
  s.groupOrder = swap(s.groupOrder || [], f, t);
  s.groupFolders = swap(s.groupFolders || [], f, t);
  s.customGroups = swap(s.customGroups || [], f, t);
  const sizes = { ...(s.groupSizes || {}) };
  if (Object.hasOwn(sizes, f)) {
    if (!Object.hasOwn(sizes, key(t))) sizes[key(t)] = sizes[f];
    delete sizes[f];
  }
  s.groupSizes = sizes;
  const pages = s.pages || [];
  // Merging into a group on another page: the merged group stays where the target was.
  const target = pages.find((p) => p.groups.some((g) => key(g) === key(t)));
  for (const p of pages) {
    p.groups = target && p !== target ? p.groups.filter((g) => key(g) !== f) : swap(p.groups, f, t);
  }
  return { name: t };
}

/** Adds an empty group, so apps can be dragged into it. Returns { name } or { error }. */
export function addGroup(state, name) {
  const t = str(name, 40);
  if (!t) return { error: 'Give the group a name' };
  const s = state.settings;
  const list = s.customGroups || [];
  if (!list.some((g) => key(g) === key(t))) {
    if (list.length >= 100) return { error: 'You can have up to 100 groups of your own' };
    s.customGroups = [...list, t];
  }
  return { name: t };
}

/**
 * Removes a group: its apps, and apps discovered into it later, go to `into` (default "Apps").
 * Its order, page, folder and width settings go with it.
 */
export function removeGroup(state, name, into = 'Apps') {
  const f = key(name);
  if (!f) return { error: 'Which group?' };
  const target = str(into, 40) || 'Apps';
  if (key(target) === f) return { error: 'Pick another group to move its apps to' };
  const s = state.settings;
  // The removed group's own settings don't carry over to the group its apps join.
  const before = {
    order: s.groupOrder || [], folders: s.groupFolders || [], custom: s.customGroups || [],
    sizes: { ...(s.groupSizes || {}) }, pages: (s.pages || []).map((p) => [...p.groups]),
  };
  const r = renameGroup(state, name, target); // moves the apps and maps the automatic group
  if (r.error) return r;
  const drop = (list) => list.filter((g) => key(g) !== f);
  s.groupOrder = drop(before.order);
  s.groupFolders = drop(before.folders);
  s.customGroups = drop(before.custom);
  s.groupSizes = Object.fromEntries(Object.entries(before.sizes).filter(([k]) => k !== f));
  (s.pages || []).forEach((p, i) => { p.groups = drop(before.pages[i]); });
  return { name: target };
}
