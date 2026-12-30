// "Continue with Grev.dad" for GCSTV (gcstv.grev.dad), so people use one login for both.
//
//   GCSTV sends someone to /connect/gcstv with a random state and a SHA-256 challenge.
//   Signed in here, they go straight back with a code that works once, for a minute.
//   GCSTV's server swaps the code and the secret behind the challenge for who they are, and whether they're an admin here.
//
// GCSTV never sees a password or a grev.dad session, and codes only ever go to the fixed address below.
import type { D1Database } from './shared/d1-types';
import { base64Url, json, sha256 } from './shared/http-security';

export interface ConnectEnv { DB: D1Database }
export const BACK = 'https://gcstv.grev.dad/api/signin/back';
export const CODE_SECONDS = 60;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const seconds = () => Math.floor(Date.now() / 1000);

/** Where to send a signed-in person, or null if the link isn't one GCSTV made. */
export async function connectRedirect(url: URL, env: ConnectEnv, userId: string, at = seconds()): Promise<string | null> {
  const state = url.searchParams.get('state') ?? '', challenge = url.searchParams.get('challenge') ?? '';
  if (!TOKEN.test(state) || !TOKEN.test(challenge)) return null;
  const code = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM connect_codes WHERE expires_at<=? OR user_id=?').bind(at, userId),
    env.DB.prepare('INSERT INTO connect_codes(code_hash,user_id,challenge,expires_at) VALUES(?,?,?,?)').bind(await sha256(code), userId, challenge, at + CODE_SECONDS)
  ]);
  return `${BACK}?code=${code}&state=${state}`;
}

export async function handleConnectApi(request: Request, env: ConnectEnv, at = seconds()): Promise<Response | null> {
  if (new URL(request.url).pathname !== '/api/connect/gcstv') return null;
  if (request.method !== 'POST') return json({ ok: false, message: 'Method not allowed.' }, 405);
  const refused = () => json({ ok: false, message: 'That sign-in has expired. Try again.' }, 400);
  const data = await request.json() as { code?: unknown; verifier?: unknown } | null;
  const code = String(data?.code ?? ''), verifier = String(data?.verifier ?? '');
  if (!TOKEN.test(code) || !TOKEN.test(verifier)) return refused();
  // Deleting it is what claims it, so two requests can't both use one code.
  const row = await env.DB.prepare('DELETE FROM connect_codes WHERE code_hash=? RETURNING user_id,challenge,expires_at')
    .bind(await sha256(code)).first<{ user_id: string; challenge: string; expires_at: number }>();
  if (!row || row.expires_at <= at || row.challenge !== await sha256(verifier)) return refused();
  const user = await env.DB.prepare(`SELECT u.id,u.username,u.display_name,
      CASE WHEN u.is_owner=1 OR EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role_id='role-admin') THEN 1 ELSE 0 END AS is_admin
    FROM users u WHERE u.id=? AND u.status='active'`)
    .bind(row.user_id).first<{ id: string; username: string; display_name: string; is_admin: number }>();
  return user ? json({ ok: true, user: { id: user.id, username: user.username, displayName: user.display_name, isAdmin: Boolean(user.is_admin) } }) : refused();
}
