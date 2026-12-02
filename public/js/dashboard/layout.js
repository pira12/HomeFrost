// Group widths. The page's columns are one app tile wide. A group is as many columns wide as it has apps
// (up to the whole row), or the number of columns set by hand with the resize handle in edit mode.
import { el, toast } from '../common.js';
import { $, st } from './state.js';
import { t } from '../i18n.js';

// The grid the groups sit in: the page's shared grid, or the apps column when widgets have a column of their own.
function layoutGrid() {
  const apps = document.querySelector('.apps');
  return getComputedStyle(apps).display === 'contents' ? document.querySelector('.content') : apps;
}

function gridMetrics() {
  const cs = getComputedStyle(layoutGrid());
  const tracks = cs.gridTemplateColumns.split(' ').map(parseFloat).filter((n) => n > 0);
  return { cols: Math.max(1, tracks.length), col: tracks[0] || 230, gap: parseFloat(cs.columnGap) || 20 };
}

export function applySpans() {
  const root = $('groups');
  const side = st.data?.settings?.groupsSideBySide !== false;
  const { cols } = gridMetrics();
  const place = (node, count) => {
    const size = Number(node.dataset.size) || 0;
    const span = Math.max(1, Math.min(cols, size || (side ? Math.max(1, count) : cols)));
    node.dataset.span = String(span);
    node.style.gridColumn = span >= cols ? '1 / -1' : `span ${span}`;
    const grip = node.querySelector(':scope > .group-resize');
    grip?.setAttribute('aria-valuemax', String(cols));
    grip?.setAttribute('aria-valuenow', String(span));
    grip?.setAttribute('aria-valuetext', size ? t('{span} of {cols} columns', { span, cols }) : t('{span} of {cols} columns (automatic)', { span, cols }));
  };
  for (const section of root.querySelectorAll(':scope > .group')) place(section, section.querySelectorAll('.grid .tile').length);
  for (const row of root.querySelectorAll(':scope > .folder-row')) place(row, row.querySelectorAll('.folder-tile').length);
}
// The number of columns changes with the window, and when widgets get a column beside the apps.
let spanKey = '';
const spanObserver = new ResizeObserver(() => {
  const k = String(gridMetrics().cols);
  if (k !== spanKey) { spanKey = k; applySpans(); }
});
spanObserver.observe(document.querySelector('.content'));
spanObserver.observe(document.querySelector('.apps'));

// Set by hand with the resize handle: a number of columns (0 = back to automatic).
function setSpan(section, span) {
  const name = section.querySelector('.grid').dataset.group;
  if (span) section.dataset.size = String(span); else delete section.dataset.size;
  st.editState.groupSizes[name.toLowerCase()] = span;
  applySpans();
}

// A handle on the group's right edge: drag it to make the group any number of tile columns wide.
export function resizeGrip(section) {
  const grip = el('button', 'group-resize');
  grip.type = 'button';
  grip.setAttribute('role', 'slider');
  grip.setAttribute('aria-label', t('Group width in columns. Drag, or use the left and right arrow keys.'));
  grip.setAttribute('aria-valuemin', '1');
  grip.title = t('Drag to resize this group. Double-click for its automatic width.');
  grip.addEventListener('dblclick', (e) => { e.preventDefault(); if (st.editing) { setSpan(section, 0); toast(t('Automatic width')); } });
  grip.addEventListener('pointerdown', (e) => {
    if (!st.editing) return;
    e.preventDefault();
    e.stopPropagation();
    grip.setPointerCapture(e.pointerId);
    document.documentElement.classList.add('is-resizing');
    // Measured from where the drag started: the group may move next to its neighbour while it shrinks.
    const { cols, col, gap } = gridMetrics();
    const startX = e.clientX;
    const startW = section.getBoundingClientRect().width;
    const move = (ev) => {
      const span = Math.max(1, Math.min(cols, Math.round((startW + ev.clientX - startX + gap) / (col + gap))));
      if (String(span) !== section.dataset.span || !section.dataset.size) setSpan(section, span);
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      document.documentElement.classList.remove('is-resizing');
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  });
  grip.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const { cols } = gridMetrics();
    setSpan(section, Math.max(1, Math.min(cols, (Number(section.dataset.span) || 1) + step)));
  });
  return grip;
}
