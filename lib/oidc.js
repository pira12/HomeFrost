// OpenID Connect sign-in (authorization code flow with PKCE). Works with Authentik, Authelia,
// Keycloak, Pocket ID, Zitadel, Google and any other standard provider. The ID token's signature,
// issuer, audience, expiry and nonce are all checked before a session is created.
import crypto from 'node:crypto';
import { createHttp } from './widgets/http.js';

const FLOW_TTL = 10 * 60 * 1000;
const META_TTL = 60 * 60 * 1000;
const SKEW = 120; // seconds of clock difference allowed

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const flows = new Map(); // state -> { nonce, verifier, redirectUri, next, expires, binding (sha256 of the browser cookie) }
const hash = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
let meta = { key: '', at: 0, doc: null, jwks: null };

export function _reset() { flows.clear(); meta = { key: '', at: 0, doc: null, jwks: null }; }

async function discovery(issuer, http, now) {
  const key = issuer;
  if (meta.key === key && meta.doc && now() - meta.at < META_TTL) return meta;
  const doc = (await http.get(`${issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`)).data;
  if (!doc || typeof doc.authorization_endpoint !== 'string' || typeof doc.token_endpoint !== 'string' || typeof doc.jwks_uri !== 'string') {
    throw new Error('The provider did not return a valid OpenID configuration');
  }
  meta = { key, at: now(), doc, jwks: null };
  return meta;
}

async function keys(m, http, { refresh = false } = {}) {
  if (!m.jwks || refresh) {
    const jwks = (await http.get(m.doc.jwks_uri)).data;
    if (!jwks || !Array.isArray(jwks.keys)) throw new Error('The provider did not return its signing keys');
    m.jwks = jwks.keys;
  }
  return m.jwks;
}

/**
 * Starts a sign-in. Returns { url, binding }: redirect to `url`, and give the browser `binding` in a cookie.
 * The callback only succeeds in that same browser, so a sign-in link can't be finished by someone else.
 */
export async function beginLogin(oidc, { redirectUri, next = '/', http = createHttp({ timeout: 8000 }), now = Date.now }) {
  const m = await discovery(oidc.issuer, http, now);
  for (const [k, f] of flows) if (f.expires < now()) flows.delete(k);
  if (flows.size > 1000) flows.delete(flows.keys().next().value);
  const state = b64url(crypto.randomBytes(24));
  const nonce = b64url(crypto.randomBytes(24));
  const verifier = b64url(crypto.randomBytes(48));
  const binding = b64url(crypto.randomBytes(24));
  flows.set(state, { nonce, verifier, redirectUri, next, expires: now() + FLOW_TTL, binding: hash(binding) });
  const u = new URL(m.doc.authorization_endpoint);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', oidc.clientId);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('scope', 'openid profile email groups');
  u.searchParams.set('state', state);
  u.searchParams.set('nonce', nonce);
  u.searchParams.set('code_challenge', b64url(crypto.createHash('sha256').update(verifier).digest()));
  u.searchParams.set('code_challenge_method', 'S256');
  return { url: u.toString(), binding };
}

const ALGS = {
  RS256: { hash: 'sha256' }, RS384: { hash: 'sha384' }, RS512: { hash: 'sha512' },
  PS256: { hash: 'sha256', pss: true }, PS384: { hash: 'sha384', pss: true }, PS512: { hash: 'sha512', pss: true },
  ES256: { hash: 'sha256', ec: true }, ES384: { hash: 'sha384', ec: true }, ES512: { hash: 'sha512', ec: true },
  EdDSA: { hash: null },
};

/** Verifies a compact JWS against a JWKS. Returns the payload or throws. */
export function verifyJwt(token, jwks) {
  const parts = String(token).split('.');
  if (parts.length !== 3) throw new Error('Malformed ID token');
  let header, payload;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch { throw new Error('Malformed ID token'); }
  const alg = ALGS[header.alg];
  if (!alg) throw new Error(`Unsupported ID token algorithm ${String(header.alg).slice(0, 20)}`);
  const candidates = jwks.filter((k) => k && (!header.kid || k.kid === header.kid) && (!k.use || k.use === 'sig'));
  const data = Buffer.from(`${parts[0]}.${parts[1]}`);
  const sig = Buffer.from(parts[2], 'base64url');
  for (const jwk of candidates) {
    let key;
    try { key = crypto.createPublicKey({ key: jwk, format: 'jwk' }); } catch { continue; }
    const opts = { key };
    if (alg.pss) { opts.padding = crypto.constants.RSA_PKCS1_PSS_PADDING; opts.saltLength = crypto.constants.RSA_PSS_SALTLEN_DIGEST; }
    if (alg.ec) opts.dsaEncoding = 'ieee-p1363';
    try { if (crypto.verify(alg.hash, data, opts, sig)) return { header, payload }; } catch { /* wrong key type */ }
  }
  const err = new Error('ID token signature is not valid');
  err.noKey = candidates.length === 0;
  throw err;
}

export function checkClaims(payload, { issuer, clientId, nonce, now = Date.now }) {
  const t = Math.floor(now() / 1000);
  const norm = (s) => String(s || '').replace(/\/+$/, '');
  if (norm(payload.iss) !== norm(issuer)) throw new Error('ID token is from a different issuer');
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(clientId)) throw new Error('ID token is for a different client');
  if (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp && payload.azp !== clientId) throw new Error('ID token is for a different client');
  if (typeof payload.exp !== 'number' || payload.exp + SKEW < t) throw new Error('ID token has expired');
  if (typeof payload.iat === 'number' && payload.iat - SKEW > t) throw new Error('ID token is issued in the future');
  if (payload.nonce !== nonce) throw new Error('Sign-in could not be verified (nonce mismatch)');
}

/** Who may sign in: listed users or members of listed groups; everyone the provider lets through if both lists are empty. */
export function isAllowed(payload, { allowedUsers = [], allowedGroups = [] }) {
  if (!allowedUsers.length && !allowedGroups.length) return true;
  const lower = (a) => a.map((x) => String(x).toLowerCase());
  const users = lower(allowedUsers);
  const ids = [payload.email, payload.preferred_username, payload.sub].filter((x) => typeof x === 'string').map((x) => x.toLowerCase());
  if (ids.some((i) => users.includes(i))) return true;
  const groups = lower(allowedGroups);
  const mine = Array.isArray(payload.groups) ? lower(payload.groups.filter((g) => typeof g === 'string')) : [];
  return mine.some((g) => groups.includes(g));
}

export const displayName = (p) => String(p.preferred_username || p.email || p.name || p.sub || 'user').slice(0, 100);

/** Finishes a sign-in from the callback's query. Returns { user, next } or throws with a user-facing message. */
export async function finishLogin(oidc, query, { binding = '', http = createHttp({ timeout: 8000 }), now = Date.now }) {
  if (query.get('error')) throw new Error(`The provider refused the sign-in: ${String(query.get('error_description') || query.get('error')).slice(0, 200)}`);
  const state = query.get('state') || '';
  const flow = flows.get(state);
  if (!flow || flow.expires < now()) { flows.delete(state); throw new Error('This sign-in link has expired. Try again.'); }
  if (!binding || !crypto.timingSafeEqual(Buffer.from(hash(binding)), Buffer.from(flow.binding))) {
    throw new Error('This sign-in was started in another browser. Start it again here.');
  }
  flows.delete(state); // one use only
  const code = query.get('code');
  if (!code) throw new Error('The provider did not return a sign-in code');
  const m = await discovery(oidc.issuer, http, now);
  const form = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: flow.redirectUri, code_verifier: flow.verifier, client_id: oidc.clientId });
  const opts = {};
  if (oidc.clientSecret) opts.auth = { type: 'basic', user: encodeURIComponent(oidc.clientId), pass: encodeURIComponent(oidc.clientSecret) };
  let tokens;
  try { tokens = (await http.post(m.doc.token_endpoint, form, opts)).data; } catch (e) { throw new Error(`The provider did not accept the sign-in code (${e.message})`); }
  if (!tokens || typeof tokens.id_token !== 'string') throw new Error('The provider did not return an ID token');
  let verified;
  try { verified = verifyJwt(tokens.id_token, await keys(m, http)); } catch (e) {
    if (!e.noKey) throw e;
    verified = verifyJwt(tokens.id_token, await keys(m, http, { refresh: true })); // keys were rotated
  }
  const payload = verified.payload;
  checkClaims(payload, { issuer: m.doc.issuer || oidc.issuer, clientId: oidc.clientId, nonce: flow.nonce, now });
  // Some providers only put groups in the userinfo response.
  if (!Array.isArray(payload.groups) && (oidc.allowedGroups || []).length && typeof m.doc.userinfo_endpoint === 'string' && typeof tokens.access_token === 'string') {
    try {
      const info = (await http.get(m.doc.userinfo_endpoint, { auth: { type: 'bearer', token: tokens.access_token } })).data;
      if (info && info.sub === payload.sub && Array.isArray(info.groups)) payload.groups = info.groups;
    } catch { /* groups stay unknown */ }
  }
  if (!isAllowed(payload, oidc)) throw new Error(`${displayName(payload)} is not allowed to sign in to HomeFrost`);
  return { user: displayName(payload), next: flow.next };
}
