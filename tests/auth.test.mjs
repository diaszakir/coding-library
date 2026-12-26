import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { accountFor, authEnabled, googleEmail, login, members, publicUrl, register, requireAccount, sessionCookie, setMemberStatus, setRegistration, signInWithGoogle } from '../lib/auth.ts';
import { checkLocalRequest } from '../lib/local-request.ts';
import { createLibraryStore } from '../lib/local-library.mjs';

const OWNER = 'owner@example.com', OWNER_PASSWORD = 'owner-password-1', PASSWORD = 'reader-password';
function fixture(t, extra = {}) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'devlibrary-auth-'));
  const values = { DEVLIBRARY_DATA_DIR: data, DEVLIBRARY_SEED: 'empty', DEVLIBRARY_OWNER_EMAIL: OWNER, DEVLIBRARY_OWNER_PASSWORD: OWNER_PASSWORD, GOOGLE_CLIENT_ID: 'client', GOOGLE_CLIENT_SECRET: 'secret', ...extra };
  const before = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  Object.assign(process.env, values);
  t.after(() => {
    for (const [key, value] of Object.entries(before)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    fs.rmSync(data, { recursive: true });
  });
  return data;
}
const request = (token, host = 'localhost:3000') => new Request('http://localhost:3000/', { headers: { host, ...(token ? { cookie: `other=1; devlibrary_session=${token}` } : {}) } });

test('without an owner the library stays open and creates no accounts file', t => {
  const data = fixture(t, { DEVLIBRARY_OWNER_EMAIL: '' });
  assert.equal(authEnabled(), false);
  assert.equal(requireAccount(request(), true), null);
  assert.equal(fs.existsSync(path.join(data, 'auth.json')), false);
});
test('a registration waits for the owner and losing access ends the session at once', async t => {
  const data = fixture(t);
  await register(' Reader@Example.com ', PASSWORD);
  await assert.rejects(login('reader@example.com', PASSWORD), { status: 403 });
  const [user] = members().users;
  assert.equal(user.email, 'reader@example.com'); assert.equal(user.status, 'pending');
  assert.equal('password' in user, false);
  setMemberStatus(user.id, 'active');
  const token = await login('READER@example.com', PASSWORD);
  assert.deepEqual(requireAccount(request(token)), { id: user.id, email: 'reader@example.com', owner: false });
  assert.throws(() => requireAccount(request(token), true), { status: 403 });
  setMemberStatus(user.id, 'blocked');
  assert.throws(() => requireAccount(request(token)), { status: 401 });
  const file = path.join(data, 'auth.json');
  assert.equal(fs.readFileSync(file, 'utf8').includes(PASSWORD), false);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o077, 0);
});
test('forged, altered and outdated sessions are rejected', async t => {
  fixture(t);
  const token = await login(OWNER, OWNER_PASSWORD);
  assert.equal(accountFor(token).owner, true);
  const [id, expires, signature] = token.split('.');
  for (const value of [undefined, '', 'owner', `${id}.${Number(expires) + 1}.${signature}`, `other.${expires}.${signature}`, `${id}.1.${signature}`, `${id}.${expires}.`, `${id}.NaN.${signature}`]) assert.equal(accountFor(value), null);
  process.env.DEVLIBRARY_OWNER_PASSWORD = 'another-password-2';
  assert.equal(accountFor(token), null);
});
test('nobody can register as the owner or take over an existing address', async t => {
  fixture(t);
  await register(OWNER, PASSWORD);
  assert.equal(members().users.length, 0);
  await assert.rejects(login(OWNER, PASSWORD), { status: 401 });
  await register('a@example.com', PASSWORD); await register('a@example.com', 'different-password');
  assert.equal(members().users.length, 1);
  await assert.rejects(login('a@example.com', 'different-password'), { status: 401 });
  process.env.DEVLIBRARY_OWNER_PASSWORD = '';
  await assert.rejects(login(OWNER, ''), { status: 401 });
});
test('closed registration rejects new people but keeps existing accounts', async t => {
  fixture(t);
  signInWithGoogle('a@example.com'); setMemberStatus(members().users[0].id, 'active'); setRegistration(false);
  await assert.rejects(register('b@example.com', PASSWORD), { status: 403 });
  assert.deepEqual(signInWithGoogle('b@example.com'), { reason: 'closed' });
  assert.ok('token' in signInWithGoogle('a@example.com'));
  assert.equal(members().users.length, 1);
});
test('parallel password guesses cannot exceed the limit', async t => {
  fixture(t);
  const results = await Promise.allSettled(Array.from({ length: 13 }, () => login('guess@example.com', 'wrong')));
  assert.equal(results.filter(result => result.reason.status === 401).length, 10);
  assert.equal(results.filter(result => result.reason.status === 429).length, 3);
});
test('Google sign-in confirms the address and removes a password set by someone else', async t => {
  fixture(t);
  assert.deepEqual(signInWithGoogle('new@example.com'), { reason: 'pending' });
  assert.equal(accountFor(signInWithGoogle(OWNER).token).owner, true);
  await register('victim@example.com', PASSWORD);
  const user = members().users.find(item => item.email === 'victim@example.com');
  setMemberStatus(user.id, 'active');
  const stolen = await login('victim@example.com', PASSWORD);
  const { token } = signInWithGoogle('victim@example.com');
  assert.equal(accountFor(token).id, user.id);
  assert.equal(accountFor(stolen), null);
  await assert.rejects(login('victim@example.com', PASSWORD), { status: 401 });
  assert.equal(members().users.find(item => item.id === user.id).verified, true);
});
test('only a confirmed Google address issued for this client is accepted', async t => {
  fixture(t);
  const claims = { aud: 'client', iss: 'https://accounts.google.com', email: 'A@Example.com', email_verified: true };
  let current = claims;
  t.mock.method(globalThis, 'fetch', async () => Response.json({ id_token: `x.${Buffer.from(JSON.stringify(current)).toString('base64url')}.x` }));
  assert.equal(await googleEmail('code', 'http://localhost:3000/api/auth/google'), 'a@example.com');
  for (const wrong of [{ aud: 'other' }, { iss: 'https://evil.test' }, { email_verified: false }]) {
    current = { ...claims, ...wrong };
    await assert.rejects(googleEmail('code', 'http://localhost:3000/api/auth/google'), { status: 403 });
  }
});
test('the public address is allowed only over https and only with authentication', t => {
  fixture(t, { DEVLIBRARY_PUBLIC_URL: 'https://learn.example.com' });
  assert.equal(checkLocalRequest(request('', 'learn.example.com')), false);
  assert.throws(() => checkLocalRequest(request('', 'evil.test')), { status: 403 });
  assert.match(sessionCookie(request('', 'learn.example.com'), 'x'), /; Secure$/);
  assert.doesNotMatch(sessionCookie(request(), 'x'), /Secure/);
  process.env.DEVLIBRARY_OWNER_EMAIL = '';
  assert.equal(publicUrl(), null);
  assert.throws(() => checkLocalRequest(request('', 'learn.example.com')), { status: 403 });
  process.env.DEVLIBRARY_OWNER_EMAIL = OWNER; process.env.DEVLIBRARY_PUBLIC_URL = 'http://learn.example.com';
  assert.throws(() => publicUrl(), { status: 500 });
});
test('each account keeps separate progress and the owner keeps progress.json', t => {
  const data = fixture(t);
  createLibraryStore(data).saveProgress({ who: 'owner' });
  const reader = createLibraryStore(data, undefined, { userId: 'reader' });
  assert.equal(reader.progress(), null);
  reader.saveProgress({ who: 'reader' });
  assert.deepEqual(createLibraryStore(data).progress(), { who: 'owner' });
  assert.deepEqual(reader.progress(), { who: 'reader' });
});
