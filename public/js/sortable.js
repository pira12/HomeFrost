// Small drag-and-drop sorter built on pointer events, so it works with a mouse, a pen and touch.
// Items move within their container and, when containers share a `group`, between them.
// Keyboard: focus an item and use the arrow keys to move it; Home/End jump to the start or end.
//
//   const s = sortable({ containers: () => [...], item: '.tile', onChange, onDropTarget });
// With `handle` (a selector inside the item), only the handle starts a drag or moves the item with the keyboard;
// items that contain other sortables (a group full of tiles) need one.
//   s.destroy();
// Elements with [data-drop-target] (navbar tabs) also accept items: dropping there calls
// onDropTarget({ item, target }) and puts the item back where it came from.
const DRAG_START_PX = 6;

export function sortable({ containers, item, handle = null, onChange = () => {}, onDropTarget = null }) {
  let drag = null; // { el, ghost, from, dx, dy, startX, startY, started, pointerId }
  const lists = () => containers().filter(Boolean);
  const itemsOf = (c) => [...c.children].filter((n) => n.matches(item));

  // A container with `display: contents` (the dashboard's groups sit on the page grid that way) has no box of its
  // own: it covers whatever its children cover.
  function rectOf(c) {
    const r = c.getBoundingClientRect();
    if (r.width || r.height || !c.children.length) return r;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const n of c.children) {
      const b = n.getBoundingClientRect();
      if (!b.width && !b.height) continue;
      left = Math.min(left, b.left); top = Math.min(top, b.top); right = Math.max(right, b.right); bottom = Math.max(bottom, b.bottom);
    }
    return left === Infinity ? r : { left, top, right, bottom, width: right - left, height: bottom - top };
  }

  function containerAt(x, y) {
    for (const c of lists()) {
      const r = rectOf(c);
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return c;
    }
    return null;
  }

  function place(x, y) {
    const c = containerAt(x, y);
    if (!c) return;
    const others = itemsOf(c).filter((n) => n !== drag.el);
    const rowWidth = rectOf(c).width;
    // the first item whose centre comes after the pointer, in reading order; an item as wide as its
    // container (a stacked column) counts its top half as "before" instead of its left half
    const before = others.find((n) => {
      const r = n.getBoundingClientRect();
      if (y < r.top) return true;
      if (y > r.bottom) return false;
      return r.width > rowWidth * 0.9 ? y < r.top + r.height / 2 : x < r.left + r.width / 2;
    });
    if (before) { if (drag.el.nextElementSibling !== before) c.insertBefore(drag.el, before); }
    else if (c.lastElementChild !== drag.el || drag.el.parentElement !== c) {
      const last = itemsOf(c).filter((n) => n !== drag.el).pop();
      if (last) last.after(drag.el); else c.prepend(drag.el);
    }
  }

  function start(e) {
    if (handle && !e.target.closest(handle)) return;
    const el = e.target.closest(item);
    if (!el || e.button > 0 || !lists().includes(el.parentElement)) return;
    if (e.target.closest('input, textarea, select, button:not(.drag-handle)')) return;
    const r = el.getBoundingClientRect();
    drag = { el, from: el.parentElement, home: el.nextElementSibling, startX: e.clientX, startY: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, started: false, pointerId: e.pointerId };
    e.preventDefault();
  }

  function begin() {
    const el = drag.el;
    const r = el.getBoundingClientRect();
    const ghost = el.cloneNode(true);
    ghost.classList.add('drag-ghost');
    ghost.removeAttribute('id');
    // shrink toward the grab point when hovering a drop target, so it stays under the pointer
    // Start exactly where the item is; otherwise it would appear at the top-left corner and slide in.
    Object.assign(ghost.style, {
      width: `${r.width}px`, height: `${r.height}px`, transformOrigin: `${drag.dx}px ${drag.dy}px`,
      transform: `translate(${r.left}px, ${r.top}px)`, transition: 'none',
    });
    document.body.append(ghost);
    drag.ghost = ghost;
    el.classList.add('drag-source');
    document.documentElement.classList.add('is-dragging');
    drag.started = true;
  }

  function move(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.started) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < DRAG_START_PX) return;
      begin();
    }
    e.preventDefault();
    const target = onDropTarget ? document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-drop-target]') : null;
    drag.ghost.style.transform = `translate(${e.clientX - drag.dx}px, ${e.clientY - drag.dy}px)${target ? ' scale(0.35)' : ''}`;
    if (target !== drag.target) { drag.target?.classList.remove('drop-hover'); target?.classList.add('drop-hover'); drag.target = target; }
    if (target) drag.ghost.classList.add('over-target'); else { drag.ghost.classList.remove('over-target'); place(e.clientX, e.clientY); }
    // scroll near the window edges
    const edge = 60;
    if (e.clientY < edge) window.scrollBy(0, -12); else if (e.clientY > innerHeight - edge) window.scrollBy(0, 12);
  }

  function end(e) {
    if (!drag || (e && e.pointerId !== drag.pointerId)) return;
    const { el, ghost, from, home, started, target } = drag;
    drag = null;
    if (!started) return;
    ghost.remove();
    target?.classList.remove('drop-hover');
    el.classList.remove('drag-source');
    document.documentElement.classList.remove('is-dragging');
    // the click that follows a drag must not open the tile
    const block = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
    el.addEventListener('click', block, { capture: true, once: true });
    setTimeout(() => el.removeEventListener('click', block, { capture: true }), 50);
    if (target) {
      // back to where it started; the page change is the caller's job
      if (home && home.parentElement === from) from.insertBefore(el, home); else from.append(el);
      onDropTarget({ item: el, target });
      return;
    }
    onChange({ item: el, from, to: el.parentElement });
  }

  function key(e) {
    const el = handle ? (e.target.matches?.(handle) ? e.target.closest(item) : null) : e.target.closest(item);
    if (!el || (!handle && el !== e.target) || !lists().includes(el.parentElement)) return;
    const c = el.parentElement;
    const all = lists();
    let moved = true;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      const prev = el.previousElementSibling;
      if (prev && prev.matches(item)) prev.before(el);
      else { const pc = all[all.indexOf(c) - 1]; if (pc) pc.append(el); else moved = false; }
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      const next = el.nextElementSibling;
      if (next && next.matches(item)) next.after(el);
      else { const nc = all[all.indexOf(c) + 1]; if (nc) nc.prepend(el); else moved = false; }
    } else if (e.key === 'Home') c.prepend(el);
    else if (e.key === 'End') c.append(el);
    else moved = false;
    if (!moved) return;
    e.preventDefault();
    (handle ? e.target : el).focus();
    onChange({ item: el, from: c, to: el.parentElement });
  }

  document.addEventListener('pointerdown', start);
  document.addEventListener('pointermove', move, { passive: false });
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  document.addEventListener('keydown', key);
  return {
    destroy() {
      document.removeEventListener('pointerdown', start);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', end);
      document.removeEventListener('pointercancel', end);
      document.removeEventListener('keydown', key);
      if (drag?.ghost) drag.ghost.remove();
      drag = null;
      document.documentElement.classList.remove('is-dragging');
    },
  };
}
