// Input validators shared by the server routes and widget validation.
export const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function validUrl(v) {
  const s = str(v, 2048);
  if (!s) return '';
  try {
    const u = new URL(s.replaceAll('{host}', 'host.invalid'));
    return u.protocol === 'http:' || u.protocol === 'https:' ? s : null;
  } catch { return null; }
}

export function validIcon(v) {
  const s = str(v, 2048);
  if (!s) return '';
  if (/^[a-z0-9][a-z0-9._-]{0,80}$/i.test(s)) return s;
  return validUrl(s);
}

export function validHost(v) {
  const s = str(v, 255);
  return s === '' || /^[a-z0-9.\-:[\]]+$/i.test(s) ? s : null;
}
