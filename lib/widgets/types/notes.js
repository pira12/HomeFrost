// Notes and a to-do list, stored in HomeFrost itself. Anyone who can see the dashboard can read them;
// only a signed-in admin can change them (PUT /api/notes/<widget id>), right on the dashboard.
export default {
  id: 'notes',
  name: 'Notes',
  category: 'Built-in',
  icon: 'builtin:notes',
  description: 'A note and a to-do list you edit right on the dashboard.',
  builtin: true,
  fields: [],
  views: { todo: 'To-do list', note: 'Note' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Open to-dos',
  local({ widgetId, view, services }) {
    const n = services.notes?.(widgetId) || { text: '', items: [] };
    const items = Array.isArray(n.items) ? n.items : [];
    const data = view === 'note' ? { text: String(n.text || '') } : { items };
    return { data: { ...data, view }, badge: view === 'note' ? null : items.filter((i) => !i.done).length };
  },
};
