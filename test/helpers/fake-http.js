// In-memory stand-in for createHttp() so widget tests never touch the network.
import { WidgetError, statusError } from '../../lib/widgets/http.js';

export function fakeHttp(routes = {}) {
  const calls = [];
  async function request(url, { method = 'GET', headers = {}, body, auth, as = 'json', okStatus, sameOriginRedirects, maxBytes } = {}) {
    method = method.toUpperCase();
    calls.push({ method, url: String(url), headers, body, auth, sameOriginRedirects, maxBytes, query: Object.fromEntries(new URL(url).searchParams) });
    const route = routes[`${method} ${new URL(url).pathname}`];
    if (!route) throw new WidgetError('Not found (HTTP 404): check the URL', { status: 404 });
    const r = typeof route === 'function' ? await route({ method, url: String(url), headers, body, auth }) : route;
    const status = r.status || 200;
    if ((status < 200 || status > 299) && !(okStatus && okStatus.includes(status))) {
      throw statusError(status);
    }
    return { status, headers: r.headers || {}, data: r.data };
  }
  return {
    request, calls,
    get: (url, opts) => request(url, { ...opts, method: 'GET' }),
    post: (url, body, opts) => request(url, { ...opts, method: 'POST', body }),
  };
}
