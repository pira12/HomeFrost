import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as oidc from '../../lib/oidc.js';

const ISSUER = 'https://id.test/app';
const CLIENT = 'homefrost';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

function keypair(type = 'rsa') {
  const { privateKey, publicKey } = type === 'ec'
    ? crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
    : crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), kid: `k-${type}`, use: 'sig' } };
}
const RSA = keypair('rsa');
const EC = keypair('ec');

function sign(payload, { key = RSA, alg = 'RS256', kid = key.jwk.kid } = {}) {
  const head = b64({ alg, kid, typ: 'JWT' });
  const body = b64(payload);
  const data = Buffer.from(`${head}.${body}`);
  const sig = alg === 'ES256' ? crypto.sign('sha256', data, { key: key.privateKey, dsaEncoding: 'ieee-p1363' }) : crypto.sign('sha256', data, key.privateKey);
  return `${head}.${body}.${sig.toString('base64url')}`;
}
const claims = (extra = {}) => ({ iss: ISSUER, aud: CLIENT, sub: 'u1', email: 'Me@Example.com', preferred_username: 'me', exp: Math.floor(Date.now() / 1000) + 300, iat: Math.floor(Date.now() / 1000), ...extra });

function provider({ idToken, groups } = {}) {
  const calls = [];
  const http = {
    calls,
    get: async (url, opts) => {
      calls.push({ m: 'GET', url, opts });
      if (url.endsWith('/.well-known/openid-configuration')) return { data: { issuer: ISSUER, authorization_endpoint: 'https://id.test/authorize', token_endpoint: 'https://id.test/token', jwks_uri: 'https://id.test/jwks', userinfo_endpoint: 'https://id.test/userinfo' } };
      if (url === 'https://id.test/jwks') return { data: { keys: [RSA.jwk, EC.jwk] } };
      if (url === 'https://id.test/userinfo') return { data: { sub: 'u1', groups } };
      throw new Error(`unexpected ${url}`);
    },
    post: async (url, body, opts) => { calls.push({ m: 'POST', url, body, opts }); return { data: { id_token: idToken(body), access_token: 'AT' } }; },
  };
  return http;
}

beforeEach(() => oidc._reset());

test('verifyJwt: RS256 and ES256 signatures, tampering and unknown keys rejected', () => {
  const t = sign(claims());
  assert.equal(oidc.verifyJwt(t, [RSA.jwk]).payload.sub, 'u1');
  assert.equal(oidc.verifyJwt(sign(claims(), { key: EC, alg: 'ES256' }), [RSA.jwk, EC.jwk]).payload.sub, 'u1');
  const [h, , s] = t.split('.');
  assert.throws(() => oidc.verifyJwt(`${h}.${b64(claims({ sub: 'evil' }))}.${s}`, [RSA.jwk]), /signature/);
  assert.throws(() => oidc.verifyJwt(sign(claims(), { alg: 'none' }), [RSA.jwk]), /Unsupported/);
  assert.throws(() => oidc.verifyJwt(t, [EC.jwk]), /signature/);
  assert.throws(() => oidc.verifyJwt('a.b', [RSA.jwk]), /Malformed/);
});

test('checkClaims: issuer, audience, expiry and nonce', () => {
  const ok = { issuer: ISSUER, clientId: CLIENT, nonce: 'n' };
  assert.doesNotThrow(() => oidc.checkClaims(claims({ nonce: 'n' }), ok));
  assert.throws(() => oidc.checkClaims(claims({ nonce: 'n', iss: 'https://evil' }), ok), /issuer/);
  assert.throws(() => oidc.checkClaims(claims({ nonce: 'n', aud: 'other' }), ok), /client/);
  assert.throws(() => oidc.checkClaims(claims({ nonce: 'n', exp: 1 }), ok), /expired/);
  assert.throws(() => oidc.checkClaims(claims({ nonce: 'x' }), ok), /nonce/);
});

test('isAllowed: users by email/username (any case), groups, or everyone when both lists are empty', () => {
  const p = claims({ groups: ['Admins'] });
  assert.ok(oidc.isAllowed(p, {}));
  assert.ok(oidc.isAllowed(p, { allowedUsers: ['me@example.com'] }));
  assert.ok(oidc.isAllowed(p, { allowedUsers: ['ME'] }));
  assert.ok(oidc.isAllowed(p, { allowedGroups: ['admins'] }));
  assert.ok(!oidc.isAllowed(p, { allowedUsers: ['someone'], allowedGroups: ['family'] }));
});

test('full flow: PKCE + state + nonce, client secret sent, user allowed via userinfo groups', async () => {
  let nonce;
  const http = provider({ idToken: () => sign(claims({ nonce })), groups: ['homelab'] });
  const cfg = { issuer: ISSUER, clientId: CLIENT, clientSecret: 'SECRET', allowedUsers: [], allowedGroups: ['homelab'] };
  const started = await oidc.beginLogin(cfg, { redirectUri: 'https://hf.test/api/auth/oidc/callback', next: '/admin', http });
  const url = new URL(started.url);
  assert.equal(url.origin + url.pathname, 'https://id.test/authorize');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  nonce = url.searchParams.get('nonce');
  const state = url.searchParams.get('state');
  // a different browser (no or wrong cookie) can't finish this sign-in, and that doesn't use it up
  await assert.rejects(oidc.finishLogin(cfg, new URLSearchParams({ state, code: 'C' }), { http, binding: 'someone-else' }), /another browser/);
  const r = await oidc.finishLogin(cfg, new URLSearchParams({ state, code: 'C' }), { http, binding: started.binding });
  assert.deepEqual(r, { user: 'me', next: '/admin' });
  const tokenCall = http.calls.find((c) => c.m === 'POST');
  assert.equal(tokenCall.body.get('code_verifier').length > 40, true);
  assert.equal(tokenCall.opts.auth.pass, 'SECRET');
  // the same state can't be used twice
  await assert.rejects(oidc.finishLogin(cfg, new URLSearchParams({ state, code: 'C' }), { http, binding: started.binding }), /expired/);
});

test('full flow: wrong nonce, unknown state, provider error and disallowed users are refused', async () => {
  const cfg = { issuer: ISSUER, clientId: CLIENT, allowedUsers: ['boss@example.com'], allowedGroups: [] };
  const http = provider({ idToken: () => sign(claims({ nonce: 'attacker' })) });
  const s1 = await oidc.beginLogin(cfg, { redirectUri: 'https://hf.test/cb', http });
  const url = new URL(s1.url);
  await assert.rejects(oidc.finishLogin(cfg, new URLSearchParams({ state: url.searchParams.get('state'), code: 'C' }), { http, binding: s1.binding }), /nonce/);
  await assert.rejects(oidc.finishLogin(cfg, new URLSearchParams({ state: 'nope', code: 'C' }), { http }), /expired/);
  await assert.rejects(oidc.finishLogin(cfg, new URLSearchParams({ error: 'access_denied' }), { http }), /refused/);
  let nonce;
  const http2 = provider({ idToken: () => sign(claims({ nonce })) });
  const s2 = await oidc.beginLogin(cfg, { redirectUri: 'https://hf.test/cb', http: http2 });
  const u2 = new URL(s2.url);
  nonce = u2.searchParams.get('nonce');
  await assert.rejects(oidc.finishLogin(cfg, new URLSearchParams({ state: u2.searchParams.get('state'), code: 'C' }), { http: http2, binding: s2.binding }), /not allowed/);
});
