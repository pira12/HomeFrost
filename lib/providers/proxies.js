// Discovery from reverse proxies and Kubernetes: every published host name becomes an app with its
// real https:// address. When a proxied app is also found by Docker, discovery.js merges the two,
// so the Docker tile keeps its live state but links to the proxy address.
import fs from 'node:fs';
import { createHttp, joinUrl } from '../widgets/http.js';
import { prettify, slugify, guessGroup } from '../util.js';

const MAX_APPS = 500;
const firstLabel = (host) => String(host).split('.')[0];

function app(source, key, { title, url, candidates, group, description = '', icon = '', hidden = false }) {
  const cands = [...new Set(candidates.map(slugify).filter(Boolean))];
  return {
    id: `${source}:${key}`, source, title: title || prettify(cands[0] || key), description, url, icon,
    iconCandidates: cands, group: group || guessGroup(cands), state: 'link', version: '', upgrade: false, hidden,
  };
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

/**
 * Docker apps that a proxy also publishes take the proxy's address; the remaining proxy apps are returned
 * as their own tiles. A Docker app with a `butler.url` label keeps it.
 */
export function mergeProxied(containerApps, proxyApps) {
  const extra = [];
  const used = new Set();
  for (const p of proxyApps) {
    if (containerApps.some((c) => c.url === p.url) || extra.some((e) => e.url === p.url)) continue; // published by two proxies
    const match = containerApps.find((c) => !used.has(c.id) && !c.labelUrl
      && c.iconCandidates.some((k) => p.iconCandidates.includes(k)));
    if (match) { used.add(match.id); match.url = p.url; match.proxiedBy = p.source; } else extra.push(p);
  }
  return extra;
}
