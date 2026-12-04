// Admin → Dashboard → Wall display → Pages to show: which pages, and when each shows.
//   [✓ Media]  [While something plays ▾]  [✓ Jump to it]
//   [✓ Night]  [At certain hours ▾] 22:00 – 06:00
//   [✓ Queue]  [While a widget value… ▾] [Sonarr ▾] [badge] [> ▾] [10]
import { api, el } from './common.js';

const SHOWS = {
  always: 'Always',
  hours: 'At certain hours',
  playing: 'While something plays',
  downloading: 'While something downloads',
  down: 'While an app is down',
  widget: 'While a widget value…',
};
const OPS = ['>', '>=', '<', '<=', '==', '!='];
let widgets = null;   // [{ id, title }] once loaded

function input(cls, { ariaLabel, ...attrs } = {}) {
  const i = Object.assign(el('input', `input ${cls}`), attrs);
  if (ariaLabel) i.setAttribute('aria-label', ariaLabel);
  return i;
}
function select(cls, options, value, label) {
  const s = el('select', `input ${cls}`);
  s.setAttribute('aria-label', label);
  for (const [v, text] of options) { const o = el('option', null, text); o.value = v; s.append(o); }
  if (value != null) s.value = String(value);
  return s;
}

function widgetOptions(s, value) {
  const list = widgets || [];
  s.replaceChildren(...list.map((w) => { const o = el('option', null, w.title); o.value = w.id; return o; }));
  if (value && !list.some((w) => w.id === value)) { const o = el('option', null, 'A removed widget'); o.value = value; s.append(o); }
  if (!list.length && !value) { const o = el('option', null, 'No widgets yet'); o.value = ''; s.append(o); }
  if (value) s.value = value;
}

function row(page, chosen, cond) {
  const r = el('div', 'wall-page-row');
  r.dataset.id = page.id;
  const on = el('label', 'wp-on');
  const cb = input('', { type: 'checkbox', value: page.id, checked: chosen, disabled: !page.id });
  cb.className = '';
  on.append(cb, el('span', null, page.name));
  const show = select('wp-show', Object.entries(SHOWS), cond?.show || 'always', `When ${page.name} shows`);
  show.disabled = !page.id;
  const hours = el('span', 'wp-extra wp-hours');
  hours.append(input('wp-from', { type: 'time', value: cond?.from || '18:00', ariaLabel: 'From' }), el('span', 'muted', '–'), input('wp-to', { type: 'time', value: cond?.to || '23:00', ariaLabel: 'Until' }));
  const value = el('span', 'wp-extra wp-widget');
  const ws = el('select', 'input wp-wid');
  ws.setAttribute('aria-label', 'Widget');
  widgetOptions(ws, cond?.widgetId);
  value.append(ws,
    input('wp-path', { value: cond?.path || 'badge', placeholder: 'badge', spellcheck: false, ariaLabel: 'Which value', title: 'Where the value is in the widget’s data: badge, data.queued, data.items.length' }),
    select('wp-op', OPS.map((o) => [o, o]), cond?.op || '>', 'Comparison'),
    input('wp-value', { value: cond?.value ?? '0', ariaLabel: 'Compared with' }));
  const jump = el('label', 'wp-jump');
  jump.append(input('', { type: 'checkbox', checked: !!cond?.jump, className: 'wp-jump-cb' }), el('span', null, 'Jump to it'));
  jump.title = 'Turn to this page as soon as it starts to show';
  const sync = () => {
    hours.classList.toggle('hidden', show.value !== 'hours');
    value.classList.toggle('hidden', show.value !== 'widget');
    jump.classList.toggle('hidden', show.value === 'always');
    r.classList.toggle('is-off', !cb.checked);
  };
  show.addEventListener('change', sync);
  cb.addEventListener('change', sync);
  r.append(on, show, hours, value, jump);
  sync();
  return r;
}

/** Draws the rows from the settings; loads the widget list (for "While a widget value…") the first time. */
export function fillWallPages(s) {
  const box = document.getElementById('wall-pages');
  const w = s.wall;
  const pages = s.pages.length ? s.pages : [{ id: '', name: 'Home' }];
  box.replaceChildren(...pages.map((p) => row(p, w.pages.includes(p.id) || (!p.id && !w.pages.length), w.when?.[p.id])));
  if (widgets === null) {
    widgets = [];
    api('/api/widgets').then((d) => {   // what the wall itself sees (demo widgets too)
      widgets = (d.widgets || []).map((x) => ({ id: x.id, title: x.title || x.type })).sort((a, b) => a.title.localeCompare(b.title));
      for (const r of box.querySelectorAll('.wall-page-row')) { const s2 = r.querySelector('.wp-wid'); widgetOptions(s2, s2.value || null); }
    }).catch(() => { widgets = null; });
  }
}

/** { pages, when } as the settings take them. */
export function readWallPages() {
  const pages = [];
  const when = {};
  for (const r of document.querySelectorAll('#wall-pages .wall-page-row')) {
    const id = r.dataset.id;
    if (!id) continue;
    if (r.querySelector('.wp-on input').checked) pages.push(id);
    const show = r.querySelector('.wp-show').value;
    if (show === 'always') continue;
    const c = { show, jump: r.querySelector('.wp-jump-cb').checked };
    if (show === 'hours') Object.assign(c, { from: r.querySelector('.wp-from').value, to: r.querySelector('.wp-to').value });
    if (show === 'widget') {
      const raw = r.querySelector('.wp-value').value.trim();
      Object.assign(c, { widgetId: r.querySelector('.wp-wid').value, path: r.querySelector('.wp-path').value.trim(), op: r.querySelector('.wp-op').value, value: raw !== '' && Number.isFinite(Number(raw)) ? Number(raw) : raw });
    }
    when[id] = c;
  }
  return { pages, when };
}
