// "Play together" invites. grev.dad is the meeting point, not the game server: it passes an invite
// to a friend's console and, once accepted, passes back the host's join details. The consoles then
// connect to each other through the emulator's own network.
//
//   pending -> accepted (guest) -> ready (host posts join details)
//   pending/accepted/ready -> cancelled (host) or declined (guest)
import { getDeviceContext, type GrevHomeEnv } from './grev-home';
import { canMessage } from './grev-home-messages';

const PREFIX = '/api/grev-home/play/invites';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
/** How long a friend has to answer, and how long each later step may take. */
export const PENDING_SECONDS = 600;
export const STEP_SECONDS = 300;
const MAX_INVITES_PER_MINUTE = 6;

type Db = Pick<GrevHomeEnv['DB'], 'prepare' | 'batch'>;
type Row = {
  id:string; host_user_id:string; guest_user_id:string; system:string; platform:string; game_title:string;
  game_key:string; core:string; core_key:string; emulator_version:string; status:string; join_json:string|null;
  created_at:number; expires_at:number; host_name:string; guest_name:string;
};

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { 'Content-Type':'application/json', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff' }
});
const fail = (message: string, status: number) => json({ ok:false, message }, status);

/**
 * Join details per system. Only known relays and fixed-format session codes are stored, so a friend
 * can never make the other console connect to an address of their choosing.
 */
export function cleanJoin(system: string, value: unknown): Record<string,string> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string,unknown>;
  if (system !== 'retroarch') return null;
  const relay = String(input.relay ?? ''), session = String(input.session ?? '');
  if (!['nyc','madrid','saopaulo','singapore'].includes(relay) || !/^[A-Za-z0-9+/]{16}$/.test(session)) return null;
  return { relay, session };
}

export async function handleGrevHomePlay(request: Request, env: GrevHomeEnv): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  if (path !== PREFIX && !path.startsWith(`${PREFIX}/`)) return null;
  const context = await getDeviceContext(request, env);
  if (!context) return fail('Link authentication required.', 401);
  // The primary copy: the two consoles must see each other's steps straight away.
  return playRoute(request, env.DB.withSession('first-primary'), context.user.id, path.slice(PREFIX.length));
}

/** sub is '' for the list, '/{id}' for one invite, or '/{id}/{accept|decline|cancel|ready}'. */
export async function playRoute(request: Request, db: Db, actor: string, sub: string,
  now = Math.floor(Date.now() / 1000)): Promise<Response> {
  const origin = request.headers.get('Origin');
  if (request.method !== 'GET' && origin && origin !== new URL(request.url).origin) return fail('Origin rejected.', 403);

  if (sub === '' && request.method === 'GET') {
    const rows = await db.prepare(`${SELECT} WHERE (i.host_user_id=? OR i.guest_user_id=?) AND i.expires_at>?
      AND i.status IN ('pending','accepted','ready') ORDER BY i.created_at DESC LIMIT 20`).bind(actor, actor, now).all<Row>();
    const invites = [];
    // Unfriending or blocking hides an invite at once.
    for (const row of rows.results) if (await canMessage(db, actor, otherOf(row, actor))) invites.push(payload(row, actor));
    return json({ ok:true, invites });
  }
  if (sub === '' && request.method === 'POST') return createInvite(request, db, actor, now);

  const match = sub.match(/^\/([0-9a-f-]{36})(?:\/(accept|decline|cancel|ready))?$/i);
  if (!match) return fail('Unknown play route.', 404);
  const id = match[1]!.toLowerCase(), action = match[2];
  const row = await find(db, id);
  // Someone else's invite looks exactly like one that doesn't exist.
  if (!row || (row.host_user_id !== actor && row.guest_user_id !== actor)) return fail('That invite no longer exists.', 404);
  if (!action) return request.method === 'GET' ? json({ ok:true, invite:payload(row, actor, now) }) : fail('Method not allowed.', 405);
  if (request.method !== 'POST') return fail('Method not allowed.', 405);

  const isHost = row.host_user_id === actor;
  if ((action === 'accept' || action === 'decline') === isHost) return fail('Only the other player can do that.', 403);
  if (action === 'decline' || action === 'cancel') {
    await db.prepare(`UPDATE grev_home_play_invites SET status=?,join_json=NULL,updated_at=? WHERE id=?
      AND status IN ('pending','accepted','ready')`).bind(action === 'decline' ? 'declined' : 'cancelled', now, id).run();
    return json({ ok:true, invite:payload((await find(db, id))!, actor, now) });
  }

  if (!await canMessage(db, actor, otherOf(row, actor))) return fail('You can only play with active, unblocked friends.', 403);
  let join: Record<string,string> | null = null;
  if (action === 'ready') {
    join = cleanJoin(row.system, (await body(request))?.join);
    if (!join) return fail('Those join details are not valid.', 400);
  }
  // The status check is part of the write, so two presses (or an expiry) can't both win.
  const [from, to] = action === 'accept' ? ['pending','accepted'] : ['accepted','ready'];
  const changed = await db.prepare(`UPDATE grev_home_play_invites SET status=?,join_json=?,updated_at=?,expires_at=?
    WHERE id=? AND status=? AND expires_at>? RETURNING id`)
    .bind(to, join ? JSON.stringify(join) : null, now, now + STEP_SECONDS, id, from, now).first();
  if (!changed) return fail('That invite has ended. Send a new one.', 409);
  return json({ ok:true, invite:payload((await find(db, id))!, actor, now) });
}

async function createInvite(request: Request, db: Db, actor: string, now: number): Promise<Response> {
  const input = await body(request);
  if (!input) return fail('A valid JSON request body is required.', 400);
  const text = (key: string) => typeof input[key] === 'string' ? (input[key] as string).trim() : '';
  const id = text('inviteId').toLowerCase(), guest = text('userId').toLowerCase();
  const title = text('gameTitle').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120);
  if (!UUID.test(id) || !title || !SHA256.test(text('gameKey')) || !SHA256.test(text('coreKey')) ||
      !TOKEN.test(text('platform')) || !TOKEN.test(text('core')) || !TOKEN.test(text('emulatorVersion')))
    return fail('That invite is not complete.', 400);
  if (text('system') !== 'retroarch') return fail('That kind of online play is not available yet.', 400);
  if (!await canMessage(db, actor, guest)) return fail('You can only invite active, unblocked friends.', 403);
  const recent = await db.prepare('SELECT COUNT(*) count FROM grev_home_play_invites WHERE host_user_id=? AND created_at>?')
    .bind(actor, now - 60).first<{count:number}>();
  if ((recent?.count ?? 0) >= MAX_INVITES_PER_MINUTE) return fail('Please wait a moment before sending another invite.', 429);

  await db.batch([
    // Old invites are of no use to anyone, and nobody can host two games at once.
    db.prepare('DELETE FROM grev_home_play_invites WHERE host_user_id=? AND expires_at<?').bind(actor, now - 86400),
    db.prepare(`UPDATE grev_home_play_invites SET status='cancelled',join_json=NULL,updated_at=? WHERE host_user_id=?
      AND id<>? AND status IN ('pending','accepted','ready')`).bind(now, actor, id),
    db.prepare(`INSERT OR IGNORE INTO grev_home_play_invites(id,host_user_id,guest_user_id,system,platform,game_title,
      game_key,core,core_key,emulator_version,status,created_at,updated_at,expires_at)
      VALUES(?,?,?,'retroarch',?,?,?,?,?,?,'pending',?,?,?)`)
      .bind(id, actor, guest, text('platform'), title, text('gameKey'), text('core'), text('coreKey'),
        text('emulatorVersion'), now, now, now + PENDING_SECONDS)
  ]);
  const row = await find(db, id);
  // A repeat of the same request is fine; somebody else's ID, or a changed invite, is not.
  if (!row || row.host_user_id !== actor || row.guest_user_id !== guest || row.game_key !== text('gameKey'))
    return fail('Invite ID already used.', 409);
  return json({ ok:true, invite:payload(row, actor, now) }, 201);
}

const SELECT = `SELECT i.*,h.display_name host_name,g.display_name guest_name FROM grev_home_play_invites i
  JOIN users h ON h.id=i.host_user_id JOIN users g ON g.id=i.guest_user_id`;

const find = (db: Db, id: string) => db.prepare(`${SELECT} WHERE i.id=?`).bind(id).first<Row>();
const otherOf = (row: Row, actor: string) => row.host_user_id === actor ? row.guest_user_id : row.host_user_id;

function payload(row: Row, actor: string, now = 0) {
  const isHost = row.host_user_id === actor;
  const live = ['pending','accepted','ready'].includes(row.status);
  return {
    id:row.id, role:isHost ? 'host' : 'guest',
    friendUserId:isHost ? row.guest_user_id : row.host_user_id,
    friendName:isHost ? row.guest_name : row.host_name,
    system:row.system, platform:row.platform, gameTitle:row.game_title, gameKey:row.game_key,
    core:row.core, coreKey:row.core_key, emulatorVersion:row.emulator_version,
    status:live && row.expires_at <= now ? 'expired' : row.status,
    join:row.status === 'ready' && row.expires_at > now && row.join_json ? JSON.parse(row.join_json) : null,
    createdAt:row.created_at, expiresAt:row.expires_at
  };
}

async function body(request: Request): Promise<Record<string,unknown> | null> {
  if (!(request.headers.get('Content-Type') ?? '').includes('application/json')) return null;
  const raw = await request.text();
  if (raw.length > 4000) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch { return null; }
}
