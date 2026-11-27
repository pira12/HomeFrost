// DOM-free module loader used by host.js. Only successful imports are cached, so a transient failure
// is retried on the next render; a hanging import is abandoned after `timeoutMs`.
export function makeLoader(importFn, { timeoutMs = 10000 } = {}) {
  const ok = new Map();
  return async function load(type) {
    if (ok.has(type)) return ok.get(type);
    if (!/^[a-z0-9-]+$/.test(type)) return null;
    let timer;
    try {
      const mod = await Promise.race([
        importFn(type),
        new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), timeoutMs); }),
      ]);
      if (typeof mod?.render !== 'function') return null;
      ok.set(type, mod);
      return mod;
    } catch { return null; } finally { clearTimeout(timer); }
  };
}
