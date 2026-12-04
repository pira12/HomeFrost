// Settings forms on the admin page: unsaved changes are marked, cards that are switched off fold away.
//
// - Change anything in a card and it shows "Not saved yet" next to its Save button. Saving another card doesn't
//   wipe what you typed here (admin.js only refills cards without unsaved changes), and leaving the page asks first.
// - A card with an on/off switch in its heading (Traefik, single sign-on, alerts…) shows only its heading while
//   it is off, so the page lists what you use instead of every field of everything.
const TRACKED = '#panel section.tab form.card:not(#theme-form):not(#password-form)';
const NOT_A_CHANGE = '[data-clear], #alerts-test, #assistant-test, [type=submit]';

const forms = () => [...document.querySelectorAll(TRACKED)];
const onOff = (form) => form.querySelector(':scope > .card-head input[type=checkbox][name]');

function markDirty(form) {
  if (form.classList.contains('is-dirty')) return;
  form.classList.add('is-dirty');
  const actions = form.querySelector(':scope > .actions');
  if (actions && !actions.querySelector('.unsaved-note')) {
    const note = document.createElement('span');
    note.className = 'unsaved-note';
    note.textContent = 'Not saved yet';
    actions.prepend(note);
  }
}
function markClean(form) {
  form.classList.remove('is-dirty');
  delete form.dataset.saving;
  form.querySelector('.unsaved-note')?.remove();
}

/** True when admin.js may refill this form from the saved settings (it has no unsaved changes). */
export function fillable(id) {
  return !document.getElementById(id)?.classList.contains('is-dirty');
}
/** After a successful save: the form(s) being saved are clean again. */
export function savedForms() {
  for (const f of forms()) if (f.dataset.saving) markClean(f);
}
export function saveFailed() {
  for (const f of forms()) delete f.dataset.saving;
}

/** Folds every card whose switch is off. */
export function updateFolds() {
  for (const f of forms()) {
    const sw = onOff(f);
    if (sw) f.classList.toggle('is-off', !sw.checked);
  }
}

export function initForms() {
  for (const f of forms()) {
    f.addEventListener('input', () => markDirty(f));
    f.addEventListener('change', (e) => {
      markDirty(f);
      if (e.target === onOff(f)) updateFolds();
    });
    f.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b && f.contains(b) && !b.matches(NOT_A_CHANGE)) markDirty(f);
    });
    f.addEventListener('submit', () => { f.dataset.saving = '1'; }, true);
  }
  window.addEventListener('beforeunload', (e) => {
    const themeUnsaved = !document.getElementById('theme-unsaved')?.classList.contains('hidden');
    if (forms().some((f) => f.classList.contains('is-dirty')) || themeUnsaved) e.preventDefault();
  });
}
