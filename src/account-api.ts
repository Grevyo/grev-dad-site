// grev.dad accounts: sign-up, sign-in, sign-out, the session check, username changes and the
// admin account list. Everything else the original site offered (onboarding, interests,
// private groups, access requests, owner set-up pages) has been retired; the Owner account is
// configured by scripts/bootstrap-ladmin.mjs on deploy.
import type { D1Database, D1Statement } from './shared/d1-types';
import { base64Url, json, parseCookies, sha256 } from './shared/http-security';

export interface AccountEnv { DB: D1Database; APP_ENV: 'development' | 'production' }
type SessionUser = { id: string; username: string; displayName: string; isVerified: boolean; isOwner: boolean; isAdmin: boolean };
type ManagedUser = { id: string; username: string; display_name: string; email: string | null; status: string; is_verified: number; is_owner: number; is_admin: number; created_at: number };

const COOKIE = 'grev_session';
const encoder = new TextEncoder();
const IS_ADMIN = `CASE WHEN u.is_owner=1 OR EXISTS(SELECT 1 FROM user_roles ur WHERE ur.user_id=u.id AND ur.role_id='role-admin') THEN 1 ELSE 0 END`;
const USERNAME = /^[A-Za-z0-9_]{3,24}$/;

const now = () => Math.floor(Date.now() / 1000);
const fail = (message: string, status: number) => json({ ok: false, message }, status);

function withCookie(response: Response, cookie: string): Response {
  response.headers.append('Set-Cookie', cookie);
  return response;
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}

async function hashPassword(password: string, salt = crypto.getRandomValues(new Uint8Array(16)), iterations = 100000) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return { salt: base64Url(salt), hash: base64Url(new Uint8Array(bits)), iterations };
}

async function verifyPassword(password: string, salt: string, expected: string, iterations: number): Promise<boolean> {
  const actual = fromBase64Url((await hashPassword(password, fromBase64Url(salt), iterations)).hash);
  const wanted = fromBase64Url(expected);
  if (actual.length !== wanted.length) return false;
  let difference = 0;
  for (let i = 0; i < actual.length; i++) difference |= actual[i]! ^ wanted[i]!;
  return difference === 0;
}

function sessionCookie(env: AccountEnv, token: string, maxAge: number): string {
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${env.APP_ENV === 'development' ? '' : '; Secure'}`;
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (!(request.headers.get('Content-Type') ?? '').includes('application/json')) throw new Error('JSON_REQUIRED');
  const data: unknown = await request.json();
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('INVALID_BODY');
  return data as Record<string, unknown>;
}

function audit(env: AccountEnv, actorId: string | null, eventType: string, targetId: string, metadata: unknown, at: number): D1Statement {
  return env.DB.prepare(`INSERT INTO audit_events(id,actor_user_id,event_type,target_type,target_id,metadata_json,created_at) VALUES(?,?,?,'user',?,?,?)`)
    .bind(crypto.randomUUID(), actorId, eventType, targetId, JSON.stringify(metadata), at);
}

async function sessionUser(request: Request, env: AccountEnv): Promise<SessionUser | null> {
  const token = parseCookies(request)[COOKIE];
  if (!token) return null;
  const row = await env.DB.prepare(`
    SELECT u.id,u.username,u.display_name,u.is_verified,u.is_owner,${IS_ADMIN} AS is_admin
    FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND u.status='active'
  `).bind(await sha256(token), now()).first<{ id: string; username: string; display_name: string; is_verified: number; is_owner: number; is_admin: number }>();
  return row ? { id: row.id, username: row.username, displayName: row.display_name, isVerified: Boolean(row.is_verified), isOwner: Boolean(row.is_owner), isAdmin: Boolean(row.is_admin) } : null;
}

async function startSession(env: AccountEnv, userId: string, remember: boolean, userAgent: string | null) {
  const token = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const at = now(), maxAge = remember ? 2592000 : 86400;
  await env.DB.prepare(`INSERT INTO sessions(id,user_id,token_hash,created_at,last_seen_at,expires_at,remember_me,user_agent) VALUES(?,?,?,?,?,?,?,?)`)
    .bind(crypto.randomUUID(), userId, await sha256(token), at, at, at + maxAge, remember ? 1 : 0, userAgent?.slice(0, 500) ?? null).run();
  return sessionCookie(env, token, maxAge);
}

function managedUser(env: AccountEnv, userId: string): Promise<ManagedUser | null> {
  return env.DB.prepare(`SELECT u.id,u.username,u.display_name,u.email,u.status,u.is_verified,u.is_owner,u.created_at,${IS_ADMIN} AS is_admin FROM users u WHERE u.id=?`)
    .bind(userId).first<ManagedUser>();
}

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('Origin');
  return !origin || origin === new URL(request.url).origin;
}

async function signup(request: Request, env: AccountEnv): Promise<Response> {
  const data = await readBody(request);
  const username = String(data.username ?? '').trim();
  // Display name is optional and starts as the username, the same as a new Grev Home account.
  const displayName = String(data.displayName ?? '').trim() || username;
  const email = String(data.email ?? '').trim().toLowerCase() || null;
  const password = String(data.password ?? '');
  const problem = !USERNAME.test(username) ? 'Usernames are 3 to 24 letters, numbers or underscores.'
    : displayName.length > 50 ? 'Display names can be up to 50 characters.'
    : email !== null && !/^\S+@\S+\.\S+$/.test(email) ? 'Enter a valid email address, or leave it blank.'
    : password.length < 12 ? 'Passwords need at least 12 characters.' : null;
  if (problem) return fail(problem, 400);

  const id = crypto.randomUUID(), at = now(), hashed = await hashPassword(password);
  try {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO users(id,username,email,display_name,status,is_verified,is_owner,created_at,updated_at) VALUES(?,?,?,?,'active',0,0,?,?)`).bind(id, username, email, displayName, at, at),
      env.DB.prepare(`INSERT INTO user_credentials(user_id,password_algorithm,password_iterations,password_salt,password_hash,password_updated_at) VALUES(?,'PBKDF2-SHA256',?,?,?,?)`).bind(id, hashed.iterations, hashed.salt, hashed.hash, at),
      env.DB.prepare(`INSERT INTO user_roles(user_id,role_id,assigned_at) VALUES(?,'role-member',?)`).bind(id, at),
      audit(env, null, 'account.registered', id, {}, at)
    ]);
  } catch {
    return fail('That username or email is already in use.', 409);
  }
  const cookie = await startSession(env, id, false, request.headers.get('User-Agent'));
  return withCookie(json({ ok: true, next: '/home', message: 'Account created. Welcome to Grev.dad.' }, 201), cookie);
}

async function login(request: Request, env: AccountEnv): Promise<Response> {
  const data = await readBody(request);
  const identifier = String(data.identifier ?? '').trim().toLowerCase();
  const row = await env.DB.prepare(`
    SELECT u.id,u.status,c.password_iterations,c.password_salt,c.password_hash
    FROM users u JOIN user_credentials c ON c.user_id=u.id
    WHERE lower(u.username)=? OR (u.email IS NOT NULL AND lower(u.email)=?)
  `).bind(identifier, identifier).first<{ id: string; status: string; password_iterations: number; password_salt: string; password_hash: string }>();
  if (!row || row.status !== 'active' || !(await verifyPassword(String(data.password ?? ''), row.password_salt, row.password_hash, row.password_iterations))) {
    return fail('Invalid username/email or password.', 401);
  }
  const cookie = await startSession(env, row.id, Boolean(data.rememberMe), request.headers.get('User-Agent'));
  return withCookie(json({ ok: true, next: '/home' }), cookie);
}

async function changeUsername(request: Request, env: AccountEnv, user: SessionUser): Promise<Response> {
  const username = String((await readBody(request)).username ?? '').trim();
  if (!USERNAME.test(username)) return fail('Usernames must be 3–24 characters using letters, numbers or underscores.', 400);
  const at = now();
  try {
    await env.DB.batch([
      env.DB.prepare(`UPDATE users SET username=?,updated_at=? WHERE id=?`).bind(username, at, user.id),
      audit(env, user.id, 'account.username_changed', user.id, { from: user.username, to: username }, at)
    ]);
  } catch {
    return fail('That username is already in use.', 409);
  }
  return json({ ok: true, username, message: 'Username updated. Your permanent profile URL has not changed.' });
}

async function adminSummary(env: AccountEnv): Promise<Response> {
  const [counts, admins] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS total,SUM(status='active') AS active,SUM(status='suspended') AS suspended,SUM(is_verified=0) AS unverified FROM users`)
      .first<{ total: number; active: number | null; suspended: number | null; unverified: number | null }>(),
    env.DB.prepare(`SELECT COUNT(*) AS total FROM users u WHERE ${IS_ADMIN}=1`).first<{ total: number }>()
  ]);
  return json({ ok: true, summary: {
    total: Number(counts?.total ?? 0), active: Number(counts?.active ?? 0), suspended: Number(counts?.suspended ?? 0),
    unverified: Number(counts?.unverified ?? 0), admins: Number(admins?.total ?? 0)
  } });
}

async function adminUsers(request: Request, env: AccountEnv): Promise<Response> {
  const url = new URL(request.url);
  const query = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
  const status = url.searchParams.get('status') ?? 'all';
  if (!['all', 'active', 'suspended', 'disabled'].includes(status)) return fail('Invalid status filter.', 400);
  const pattern = `%${query.toLowerCase()}%`;
  const rows = await env.DB.prepare(`
    SELECT u.id,u.username,u.display_name,u.email,u.status,u.is_verified,u.is_owner,u.created_at,${IS_ADMIN} AS is_admin
    FROM users u
    WHERE (?='' OR lower(u.username) LIKE ? OR lower(u.display_name) LIKE ? OR lower(COALESCE(u.email,'')) LIKE ?) AND (?='all' OR u.status=?)
    ORDER BY u.is_owner DESC,u.created_at DESC LIMIT 100
  `).bind(query, pattern, pattern, pattern, status, status).all<ManagedUser>();
  return json({ ok: true, users: rows.results.map(row => ({
    id: row.id, username: row.username, displayName: row.display_name, email: row.email, status: row.status,
    isVerified: Boolean(row.is_verified), isOwner: Boolean(row.is_owner), isAdmin: Boolean(row.is_admin), createdAt: row.created_at
  })) });
}

async function adminChange(request: Request, env: AccountEnv, actor: SessionUser, targetId: string, action: string): Promise<Response> {
  const target = await managedUser(env, targetId);
  if (!target) return fail('User not found.', 404);
  const data = await readBody(request), at = now();

  if (action === 'verification') {
    if (!actor.isOwner && (target.is_owner || target.is_admin)) return fail('Only the Owner can change this account.', 403);
    const verified = data.verified === true;
    await env.DB.batch([
      env.DB.prepare(`UPDATE users SET is_verified=?,verified_at=?,verified_by=?,updated_at=? WHERE id=?`).bind(verified ? 1 : 0, verified ? at : null, verified ? actor.id : null, at, target.id),
      audit(env, actor.id, verified ? 'account.verified' : 'account.unverified', target.id, { previous: Boolean(target.is_verified) }, at)
    ]);
    return json({ ok: true, isVerified: verified, message: verified ? 'Account verified.' : 'Account verification removed.' });
  }

  if (action === 'status') {
    if (target.is_owner) return fail('The Owner account cannot be suspended or disabled.', 403);
    if (target.id === actor.id) return fail('You cannot change your own account status.', 403);
    if (target.is_admin && !actor.isOwner) return fail('Only the Owner can change an administrator account.', 403);
    const status = String(data.status ?? '');
    if (!['active', 'suspended', 'disabled'].includes(status)) return fail('Invalid account status.', 400);
    const statements = [
      env.DB.prepare(`UPDATE users SET status=?,updated_at=? WHERE id=?`).bind(status, at, target.id),
      audit(env, actor.id, 'account.status_changed', target.id, { from: target.status, to: status }, at)
    ];
    if (status !== 'active') statements.push(env.DB.prepare(`UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL`).bind(at, target.id));
    await env.DB.batch(statements);
    return json({ ok: true, status, message: `Account status changed to ${status}.` });
  }

  // action === 'administrator'
  if (!actor.isOwner) return fail('Owner access required.', 403);
  if (target.is_owner) return fail('The Owner account is always an administrator.', 409);
  const isAdmin = data.isAdmin === true;
  await env.DB.batch([
    isAdmin
      ? env.DB.prepare(`INSERT OR IGNORE INTO user_roles(user_id,role_id,assigned_by,assigned_at) VALUES(?,'role-admin',?,?)`).bind(target.id, actor.id, at)
      : env.DB.prepare(`DELETE FROM user_roles WHERE user_id=? AND role_id='role-admin'`).bind(target.id),
    audit(env, actor.id, isAdmin ? 'account.admin_granted' : 'account.admin_removed', target.id, {}, at)
  ]);
  return json({ ok: true, isAdmin, message: isAdmin ? 'Administrator access granted.' : 'Administrator access removed.' });
}

/** Handles the account routes; null for any other path. */
export async function handleAccountApi(request: Request, env: AccountEnv): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  const method = request.method;

  if (path === '/api/health' && method === 'GET') return json({ ok: true, service: 'grev-dad', environment: env.APP_ENV });
  if (path === '/api/auth/session' && method === 'GET') {
    const user = await sessionUser(request, env);
    return json({ ok: true, authenticated: Boolean(user), user });
  }

  const adminChangeMatch = path.match(/^\/api\/admin\/users\/([0-9a-f-]{36})\/(verification|status|administrator)$/i);
  const known = ['/api/auth/signup', '/api/auth/login', '/api/auth/logout', '/api/account/username', '/api/admin/summary', '/api/admin/users'].includes(path) || adminChangeMatch;
  if (!known) return null;
  if (method !== 'GET' && !sameOrigin(request)) return fail('Origin rejected.', 403);

  if (path === '/api/auth/signup' && method === 'POST') return signup(request, env);
  if (path === '/api/auth/login' && method === 'POST') return login(request, env);
  if (path === '/api/auth/logout' && method === 'POST') {
    const token = parseCookies(request)[COOKIE];
    if (token) await env.DB.prepare(`UPDATE sessions SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL`).bind(now(), await sha256(token)).run();
    return withCookie(json({ ok: true }), sessionCookie(env, '', 0));
  }

  const user = await sessionUser(request, env);
  if (!user) return fail('Authentication required.', 401);
  if (path === '/api/account/username' && method === 'POST') return changeUsername(request, env, user);

  if (!user.isAdmin) return fail('Administrator access required.', 403);
  if (path === '/api/admin/summary' && method === 'GET') return adminSummary(env);
  if (path === '/api/admin/users' && method === 'GET') return adminUsers(request, env);
  if (adminChangeMatch && method === 'POST') return adminChange(request, env, user, adminChangeMatch[1]!.toLowerCase(), adminChangeMatch[2]!.toLowerCase());
  return fail('Not found.', 404);
}
