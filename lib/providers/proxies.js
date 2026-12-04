// Discovery from reverse proxies and Kubernetes: every published host name becomes an app with its
// real https:// address. When a proxied app is also found by Docker, discovery.js merges the two,
// so the Docker tile keeps its live state but links to the proxy address.
import fs from 'node:fs';
import { createHttp, joinUrl } from '../widgets/http.js';
import { prettify, slugify, guessGroup } from '../util.js';

const MAX_APPS = 500;
const firstLabel = (host) => String(host).split('.')[0];

function app(source, key, { title, url, candidates, group, description = '', icon = '', hidden = false, backends = [] }) {
  const cands = [...new Set(candidates.map(slugify).filter(Boolean))];
  return {
    id: `${source}:${key}`, source, title: title || prettify(cands[0] || key), description, url, icon,
    iconCandidates: cands, group: group || guessGroup(cands), state: 'link', version: '', upgrade: false, hidden,
    backends: [...new Set(backends.filter(Boolean))],
  };
}

/** `host:port` of an address a proxy forwards to ("http://172.18.0.5:8096", or a host and a port), lower case. */
export function backendOf(url, port) {
  if (port != null) {
    const h = String(url || '').trim().toLowerCase();
    return /^[a-z0-9._-]+$/.test(h) && Number(port) > 0 ? `${h}:${Number(port)}` : '';
  }
  try {
    const u = new URL(String(url));
    const p = u.port || (u.protocol === 'https:' ? '443' : u.protocol === 'http:' ? '80' : '');
    return p ? `${u.hostname.toLowerCase()}:${p}` : '';
  } catch { return ''; }
}

// ---------- Traefik ----------

/** Host names and the first path prefix in a Traefik rule: Host(`a`) || Host(`b`, `c`) && PathPrefix(`/x`). */
export function parseTraefikRule(rule) {
  const hosts = [];
  const r = String(rule || '');
  for (const m of r.matchAll(/\bHost\(([^)]*)\)/g)) {
    for (const h of m[1].matchAll(/[`"]([^`"]+)[`"]/g)) if (/^[a-z0-9.-]+$/i.test(h[1])) hosts.push(h[1].toLowerCase());
  }
  const p = /\bPathPrefix\(\s*[`"]([^`"]+)[`"]/.exec(r);
  const path = p && /^\/[\w./~-]*$/.test(p[1]) ? p[1].replace(/\/+$/, '') : '';
  return { hosts: [...new Set(hosts)], path };
}

export async function discoverTraefik(cfg, { http = createHttp({ verifyTls: cfg.verifyTls !== false, maxBytes: 8 * 1024 * 1024 }) } = {}) {
  const opts = cfg.username ? { auth: { type: 'basic', user: cfg.username, pass: cfg.password || '' } } : {};
  const routers = (await http.get(joinUrl(cfg.url, 'api/http/routers', { per_page: 1000 }), opts)).data;
  if (!Array.isArray(routers)) throw new Error('Traefik returned unexpected data: is the API enabled?');
  // where each service sends its traffic, to match routers to containers by address (older Traefik: no list, fine)
  const servers = new Map();
  try {
    const services = (await http.get(joinUrl(cfg.url, 'api/http/services', { per_page: 1000 }), opts)).data;
    for (const sv of Array.isArray(services) ? services : []) {
      if (!sv || typeof sv.name !== 'string') continue;
      const urls = (sv.loadBalancer?.servers || []).map((x) => backendOf(x?.url)).filter(Boolean);
      servers.set(sv.name, urls);
      servers.set(sv.name.replace(/@.*$/, ''), urls);
    }
  } catch { /* routers alone still work */ }
  const only = String(cfg.entrypoints || '').split(',').map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const r of routers) {
    if (!r || typeof r.name !== 'string' || r.provider === 'internal' || /@internal$/.test(r.name)) continue;
    if (r.status && r.status !== 'enabled') continue;
    const eps = Array.isArray(r.entryPoints) ? r.entryPoints : [];
    if (only.length && !eps.some((e) => only.includes(e))) continue;
    const { hosts, path } = parseTraefikRule(r.rule);
    if (!hosts.length) continue;
    const tls = !!r.tls || eps.some((e) => /secure|https|443/i.test(e));
    const base = r.name.replace(/@.*$/, '');
    const service = String(r.service || '').replace(/@.*$/, '');
    out.push(app('traefik', r.name, {
      url: `${tls ? 'https' : 'http'}://${hosts[0]}${path}`,
      candidates: [service, base.replace(/-(secure|https?|web|websecure|router)$/i, ''), firstLabel(hosts[0])],
      backends: servers.get(String(r.service || '')) || servers.get(service) || [],
    }));
    if (out.length >= MAX_APPS) break;
  }
  return out;
}

// ---------- Nginx Proxy Manager ----------

export async function discoverNpm(cfg, { http = createHttp({ verifyTls: cfg.verifyTls !== false, maxBytes: 8 * 1024 * 1024 }) } = {}) {
  if (!cfg.email || !cfg.password) throw new Error('Add the email and password of a Nginx Proxy Manager user');
  const tok = (await http.post(joinUrl(cfg.url, 'api/tokens'), { identity: cfg.email, secret: cfg.password })).data;
  if (!tok || typeof tok.token !== 'string') throw new Error('Nginx Proxy Manager did not accept the login');
  const hosts = (await http.get(joinUrl(cfg.url, 'api/nginx/proxy-hosts'), { auth: { type: 'bearer', token: tok.token } })).data;
  if (!Array.isArray(hosts)) throw new Error('Nginx Proxy Manager returned unexpected data');
  const out = [];
  for (const h of hosts) {
    if (!h || h.enabled === false || h.enabled === 0) continue;
    const names = (Array.isArray(h.domain_names) ? h.domain_names : []).filter((d) => typeof d === 'string' && /^[a-z0-9.-]+$/i.test(d) && !d.startsWith('*'));
    if (!names.length) continue;
    const tls = Number(h.certificate_id) > 0 || h.ssl_forced === true || h.ssl_forced === 1;
    out.push(app('npm', String(h.id ?? names[0]), {
      url: `${tls ? 'https' : 'http'}://${names[0].toLowerCase()}`,
      candidates: [firstLabel(names[0]), typeof h.forward_host === 'string' && !/^[\d.:]+$/.test(h.forward_host) ? h.forward_host : ''],
      backends: [backendOf(h.forward_host, h.forward_port)],
    }));
    if (out.length >= MAX_APPS) break;
  }
  return out;
}

// ---------- Kubernetes ----------

const SA_DIR = '/var/run/secrets/kubernetes.io/serviceaccount';

export function inCluster() {
  return !!process.env.KUBERNETES_SERVICE_HOST && fs.existsSync(`${SA_DIR}/token`);
}

function annotation(a, key) {
  for (const prefix of ['butler.io/', 'homefrost.io/', 'gethomepage.dev/']) {
    const v = a[prefix + key];
    if (typeof v === 'string' && v !== '') return v;
  }
  return undefined;
}

export function ingressApps(items) {
  const out = [];
  for (const ing of Array.isArray(items) ? items : []) {
    const md = ing?.metadata || {};
    const a = md.annotations && typeof md.annotations === 'object' ? md.annotations : {};
    if (annotation(a, 'enabled') === 'false' || annotation(a, 'hide') === 'true') continue;
    const rules = Array.isArray(ing?.spec?.rules) ? ing.spec.rules : [];
    const rule = rules.find((r) => typeof r?.host === 'string' && /^[a-z0-9.-]+$/i.test(r.host) && !r.host.startsWith('*'));
    if (!rule) continue;
    const tlsHosts = (Array.isArray(ing.spec.tls) ? ing.spec.tls : []).flatMap((t) => (Array.isArray(t?.hosts) ? t.hosts : []));
    const p = rule.http?.paths?.[0]?.path;
    const path = typeof p === 'string' && /^\/[\w./~-]*$/.test(p) ? p.replace(/\/+$/, '') : '';
    const href = annotation(a, 'href') || annotation(a, 'url');
    out.push(app('k8s', `${md.namespace || 'default'}/${md.name}`, {
      title: annotation(a, 'name'),
      url: href && /^https?:\/\//.test(href) ? href : `${tlsHosts.includes(rule.host) ? 'https' : 'http'}://${rule.host.toLowerCase()}${path}`,
      candidates: [md.labels?.['app.kubernetes.io/name'] || '', md.name || '', firstLabel(rule.host)],
      group: annotation(a, 'group'), description: annotation(a, 'description') || '', icon: annotation(a, 'icon') || '',
    }));
    if (out.length >= MAX_APPS) break;
  }
  return out;
}

export async function discoverKubernetes(cfg, { http } = {}) {
  let apiUrl = cfg.apiUrl;
  let token = cfg.token;
  let ca;
  if (!apiUrl && inCluster()) {
    apiUrl = `https://${process.env.KUBERNETES_SERVICE_HOST}:${process.env.KUBERNETES_SERVICE_PORT || 443}`;
    try { ca = fs.readFileSync(`${SA_DIR}/ca.crt`); } catch { /* use the system CAs */ }
  }
  if (!token && inCluster()) token = fs.readFileSync(`${SA_DIR}/token`, 'utf8').trim();
  if (!apiUrl) throw new Error('Not running in a cluster: add the Kubernetes API URL and a token');
  if (!token) throw new Error('Add a service account token');
  const client = http || createHttp({ verifyTls: cfg.verifyTls !== false, maxBytes: 16 * 1024 * 1024, ca });
  const list = (await client.get(joinUrl(apiUrl, 'apis/networking.k8s.io/v1/ingresses'), { auth: { type: 'bearer', token } })).data;
  if (!list || !Array.isArray(list.items)) throw new Error('Kubernetes returned unexpected data');
  return ingressApps(list.items);
}

// ---------- merging ----------

// Ports too common to say which container a proxy means when only the port matches.
const COMMON_PORTS = new Set([80, 443, 8080, 8443]);

/**
 * Docker apps that a proxy also publishes take the proxy's address; the remaining proxy apps are returned
 * as their own tiles. A Docker app with a `butler.url` label keeps it. Matching goes in three passes over all
 * sites, so a surer match always wins: the address the proxy forwards to, then a published port, then the name.
 */
export function mergeProxied(containerApps, proxyApps) {
  const used = new Set();
  const done = new Map(); // proxy app -> container app (or null: the same site through a second proxy)
  const free = (c) => !used.has(c.id) && !c.labelUrl;
  const take = (p, c) => { used.add(c.id); done.set(p, c); c.directUrl ??= c.url; c.url = p.url; c.proxiedBy = p.source; };
  const seen = new Set();
  // a site a container already links to (a butler.url label), or the same site through a second proxy: no tile of its own
  for (const p of proxyApps) { if (seen.has(p.url) || containerApps.some((c) => c.url === p.url)) done.set(p, null); seen.add(p.url); }
  const pass = (find) => { for (const p of proxyApps) if (!done.has(p)) { const c = find(p); if (c) take(p, c); } };
  pass((p) => containerApps.find((c) => free(c) && (p.backends || []).some((b) => c.targets?.addrs?.includes(b))));
  pass((p) => {
    for (const b of p.backends || []) {
      const port = Number(b.split(':').pop());
      if (!port || COMMON_PORTS.has(port)) continue;
      const owners = containerApps.filter((c) => c.targets?.ports?.includes(port));
      if (owners.length === 1 && free(owners[0])) return owners[0];
    }
    return null;
  });
  pass((p) => containerApps.find((c) => free(c) && c.iconCandidates.some((k) => p.iconCandidates.includes(k))));
  return proxyApps.filter((p) => !done.has(p));
}
