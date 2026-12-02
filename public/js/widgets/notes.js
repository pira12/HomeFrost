// data: { view: 'todo', items: [{ id, text, done }] } or { view: 'note', text }
// A signed-in admin edits in place: tick items, add and remove them, or edit the note (saved when you leave the field).
import { el, empty } from './kit.js';
import { api, toast } from '../common.js';
import { t } from '../i18n.js';

async function save(id, patch) {
  try { return await api(`/api/notes/${encodeURIComponent(id)}`, { method: 'PUT', body: patch }); }
  catch (e) { toast(e.message, true); return null; }
}

export function render(body, data, { id, canEdit, size }) {
  const changed = () => window.dispatchEvent(new Event('homefrost:widgets-changed'));
  if (data.view === 'note') {
    const text = String(data.text || '');
    if (!canEdit) {
      if (!text.trim()) { body.append(empty(t('No notes yet'))); return; }
      body.append(el('div', 'w-notes-text', text));
      return;
    }
    const ta = el('textarea', 'w-notes-edit');
    ta.value = text;
    ta.placeholder = t('Write a note…');
    ta.maxLength = 20000;
    ta.rows = size === 'small' ? 4 : 6;
    ta.setAttribute('aria-label', t('Note'));
    ta.addEventListener('blur', async () => {
      if (ta.value === text) return;
      if (await save(id, { text: ta.value })) changed();
    });
    body.append(ta);
    return;
  }

  let items = Array.isArray(data.items) ? data.items.map((i) => ({ ...i })) : [];
  const list = el('ul', 'w-todo');
  const persist = async () => {
    const res = await save(id, { items });
    if (res) changed();
  };
  const draw = () => {
    list.replaceChildren();
    for (const it of items) {
      const li = el('li', `w-todo-item${it.done ? ' done' : ''}`);
      const label = el('label');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = !!it.done;
      box.disabled = !canEdit;
      box.addEventListener('change', () => { it.done = box.checked; li.classList.toggle('done', it.done); persist(); });
      label.append(box, el('span', null, it.text));
      li.append(label);
      if (canEdit) {
        const rm = el('button', 'w-todo-rm', '×');
        rm.type = 'button';
        rm.setAttribute('aria-label', t('Remove {item}', { item: it.text }));
        rm.addEventListener('click', () => { items = items.filter((x) => x !== it); draw(); persist(); });
        li.append(rm);
      }
      list.append(li);
    }
  };
  draw();
  if (!items.length && !canEdit) { body.append(empty(t('Nothing to do'))); return; }
  body.append(list);
  if (canEdit) {
    const form = el('form', 'w-todo-add');
    const input = el('input');
    input.placeholder = t('Add a to-do');
    input.maxLength = 300;
    input.setAttribute('aria-label', t('New to-do'));
    form.append(input);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      items.push({ id: `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, text, done: false });
      input.value = '';
      draw();
      persist();
    });
    body.append(form);
  }
}
