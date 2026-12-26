import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { atomic, defaultDataDirectory, LibraryError } from './local-library.mjs';

export type Account = { id: string; email: string; owner: boolean };
export type Member = { id: string; email: string; status: 'pending' | 'active' | 'blocked'; verified: boolean; createdAt: string };
type User = Member & { password?: string };
type AuthFile = { version: 1; secret: string; registration: boolean; users: User[] };

export const SESSION_COOKIE = 'devlibrary_session';
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const MAX_PENDING = 200;
const normalize = (value: unknown) => typeof value === 'string' ? value.trim().toLowerCase() : '';
const ownerEmail = () => normalize(process.env.DEVLIBRARY_OWNER_EMAIL);
const ownerPassword = () => process.env.DEVLIBRARY_OWNER_PASSWORD || '';
/** Without an owner the app keeps its original single-user mode. */
export const authEnabled = () => Boolean(ownerEmail());
export const googleEnabled = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

/** The public address works only together with authentication. */
export function publicUrl() {
  const value = process.env.DEVLIBRARY_PUBLIC_URL;
  if (!value || !authEnabled()) return null;
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url?.protocol !== 'https:') throw new LibraryError('DEVLIBRARY_PUBLIC_URL должен быть полным адресом с https://', 500);
  return url;
}
export function requestOrigin(request: Request) {
  const host = request.headers.get('host') || '';
  const url = publicUrl();
  return url?.host === host ? url.origin : `http://${host}`;
}

function read(): AuthFile {
  const file = path.join(defaultDataDirectory(), 'auth.json');
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const created: AuthFile = { version: 1, secret: crypto.randomBytes(32).toString('hex'), registration: true, users: [] };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  atomic(file, created, 0o600);
  return created;
}
// Read, change and write are synchronous, so requests of one server cannot interleave here.
function change<T>(work: (data: AuthFile) => T): T {
  const data = read();
  const result = work(data);
  atomic(path.join(defaultDataDirectory(), 'auth.json'), data, 0o600);
  return result;
}

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => crypto.scrypt(password, salt, 64, { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) => error ? reject(error) : resolve(key)));
}
async function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${(await derive(password, salt)).toString('hex')}`;
}
async function verifyPassword(password: string, stored: string) {
  const [salt, key] = stored.split(':');
  return crypto.timingSafeEqual(await derive(password, salt), Buffer.from(key, 'hex'));
}
const digest = (value: string) => crypto.createHash('sha256').update(value).digest();

// The credential is part of the signature: changing it signs out every device.
function sign(data: AuthFile, id: string, expires: string) {
  const credential = id === 'owner' ? `${ownerEmail()}:${ownerPassword()}` : data.users.find(user => user.id === id)?.password || '';
  return crypto.createHmac('sha256', data.secret).update(JSON.stringify([id, expires, credential])).digest('hex');
}
function createSession(id: string) {
  const expires = String(Date.now() + SESSION_SECONDS * 1000);
  return `${id}.${expires}.${sign(read(), id, expires)}`;
}
export function accountFor(token: string | undefined): Account | null {
  const [id, expires, signature] = (token || '').split('.');
  if (!signature || !(Number(expires) > Date.now())) return null;
  const data = read();
  if (!crypto.timingSafeEqual(digest(signature), digest(sign(data, id, expires)))) return null;
  if (id === 'owner') return { id, email: ownerEmail(), owner: true };
  const user = data.users.find(user => user.id === id);
  return user?.status === 'active' ? { id, email: user.email, owner: false } : null;
}
export function cookieValue(request: Request, name: string) {
  return request.headers.get('cookie')?.split(/;\s*/).find(part => part.startsWith(`${name}=`))?.slice(name.length + 1);
}
export function cookie(request: Request, name: string, value: string, maxAge: number, cookiePath = '/') {
  return `${name}=${value}; Path=${cookiePath}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${requestOrigin(request).startsWith('https:') ? '; Secure' : ''}`;
}
export const sessionCookie = (request: Request, token: string) => cookie(request, SESSION_COOKIE, token, token ? SESSION_SECONDS : 0);
/** Returns null only when authentication is turned off. */
export function requireAccount(request: Request, ownerOnly = false) {
  if (!authEnabled()) return null;
  const account = accountFor(cookieValue(request, SESSION_COOKIE));
  if (!account) throw new LibraryError('Сессия закончилась. Обнови страницу и войди снова', 401);
  if (ownerOnly && !account.owner) throw new LibraryError('Это может делать только владелец библиотеки', 403);
  return account;
}

function addPending(data: AuthFile, email: string, extra: { password?: string; verified: boolean }) {
  if (!data.registration) throw new LibraryError('Регистрация закрыта', 403);
  if (data.users.filter(user => user.status === 'pending').length >= MAX_PENDING) throw new LibraryError('Слишком много заявок. Попробуй позже', 429);
  data.users.push({ id: crypto.randomUUID(), email, status: 'pending', createdAt: new Date().toISOString(), ...extra });
}
export async function register(email: unknown, password: unknown) {
  const address = normalize(email);
  if (address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new LibraryError('Проверь адрес почты');
  if (typeof password !== 'string' || password.length < 10 || password.length > 200) throw new LibraryError('Пароль должен содержать от 10 до 200 символов');
  if (!read().registration) throw new LibraryError('Регистрация закрыта', 403);
  const hashed = await hashPassword(password);
  change(data => {
    // The caller gets the same answer for a known address, so accounts cannot be probed.
    if (address === ownerEmail() || data.users.some(user => user.email === address)) return;
    addPending(data, address, { password: hashed, verified: false });
  });
}

// shortcut: counters live in memory and are per address, use a shared store and IP limits for a busy public site.
const failures = new Map<string, { count: number; until: number }>();
export async function login(email: unknown, password: unknown) {
  const address = normalize(email);
  if (!address || address.length > 254 || typeof password !== 'string' || password.length > 200) throw new LibraryError('Неверная почта или пароль', 401);
  for (const [key, entry] of failures) if (entry.until < Date.now()) failures.delete(key);
  const attempts = failures.get(address) || { count: 0, until: Date.now() + 15 * 60_000 };
  if (attempts.count >= 10) throw new LibraryError('Слишком много попыток. Повтори через 15 минут', 429);
  // Count before the slow check, otherwise parallel requests would bypass the limit.
  attempts.count++; failures.set(address, attempts);
  const owner = address === ownerEmail();
  if (owner && ownerPassword() && ownerPassword().length < 12) throw new LibraryError('DEVLIBRARY_OWNER_PASSWORD должен содержать не меньше 12 символов', 500);
  const user = owner ? undefined : read().users.find(user => user.email === address);
  const valid = owner
    ? Boolean(ownerPassword()) && crypto.timingSafeEqual(digest(password), digest(ownerPassword()))
    : await verifyPassword(password, user?.password || `none:${'0'.repeat(128)}`);
  if (!valid) throw new LibraryError('Неверная почта или пароль', 401);
  failures.delete(address);
  if (user?.status === 'pending') throw new LibraryError('Заявка ещё ждёт решения владельца', 403);
  if (user?.status === 'blocked') throw new LibraryError('Владелец закрыл доступ', 403);
  return createSession(owner ? 'owner' : user!.id);
}

/** Exchanges the code and returns the address confirmed by Google. */
export async function googleEmail(code: string, redirectUri: string) {
  const response = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ code, redirect_uri: redirectUri, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, grant_type: 'authorization_code' }) });
  if (!response.ok) throw new LibraryError('Google отклонил вход', 502);
  const { id_token: token } = await response.json() as { id_token: string };
  // The token comes straight from Google over TLS, so its signature needs no separate check.
  const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  if (claims.aud !== process.env.GOOGLE_CLIENT_ID || !['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss) || claims.email_verified !== true) throw new LibraryError('Google не подтвердил почту', 403);
  return normalize(claims.email);
}
export function signInWithGoogle(email: string): { token: string } | { reason: 'pending' | 'blocked' | 'closed' } {
  if (email === ownerEmail()) return { token: createSession('owner') };
  const user = change(data => {
    const existing = data.users.find(user => user.email === email);
    if (!existing) { if (data.registration) addPending(data, email, { verified: true }); return data.users.find(user => user.email === email); }
    // Whoever set the password never proved they own this address. Google just did.
    if (!existing.verified) { existing.verified = true; delete existing.password; }
    return existing;
  });
  if (!user) return { reason: 'closed' };
  return user.status === 'active' ? { token: createSession(user.id) } : { reason: user.status };
}

export function registrationOpen() { return read().registration; }
export function setRegistration(open: unknown) {
  if (typeof open !== 'boolean') throw new LibraryError('Неизвестная настройка регистрации');
  change(data => { data.registration = open; });
}
export function setMemberStatus(id: unknown, status: unknown) {
  if (status !== 'active' && status !== 'blocked') throw new LibraryError('Неизвестный статус');
  change(data => {
    const user = data.users.find(user => user.id === id);
    if (!user) throw new LibraryError('Пользователь не найден', 404);
    user.status = status;
  });
}
export function members() {
  const { registration, users } = read();
  return { registration, users: users.map(({ id, email, status, verified, createdAt }): Member => ({ id, email, status, verified, createdAt })) };
}
