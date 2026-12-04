// How Butler addresses you: one of the classic forms, your own words ("Master James"), or nothing at all.
// Shared by the server (settings, the assistant's instructions) and the browser (greetings).
export const ADDRESSES = ['sir', 'madam', 'my lord', 'my lady', 'master'];

/** A form of address as stored: letters, spaces and . ' - only, at most 40 characters; anything else is none. */
export function cleanAddress(v) {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  return /^\p{L}[\p{L}\p{M} .'’-]*$/u.test(s) ? s : '';
}

/** As said in a sentence ("Good morning, sir"): the classic forms in the page's language, your own words as typed. */
export function spoken(a, t) {
  const said = { sir: t('sir'), madam: t('madam'), 'my lord': t('my lord'), 'my lady': t('my lady'), master: t('master') };
  return Object.hasOwn(said, a) ? said[a] : a || '';
}
