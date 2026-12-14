// EUMETSAT's Data Store, API version 2: login, list and download. Used by build-lightning.mjs.
// Needs an account (free, https://user.eumetsat.int/register, with a password of its own, not "Sign in with Google"):
// EUMETSAT_USER and EUMETSAT_PASSWORD as environment variables (GitHub: secrets) or in .cache/eumetsat.env. Never print them.
// The login is made for browsers (OAuth2, authorization code with PKCE). Without one it goes as in EUMETSAT's own client
// eumdac 4.0 (MIT): fill in the login form and take the code from the address it leads to.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const API = 'https://api.eumetsat.int', CAS = 'https://user.eumetsat.int/cas';
const CLIENT = 'api-public-auth-code', BACK = `${API}/cli`;
const AGENT = { 'User-Agent': 'solar-system-viewer-data-build/0.1' };
const ENV = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), '.cache', 'eumetsat.env');

/** { user, password } or null when there are none. */
export function credentials() {
  const from = { ...process.env };
  if (fs.existsSync(ENV)) {
    for (const line of fs.readFileSync(ENV, 'utf8').replace(/^﻿/, '').split(/\r?\n/)) {
      const m = line.match(/^\s*(EUMETSAT_\w+)\s*=\s*(.*?)\s*$/);
      if (m && !from[m[1]]) from[m[1]] = m[2];
    }
  }
  const user = from.EUMETSAT_USER, password = from.EUMETSAT_PASSWORD;
  return user && password ? { user, password } : null;
}

/** Access token. Tries once only: wrong passwords in a row could lock the account. */
export async function login({ user, password }) {
  const jar = new Map();
  const go = async (url, init = {}) => {
    const r = await fetch(url, {
      ...init, redirect: 'manual', signal: AbortSignal.timeout(30000),
      headers: { ...AGENT, ...init.headers, Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
    });
    for (const c of r.headers.getSetCookie()) {
      const [, k, v] = c.match(/^([^=]+)=([^;]*)/) ?? [];
      if (k) jar.set(k, v);
    }
    return r;
  };
  const random = n => crypto.randomBytes(n).toString('base64url');
  const state = random(24), verifier = random(64);
  let url = `${CAS}/oidc/oidcAuthorize?${new URLSearchParams({
    response_type: 'code', client_id: CLIENT, redirect_uri: BACK, scope: 'openid profile email', state, response_mode: 'fragment',
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  })}`;
  let r, code, sent = false;
  for (let k = 0; k < 20 && !code; k++) {
    // Only ever to EUMETSAT: the password must not follow a redirect elsewhere.
    if (new URL(url).origin !== new URL(CAS).origin) throw new Error(`EUMETSAT login leads to ${new URL(url).origin}`);
    r = await go(url);
    if (r.status === 200 && !sent) {
      const page = await r.text(), execution = page.match(/name="execution"\s+value="([^"]+)"/)?.[1];
      if (!execution) throw new Error('EUMETSAT login: no form found');
      sent = true;
      r = await go(url, { method: 'POST', body: new URLSearchParams({ username: user, password, execution, _eventId: 'submit', geolocation: '' }) });
    }
    const to = r.headers.get('location');
    if (!to) throw new Error(`EUMETSAT login: refused (${r.status})`);
    url = new URL(to, url).href;
    const back = new URLSearchParams(new URL(url).hash.slice(1));
    if (back.get('code')) {
      if (back.get('state') !== state) throw new Error('EUMETSAT login: wrong state');
      code = back.get('code');
    }
  }
  if (!code) throw new Error('EUMETSAT login: too many redirects');
  r = await go(`${CAS}/oauth2.0/accessToken`, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'authorization_code', client_id: CLIENT, redirect_uri: BACK, code, code_verifier: verifier }),
  });
  if (!r.ok) throw new Error(`EUMETSAT login: no token (${r.status})`);
  const token = (await r.json()).access_token;
  if (!token) throw new Error('EUMETSAT login: no token in the answer');
  return token;
}

/** Products of a collection that overlap from … to (ms), oldest first: { id, from, to, files: [{ name, url }] }. No login needed. */
export async function products(collection, from, to) {
  const q = new URLSearchParams({ format: 'json', pi: collection, dtstart: new Date(from).toISOString(), dtend: new Date(to).toISOString(), c: 500 });
  const r = await fetch(`${API}/data/search-products/2.0.0/os?${q}`, { headers: AGENT, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`${r.status} for the list of ${collection}`);
  return (await r.json()).features.map(f => {
    const [a, b] = f.properties.date.split('/').map(Date.parse);
    return { id: f.id, from: a, to: b, files: (f.properties.links['sip-entries'] ?? []).map(x => ({ name: x.title, url: x.href })) };
  }).sort((x, y) => x.from - y.from);
}

export async function download(url, token) {
  const r = await fetch(url, { headers: { ...AGENT, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
  return Buffer.from(await r.arrayBuffer());
}
