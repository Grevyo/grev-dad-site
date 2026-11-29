// The one identity a person has on grev.dad and in Grev Home: display name, headline, bio,
// profile photo and banner. Stored in users.display_name, user_profiles and user_profile_media,
// so editing in either place edits the same record. Grev Home's public card
// (grev_home_public_cards) keeps only its display options (frame, photo shape, which stats show)
// and reads identity through here.

import { dataUrlByteLength, validImageDataUrl, MAX_PROFILE_MEDIA_BYTES } from './shared/image-data-url';

type Statement = {
  bind(...values: unknown[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
};
export type IdentityDatabase = {
  prepare(query: string): Statement;
  batch(statements: Statement[]): Promise<unknown[]>;
};

export type CanonicalIdentity = {
  headline: string | null;
  bio: string | null;
  avatarMedia: string | null;
  coverMedia: string | null;
};

export type IdentityPatch = Partial<CanonicalIdentity & { displayName: string }>;

// The same limits as Grev Home's profile editor.
export const MAX_DISPLAY_NAME_LENGTH = 50;
export const MAX_HEADLINE_LENGTH = 60;
export const MAX_BIO_LENGTH = 800;
const MAX_BATCH = 90;

const EMPTY: CanonicalIdentity = { headline: null, bio: null, avatarMedia: null, coverMedia: null };

/** Each user's identity, by user id. Users with nothing set get empty fields. */
export async function readCanonicalIdentities(db: IdentityDatabase, userIds: string[]): Promise<Map<string, CanonicalIdentity>> {
  const result = new Map<string, CanonicalIdentity>();
  const unique = [...new Set(userIds.filter(Boolean))];
  for (let offset = 0; offset < unique.length; offset += MAX_BATCH) {
    const ids = unique.slice(offset, offset + MAX_BATCH);
    const marks = ids.map(() => '?').join(',');
    const [profiles, media] = await Promise.all([
      db.prepare(`SELECT user_id,headline,bio FROM user_profiles WHERE user_id IN (${marks})`)
        .bind(...ids).all<{ user_id: string; headline: string | null; bio: string | null }>(),
      db.prepare(`SELECT user_id,media_slot,media_data FROM user_profile_media WHERE user_id IN (${marks})`)
        .bind(...ids).all<{ user_id: string; media_slot: 'avatar' | 'cover'; media_data: string }>()
    ]);
    for (const id of ids) result.set(id, { ...EMPTY });
    for (const row of profiles.results) Object.assign(result.get(row.user_id)!, { headline: row.headline, bio: row.bio });
    for (const row of media.results) result.get(row.user_id)![row.media_slot === 'avatar' ? 'avatarMedia' : 'coverMedia'] = row.media_data;
  }
  return result;
}

export async function readCanonicalIdentity(db: IdentityDatabase, userId: string): Promise<CanonicalIdentity> {
  return (await readCanonicalIdentities(db, [userId])).get(userId) ?? { ...EMPTY };
}

function cleanOptional(value: unknown, maximum: number): string | null | undefined {
  if (value === null || value === '') return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length <= maximum ? trimmed : undefined;
}

/**
 * Validates a partial identity update. Only keys present in the input are returned, so a client
 * that only edits its bio never clears an avatar it did not send. Returns an error message for
 * invalid input.
 */
export function identityPatchFromInput(input: Record<string, unknown>): IdentityPatch | string {
  const patch: IdentityPatch = {};
  if ('displayName' in input) {
    const name = typeof input.displayName === 'string' ? input.displayName.trim() : '';
    if (name.length < 1 || name.length > MAX_DISPLAY_NAME_LENGTH) return `Display names must be 1 to ${MAX_DISPLAY_NAME_LENGTH} characters.`;
    patch.displayName = name;
  }
  const texts: [keyof CanonicalIdentity, number, string][] = [
    ['headline', MAX_HEADLINE_LENGTH, `Headlines can be up to ${MAX_HEADLINE_LENGTH} characters.`],
    ['bio', MAX_BIO_LENGTH, `About can be up to ${MAX_BIO_LENGTH} characters.`]
  ];
  for (const [key, maximum, message] of texts) {
    if (!(key in input)) continue;
    const value = cleanOptional(input[key], maximum);
    if (value === undefined) return message;
    (patch as Record<string, unknown>)[key] = value;
  }
  for (const key of ['avatarMedia', 'coverMedia'] as const) {
    if (!(key in input)) continue;
    const value = input[key];
    if (value === null || value === '') { patch[key] = null; continue; }
    if (typeof value !== 'string' || !validImageDataUrl(value)) return 'Choose a valid PNG, JPEG, GIF or WebP image under 1.4 MB.';
    patch[key] = value;
  }
  return patch;
}

/** Writes a validated patch. Returns an error message when it would exceed the 8 MB media budget. */
export async function writeCanonicalIdentity(db: IdentityDatabase, userId: string, patch: IdentityPatch, source: string): Promise<string | null> {
  const now = Math.floor(Date.now() / 1000);
  const touchesMedia = 'avatarMedia' in patch || 'coverMedia' in patch;
  if (touchesMedia) {
    const [tileMedia, current] = await Promise.all([
      db.prepare(`SELECT background_media FROM user_profile_tiles WHERE user_id=? AND background_media IS NOT NULL`)
        .bind(userId).all<{ background_media: string }>(),
      readCanonicalIdentity(db, userId)
    ]);
    const avatar = 'avatarMedia' in patch ? patch.avatarMedia : current.avatarMedia;
    const cover = 'coverMedia' in patch ? patch.coverMedia : current.coverMedia;
    const total = [avatar, cover].reduce((sum, media) => sum + (media ? dataUrlByteLength(media) : 0), 0)
      + tileMedia.results.reduce((sum, row) => sum + dataUrlByteLength(row.background_media), 0);
    if (total > MAX_PROFILE_MEDIA_BYTES) return 'Profile pictures and all profile tile media may use up to 8 MB in total.';
  }

  const statements: Statement[] = [];
  if (patch.displayName !== undefined) {
    statements.push(db.prepare(`UPDATE users SET display_name=?,updated_at=? WHERE id=?`).bind(patch.displayName, now, userId));
  }
  const columns: [keyof CanonicalIdentity, string][] = [['headline', 'headline'], ['bio', 'bio']];
  const changed = columns.filter(([key]) => key in patch);
  if (changed.length) {
    statements.push(db.prepare(`INSERT INTO user_profiles(user_id,updated_at) VALUES(?,?) ON CONFLICT(user_id) DO NOTHING`).bind(userId, now));
  }
  if (changed.length) {
    statements.push(db.prepare(`UPDATE user_profiles SET ${changed.map(([, column]) => `${column}=?`).join(',')},updated_at=? WHERE user_id=?`)
      .bind(...changed.map(([key]) => patch[key] ?? null), now, userId));
  }
  for (const [key, slot] of [['avatarMedia', 'avatar'], ['coverMedia', 'cover']] as const) {
    if (!(key in patch)) continue;
    const media = patch[key];
    statements.push(media
      ? db.prepare(`
          INSERT INTO user_profile_media(user_id,media_slot,media_data,updated_at) VALUES(?,?,?,?)
          ON CONFLICT(user_id,media_slot) DO UPDATE SET media_data=excluded.media_data,updated_at=excluded.updated_at
        `).bind(userId, slot, media, now)
      : db.prepare(`DELETE FROM user_profile_media WHERE user_id=? AND media_slot=?`).bind(userId, slot));
  }
  if (!statements.length) return null;
  statements.push(db.prepare(`
    INSERT INTO audit_events(id,actor_user_id,event_type,target_type,target_id,metadata_json,created_at)
    VALUES(?,?,?,?,?,?,?)
  `).bind(crypto.randomUUID(), userId, 'profile.identity_updated', 'user', userId,
    JSON.stringify({ source, fields: Object.keys(patch) }), now));
  await db.batch(statements);
  return null;
}
