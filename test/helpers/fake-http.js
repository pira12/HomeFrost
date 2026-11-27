// In-memory stand-in for createHttp() so widget tests never touch the network.
import { WidgetError } from '../../lib/widgets/http.js';

export function fakeHttp(routes = {}) {
  const calls = [];
  async function request(url, { method = 'GET', headers = {}, body, as = 'json', okStatus } = {}) {
    method = method.toUpperCase();
    calls.push({ method, url: String(url), headers, body });
    const route = routes[`${method} ${new URL(url).pathname}`];
    if (!route) throw new WidgetError('Not found (HTTP 404): check the URL', { status: 404 });
    const r = typeof route === 'function' ? route({ method, url: String(url), headers, body }) : route;
    const status = r.status || 200;
    if ((status < 200 || status > 299) && !(okStatus && okStatus.includes(status))) {
      if (status === 401 || status === 403) throw new WidgetError(`Access denied (HTTP ${status}): check the API key or password`, { status });
      if (status === 404) throw new WidgetError('Not found (HTTP 404): check the URL', { status });
      throw new WidgetError(`The service returned HTTP ${status}`, { status });
    }
    return { status, headers: r.headers || {}, data: r.data };
  }
  return {
    request, calls,
    get: (url, opts) => request(url, { ...opts, method: 'GET' }),
    post: (url, body, opts) => request(url, { ...opts, method: 'POST', body }),
  };
}
