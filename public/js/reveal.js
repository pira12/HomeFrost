// An eye button on every password field of the admin page, to check what is in it: what you typed, or what the
// browser or a password manager filled in. Saved secrets are never sent to the browser, so a saved one stays empty.
const EYE = '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>';
const EYE_OFF = '<path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-2.6 3.4M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7c1.7 0 3.2-.5 4.5-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="m3 3 18 18"/>';
const svg = (paths) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

export function addReveal(input) {
  if (input.dataset.reveal || input.type !== 'password') return;
  input.dataset.reveal = '1';
  const wrap = document.createElement('span');
  wrap.className = 'reveal';
  input.replaceWith(wrap);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'reveal-btn';
  const show = (on) => {
    input.type = on ? 'text' : 'password';
    btn.innerHTML = svg(on ? EYE_OFF : EYE);
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', on ? 'Hide password' : 'Show password');
    btn.title = on ? 'Hide' : 'Show';
  };
  btn.addEventListener('click', () => { show(input.type === 'password'); input.focus(); });
  // hidden again once the form is saved or reset, so it isn't left showing
  input.form?.addEventListener('submit', () => show(false));
  input.form?.addEventListener('reset', () => show(false));
  show(false);
  wrap.append(input, btn);
}

/** Adds the button to the password fields there are now, and to those added later (the widget editor's). */
export function revealPasswords(root = document) {
  for (const i of root.querySelectorAll('input[type=password]')) addReveal(i);
  new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.matches('input[type=password]')) addReveal(n);
      else for (const i of n.querySelectorAll('input[type=password]')) addReveal(i);
    }
  }).observe(root.body || root, { childList: true, subtree: true });
}
