// Outbound HTTP for widgets: per-client TLS verification, timeout, size cap,
// capped redirects, a small cookie jar and user-safe error messages.
import http from 'node:http';
import https from 'node:https';

export class WidgetError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.name = 'WidgetError';
    if (status !== undefined) this.status = status;
    if (code !== undefined) this.code = code;
  }
}

const TLS_CODES = new Set(['DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'CERT_NOT_YET_VALID']);
const MAX_REDIRECTS = 3;

export function joinUrl(base, path, query) {
  let url = String(base).replace(/\/+$/, '') + '/' + String(path || '').replace(/^\/+/, '');
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined) qs.append(k, String(v));
  const s = qs.toString();
  if (s) url += (url.includes('?') ? '&' : '?') + s;
  return url;
}

export function describeError(e) {
  if (e instanceof WidgetError) return e;
  const code = e && e.code;
  if (code === 'ERR_INVALID_CHAR' || code === 'ERR_HTTP_INVALID_HEADER_VALUE') return new WidgetError('Invalid characters in a header or credential', { code });
  if (code === 'ECONNREFUSED') return new WidgetError('Connection refused: is the service running and the URL right?', { code });
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return new WidgetError('Host not found: check the URL', { code });
  if (TLS_CODES.has(code)) return new WidgetError('Certificate not trusted: turn off "Verify certificate" if this service uses a self-signed certificate', { code });
  if (code === 'ETIMEDOUT' || code === 'ECONNRESET') return new WidgetError(code === 'ETIMEDOUT' ? 'Timed out' : 'Connection reset by the service', { code });
  return new WidgetError('Could not reach the service', { code });
}

export function statusError(status) {
  if (status === 401 || status === 403) return new WidgetError(`Access denied (HTTP ${status}): check the API key or password`, { status });
  if (status === 404) return new WidgetError('Not found (HTTP 404): check the URL', { status });
  return new WidgetError(`The service returned HTTP ${status}`, { status });
}

const missing = (v) => v === undefined || v === null || v === '';

function applyAuth(url, headers, auth) {
  if (!auth) return url;
  const bad = auth.type === 'bearer' ? missing(auth.token)
    : auth.type === 'basic' ? missing(auth.user) || auth.pass === undefined || auth.pass === null
    : (auth.type === 'header' || auth.type === 'query') ? missing(auth.value) : false;
  if (bad) throw new WidgetError('Missing credentials: add the API key or password in the widget settings');
  if (auth.type === 'bearer') headers.authorization = `Bearer ${auth.token}`;
  else if (auth.type === 'basic') headers.authorization = 'Basic ' + Buffer.from(`${auth.user}:${auth.pass}`).toString('base64');
  else if (auth.type === 'header') headers[String(auth.name).toLowerCase()] = String(auth.value);
  else if (auth.type === 'query') {
    let u;
    try { u = new URL(url); } catch { throw new WidgetError('Invalid URL: check the address'); }
    u.searchParams.set(auth.name, auth.value);
    return u.toString();
  }
  return url;
}

export function _requestOptions(url, opts = {}, cfg = {}) {
  const u = new URL(url);
  const o = {
    method: opts.method || 'GET',
    hostname: u.hostname.replace(/^\[|\]$/g, ''),
    port: u.port || undefined,
    path: u.pathname + u.search,
    headers: opts.headers || {},
  };
  if (u.protocol === 'https:') { o.rejectUnauthorized = cfg.verifyTls !== false; if (cfg.ca) o.ca = cfg.ca; }
  return o;
}

export function createHttp({ verifyTls = true, timeout = 8000, maxBytes = 2 * 1024 * 1024, ca } = {}) {
  const cfg = { verifyTls, timeout, maxBytes, ca };
  const jar = new Map(); // origin -> Map(name -> value)

  function once(url, method, headers, body, limits) {
    return new Promise((resolve, reject) => {
      const u = new URL(url);
      const client = u.protocol === 'https:' ? https : http;
      const origin = u.origin;
      const hdrs = { ...headers };
      const cookies = jar.get(origin);
      if (cookies && cookies.size) hdrs.cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
      let done = false;
      const finish = (fn, v) => { if (!done) { done = true; clearTimeout(timer); fn(v); } };
      let req;
      try { req = client.request(_requestOptions(url, { method, headers: hdrs }, cfg), onRes); } catch (e) { return reject(describeError(e)); }
      function onRes(res) {
        const set = res.headers['set-cookie'];
        if (set) {
          const m = jar.get(origin) || new Map();
          for (const c of set) {
            const [pair] = c.split(';');
            const i = pair.indexOf('=');
            if (i > 0) m.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
          }
          jar.set(origin, m);
        }
        const chunks = [];
        let size = 0;
        res.on('data', (c) => {
          size += c.length;
          if (size > limits.maxBytes) { const err = new WidgetError('Response too large'); req.destroy(err); finish(reject, err); return; }
          chunks.push(c);
        });
        res.on('end', () => finish(resolve, { status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on('error', (e) => finish(reject, describeError(e)));
      }
      const timer = setTimeout(() => {
        const err = new WidgetError(`Timed out after ${Math.max(1, Math.round(limits.timeout / 1000))}s`, { code: 'ETIMEDOUT' });
        req.destroy(err); finish(reject, err);
      }, limits.timeout);
      req.on('error', (e) => finish(reject, describeError(e)));
      try { req.end(body); } catch (e) { finish(reject, describeError(e)); }
    });
  }

  async function request(url, { method = 'GET', headers = {}, body, auth, as = 'json', okStatus, timeout: t, maxBytes: mb, sameOriginRedirects = false } = {}) {
    const limits = { timeout: t || cfg.timeout, maxBytes: mb || cfg.maxBytes };
    const hdrs = {};
    for (const [k, v] of Object.entries(headers)) hdrs[k.toLowerCase()] = v;
    hdrs['user-agent'] ||= 'HomeFrost';
    let payload;
    if (body !== undefined && body !== null) {
      if (body instanceof URLSearchParams) { payload = body.toString(); hdrs['content-type'] ||= 'application/x-www-form-urlencoded'; }
      else if (typeof body === 'string' || Buffer.isBuffer(body)) payload = body;
      else { payload = JSON.stringify(body); hdrs['content-type'] ||= 'application/json'; }
      hdrs['content-length'] = Buffer.byteLength(payload);
    }
    let cur;
    const authed = applyAuth(String(url), hdrs, auth);
    try { cur = new URL(authed); } catch { throw new WidgetError('Invalid URL: check the address'); }
    if (!/^https?:$/.test(cur.protocol)) throw new WidgetError('Invalid URL: only http and https are supported');
    let m = method;
    let b = payload;
    let dropped = false; // credentials removed on a cross-origin redirect
    for (let hop = 0; ; hop++) {
      const res = await once(cur.toString(), m, hdrs, b, limits);
      const loc = res.headers.location;
      if ([301, 302, 303, 307, 308].includes(res.status) && loc) {
        if (hop >= MAX_REDIRECTS) throw new WidgetError('Too many redirects');
        let next;
        try { next = new URL(loc, cur); } catch { throw new WidgetError('Invalid redirect from the service'); }
        if (!/^https?:$/.test(next.protocol)) throw new WidgetError('Invalid redirect from the service');
        if (next.origin !== cur.origin) {
          // for requests that carry caller-defined headers/body: never follow to another origin
          if (sameOriginRedirects) throw new WidgetError('The service redirected to another address; check the URL');
          if (m !== 'GET' && m !== 'HEAD' && res.status !== 303) throw new WidgetError('The service redirected to another address; check the URL');
          for (const k of Object.keys(hdrs)) {
            if (/^(authorization|cookie)$/.test(k) || (auth && auth.type === 'header' && k === String(auth.name).toLowerCase()) || /^x-api-key$|^x-.*(token|key)/.test(k) || /^x-.*(sid|session|auth)/i.test(k)) { delete hdrs[k]; dropped = true; }
          }
          if (auth && auth.type === 'query') { next.searchParams.delete(auth.name); dropped = true; }
        }
        if (res.status === 303 || ((res.status === 301 || res.status === 302) && m === 'POST')) { m = 'GET'; b = undefined; delete hdrs['content-type']; delete hdrs['content-length']; }
        cur = next;
        continue;
      }
      if ((res.status < 200 || res.status > 299) && !(okStatus && okStatus.includes(res.status))) {
        if (dropped && (res.status === 401 || res.status === 403)) throw new WidgetError('The service redirected to another address (for example http → https); use that URL', { status: res.status });
        throw statusError(res.status);
      }
      let data;
      if (as === 'buffer') data = res.body;
      else if (as === 'text') data = res.body.toString('utf8');
      else {
        try { data = res.body.length ? JSON.parse(res.body.toString('utf8')) : null; }
        catch { throw new WidgetError('The service did not return valid JSON'); }
      }
      return { status: res.status, headers: res.headers, data };
    }
  }

  return {
    request,
    get: (url, opts) => request(url, { ...opts, method: 'GET' }),
    post: (url, body, opts) => request(url, { ...opts, method: 'POST', body }),
  };
}
