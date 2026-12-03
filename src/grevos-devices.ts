// GrevOS screens linked to grev.dad accounts (/api/grevos/*, except /api/grevos/latest in grevos-updates.ts).
//
// Screen side (no cookies; a device token after linking):
//   POST /api/grevos/link/start   {deviceName, household}      -> a code to show on the screen
//   POST /api/grevos/link/status  {linkId, deviceCode}         -> pending | approved (+ device token, once) | expired | denied
//   GET  /api/grevos/device                                     -> this screen and its account (also a heartbeat)
//   GET  /api/grevos/device/inbox                               -> things sent to this screen
//   POST /api/grevos/device/inbox/ack {ids}                     -> mark them received
//   POST /api/grevos/device/lists {lists}                       -> the household's shared lists, when they change
//   POST /api/grevos/device/unlink                              -> the screen unlinks itself
// Website side (signed-in member, same-origin):
//   GET  /api/grevos/link/code/{code}                           -> which screen is asking
//   POST /api/grevos/link/code/{code}/approve | /deny
//   GET  /api/grevos/devices                                    -> my screens
//   POST /api/grevos/devices/{id}/remove
//   GET  /api/grevos/devices/{id}/lists                         -> that screen's shared lists
//   POST /api/grevos/devices/{id}/send {kind:'video', link}     -> send a YouTube video to that screen
//                                      {kind:'list', list, text} or {kind:'list', list, item, done} -> change a list
import { sessionUser, type GrevHomeEnv } from './grev-home';
import { base64Url, sha256, json } from './shared/http-security';
import { readChange, readLists, withChanges } from './grevos-lists';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LINK_LIFETIME_SECONDS = 10 * 60;
const MAX_DEVICES_PER_USER = 10;
const MAX_PENDING = { video: 50, list: 500 }; // a whole shop, while the screen is off
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE_RE = /^[A-HJ-NP-Z2-9]{4}-?[A-HJ-NP-Z2-9]{4}$/i;
const YOUTUBE_RE = /^(https?:\/\/)?((www|m|music)\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com)\/\S+$/i;

type LinkRow = {
  id: string; user_code: string; device_name: string; household: string; created_at: number; expires_at: number;
  approved_user_id: string | null; denied_at: number | null; device_id: string | null; token_issued_at: number | null;
};
type DeviceRow = { id: string; user_id: string; name: string; household: string; version: string; created_at: number; last_seen_at: number | null };

const now = () => Math.floor(Date.now() / 1000);
const clean = (value: unknown, max: number) => String(value ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);
const primary = (env: GrevHomeEnv) => env.DB.withSession('first-primary');
const normaliseCode = (code: string) => { const c = code.toUpperCase().replace('-', ''); return `${c.slice(0, 4)}-${c.slice(4)}`; };

function randomCode(): string {
  const chars = Array.from(crypto.getRandomValues(new Uint8Array(8)), v => CODE_ALPHABET[v % CODE_ALPHABET.length]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}
const randomSecret = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));

async function body(request: Request): Promise<Record<string, unknown>> {
  if (!(request.headers.get('Content-Type') ?? '').includes('application/json')) throw new Error('JSON_REQUIRED');
  const value: unknown = await request.json();
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_BODY');
  return value as Record<string, unknown>;
}

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('Origin');
  return !origin || origin === new URL(request.url).origin;
}

function deviceJson(row: DeviceRow) {
  return { id: row.id, name: row.name, household: row.household, version: row.version, linkedAt: row.created_at, lastSeenAt: row.last_seen_at };
}

/** The screen calling with its device token, or null. Also records that it was seen. */
async function deviceFromToken(request: Request, env: GrevHomeEnv): Promise<(DeviceRow & { username: string; display_name: string }) | null> {
  const token = (request.headers.get('Authorization') ?? '').match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return null;
  const db = primary(env);
  const row = await db.prepare(`
    SELECT d.id,d.user_id,d.name,d.household,d.version,d.created_at,d.last_seen_at,u.username,u.display_name
    FROM grevos_devices d JOIN users u ON u.id=d.user_id
    WHERE d.token_hash=? AND d.revoked_at IS NULL AND u.status='active'
  `).bind(await sha256(token)).first<DeviceRow & { username: string; display_name: string }>();
  if (!row) return null;
  const version = clean(request.headers.get('X-GrevOS-Version'), 40);
  await db.prepare(`UPDATE grevos_devices SET last_seen_at=?, version=CASE WHEN ?<>'' THEN ? ELSE version END WHERE id=?`)
    .bind(now(), version, version, row.id).run();
  return row;
}

export async function handleGrevosDevices(request: Request, env: GrevHomeEnv): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  if (!path.startsWith('/api/grevos/') || path === '/api/grevos/latest') return null;
  const method = request.method;

  // ---- screen side ------------------------------------------------------------------------------
  if (path === '/api/grevos/link/start' && method === 'POST') {
    const input = await body(request);
    const db = primary(env);
    const created = now();
    await db.prepare(`DELETE FROM grevos_link_requests WHERE expires_at<?`).bind(created - 3600).run();
    const id = crypto.randomUUID();
    const deviceCode = randomSecret();
    const userCode = randomCode();
    await db.prepare(`
      INSERT INTO grevos_link_requests(id,device_code_hash,user_code,device_name,household,created_at,expires_at)
      VALUES(?,?,?,?,?,?,?)
    `).bind(id, await sha256(deviceCode), userCode, clean(input.deviceName, 60) || 'Grev Home screen', clean(input.household, 60),
      created, created + LINK_LIFETIME_SECONDS).run();
    const origin = new URL(request.url).origin;
    return json({ ok: true, linkId: id, deviceCode, userCode, verificationUri: `${origin}/link`, verificationUriComplete: `${origin}/link?code=${userCode}`,
      expiresAt: created + LINK_LIFETIME_SECONDS, intervalSeconds: 3 }, 201);
  }

  if (path === '/api/grevos/link/status' && method === 'POST') {
    const input = await body(request);
    const linkId = clean(input.linkId, 40);
    const deviceCode = clean(input.deviceCode, 100);
    if (!UUID_RE.test(linkId) || !deviceCode) return json({ ok: false, message: 'The link request is invalid.' }, 400);
    const db = primary(env);
    const row = await db.prepare(`SELECT * FROM grevos_link_requests WHERE id=? AND device_code_hash=?`)
      .bind(linkId, await sha256(deviceCode)).first<LinkRow>();
    if (!row) return json({ ok: false, status: 'unknown', message: 'The link request was not found.' }, 404);
    if (row.denied_at) return json({ ok: true, status: 'denied' });
    if (!row.approved_user_id) return json({ ok: true, status: row.expires_at <= now() ? 'expired' : 'pending', expiresAt: row.expires_at });
    if (row.token_issued_at || !row.device_id) return json({ ok: true, status: 'used' });

    // Approved: hand the screen its token, once.
    const token = randomSecret();
    await db.batch([
      db.prepare(`UPDATE grevos_devices SET token_hash=? WHERE id=?`).bind(await sha256(token), row.device_id),
      db.prepare(`UPDATE grevos_link_requests SET token_issued_at=? WHERE id=?`).bind(now(), row.id),
    ]);
    const account = await db.prepare(`SELECT username,display_name FROM users WHERE id=?`).bind(row.approved_user_id)
      .first<{ username: string; display_name: string }>();
    return json({ ok: true, status: 'approved', deviceToken: token, deviceId: row.device_id,
      account: { username: account?.username ?? '', displayName: account?.display_name ?? '' } });
  }

  if (path === '/api/grevos/device' || path.startsWith('/api/grevos/device/')) {
    const device = await deviceFromToken(request, env);
    if (!device) return json({ ok: false, message: 'This screen is not linked to grev.dad.' }, 401);
    const db = primary(env);

    if (path === '/api/grevos/device' && method === 'GET') {
      return json({ ok: true, device: deviceJson(device), account: { username: device.username, displayName: device.display_name } });
    }
    if (path === '/api/grevos/device/inbox' && method === 'GET') {
      const items = await db.prepare(`SELECT id,kind,payload,created_at FROM grevos_inbox WHERE device_id=? AND delivered_at IS NULL ORDER BY created_at,rowid LIMIT 50`)
        .bind(device.id).all<{ id: string; kind: string; payload: string; created_at: number }>();
      return json({ ok: true, items: items.results.map(i => ({ id: i.id, kind: i.kind, sentAt: i.created_at, ...safeParse(i.payload) })) });
    }
    if (path === '/api/grevos/device/inbox/ack' && method === 'POST') {
      const input = await body(request);
      for (const id of Array.isArray(input.ids) ? input.ids.slice(0, 50) : []) {
        if (typeof id === 'string' && UUID_RE.test(id)) {
          await db.prepare(`UPDATE grevos_inbox SET delivered_at=? WHERE id=? AND device_id=?`).bind(now(), id, device.id).run();
        }
      }
      return json({ ok: true });
    }
    if (path === '/api/grevos/device/lists' && method === 'POST') {
      const lists = JSON.stringify(readLists((await body(request)).lists));
      if (lists.length > 500_000) return json({ ok: false, message: 'Those lists are too long.' }, 413);
      await db.prepare(`UPDATE grevos_devices SET lists=? WHERE id=?`).bind(lists, device.id).run();
      return json({ ok: true });
    }
    if (path === '/api/grevos/device/unlink' && method === 'POST') {
      await db.prepare(`UPDATE grevos_devices SET revoked_at=?, token_hash=NULL, lists=NULL WHERE id=?`).bind(now(), device.id).run();
      return json({ ok: true });
    }
    return json({ ok: false, message: 'Not found.' }, 404);
  }

  // ---- website side -----------------------------------------------------------------------------
  const user = await sessionUser(request, env);
  if (!user) return json({ ok: false, message: 'Please log in.' }, 401);
  if (method !== 'GET' && !sameOrigin(request)) return json({ ok: false, message: 'Cross-site request refused.' }, 403);
  const db = primary(env);

  const codeMatch = path.match(/^\/api\/grevos\/link\/code\/([A-Za-z0-9-]{8,9})(\/approve|\/deny)?$/);
  if (codeMatch) {
    const code = codeMatch[1] ?? '';
    if (!CODE_RE.test(code)) return json({ ok: false, message: 'That code is not right. It looks like ABCD-2345.' }, 400);
    const row = await db.prepare(`SELECT * FROM grevos_link_requests WHERE user_code=?`).bind(normaliseCode(code)).first<LinkRow>();
    if (!row) return json({ ok: false, message: 'That code was not found. Check the code on the screen.' }, 404);
    if (row.expires_at <= now()) return json({ ok: false, message: 'That code has expired. Start linking again on the screen.' }, 410);
    if (row.denied_at || row.approved_user_id) return json({ ok: false, message: 'That code has already been used.' }, 409);

    if (!codeMatch[2] && method === 'GET') {
      return json({ ok: true, request: { deviceName: row.device_name, household: row.household, expiresAt: row.expires_at } });
    }
    if (codeMatch[2] === '/deny' && method === 'POST') {
      await db.prepare(`UPDATE grevos_link_requests SET denied_at=? WHERE id=?`).bind(now(), row.id).run();
      return json({ ok: true });
    }
    if (codeMatch[2] === '/approve' && method === 'POST') {
      const count = await db.prepare(`SELECT COUNT(*) AS n FROM grevos_devices WHERE user_id=? AND revoked_at IS NULL`).bind(user.id).first<{ n: number }>();
      if ((count?.n ?? 0) >= MAX_DEVICES_PER_USER) return json({ ok: false, message: `You can link up to ${MAX_DEVICES_PER_USER} screens. Remove one first.` }, 409);
      const deviceId = crypto.randomUUID();
      const current = now();
      await db.batch([
        db.prepare(`INSERT INTO grevos_devices(id,user_id,name,household,created_at) VALUES(?,?,?,?,?)`)
          .bind(deviceId, user.id, row.device_name, row.household, current),
        db.prepare(`UPDATE grevos_link_requests SET approved_user_id=?, approved_at=?, device_id=? WHERE id=? AND approved_user_id IS NULL`)
          .bind(user.id, current, deviceId, row.id),
      ]);
      return json({ ok: true, device: { id: deviceId, name: row.device_name, household: row.household } });
    }
    return json({ ok: false, message: 'Method not allowed.' }, 405);
  }

  if (path === '/api/grevos/devices' && method === 'GET') {
    const rows = await db.prepare(`SELECT id,user_id,name,household,version,created_at,last_seen_at FROM grevos_devices WHERE user_id=? AND revoked_at IS NULL ORDER BY created_at`)
      .bind(user.id).all<DeviceRow>();
    return json({ ok: true, devices: rows.results.map(deviceJson) });
  }

  const listsOf = path.match(/^\/api\/grevos\/devices\/([0-9a-f-]{36})\/lists$/i);
  if (listsOf && method === 'GET') {
    // The changes first: one the screen collects in between is then in the lists too, and does nothing twice.
    const changes = await db.prepare(`SELECT payload FROM grevos_inbox WHERE device_id=? AND kind='list' AND delivered_at IS NULL ORDER BY created_at,rowid`)
      .bind(listsOf[1]).all<{ payload: string }>();
    const row = await db.prepare(`SELECT lists FROM grevos_devices WHERE id=? AND user_id=? AND revoked_at IS NULL`)
      .bind(listsOf[1], user.id).first<{ lists: string | null }>();
    if (!row) return json({ ok: false, message: 'That screen was not found.' }, 404);
    const lists = readLists(row.lists ? JSON.parse(row.lists) : []);
    return json({ ok: true, lists: withChanges(lists, changes.results.map(c => readChange(safeParse(c.payload))).filter(c => c !== null)) });
  }

  const deviceMatch = path.match(/^\/api\/grevos\/devices\/([0-9a-f-]{36})\/(remove|send)$/i);
  if (deviceMatch && method === 'POST') {
    const device = await db.prepare(`SELECT id,user_id,name,household,version,created_at,last_seen_at FROM grevos_devices WHERE id=? AND user_id=? AND revoked_at IS NULL`)
      .bind(deviceMatch[1], user.id).first<DeviceRow>();
    if (!device) return json({ ok: false, message: 'That screen was not found.' }, 404);
    if (deviceMatch[2] === 'remove') {
      await db.prepare(`UPDATE grevos_devices SET revoked_at=?, token_hash=NULL, lists=NULL WHERE id=?`).bind(now(), device.id).run();
      return json({ ok: true });
    }
    const input = await body(request);
    const kind = input.kind;
    if (kind !== 'video' && kind !== 'list') return json({ ok: false, message: 'Only YouTube videos and list changes can be sent.' }, 400);
    const change = kind === 'list' ? readChange(input) : null;
    if (kind === 'list' && !change) return json({ ok: false, message: 'That list change is not right.' }, 400);
    const link = clean(input.link, 300);
    if (kind === 'video' && !YOUTUBE_RE.test(link)) return json({ ok: false, message: 'That is not a YouTube link. Copy the address of the video and try again.' }, 400);
    const pending = await db.prepare(`SELECT COUNT(*) AS n FROM grevos_inbox WHERE device_id=? AND kind=? AND delivered_at IS NULL`).bind(device.id, kind).first<{ n: number }>();
    if ((pending?.n ?? 0) >= MAX_PENDING[kind]) return json({ ok: false, message: 'That screen has not collected what was sent to it yet. Is it switched on?' }, 429);
    await db.prepare(`INSERT INTO grevos_inbox(id,device_id,kind,payload,sent_by,created_at) VALUES(?,?,?,?,?,?)`)
      .bind(crypto.randomUUID(), device.id, kind, JSON.stringify(change ?? { link, from: user.displayName }), user.id, now()).run();
    if (change) return json({ ok: true });
    return json({ ok: true, message: `Sent to ${device.name}. It appears in the YouTube Kitchen within a minute.` });
  }

  return json({ ok: false, message: 'Not found.' }, 404);
}

function safeParse(text: string): Record<string, unknown> {
  try { const v: unknown = JSON.parse(text); return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}; }
  catch { return {}; }
}
