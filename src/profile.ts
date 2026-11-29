// Profile tiles: the grid contract shared by the website (public/app/tiles.js) and Grev Home
// (ProfileTileGrid.cs), validation of incoming tiles, and reading and saving a member's tiles.
import type { D1Database, D1Statement } from './shared/d1-types';
import { dataUrlByteLength, validImageDataUrl, MAX_PROFILE_MEDIA_BYTES } from './shared/image-data-url';
import { widgetFromInput, widgetFromRow, type ProfileWidget, type WidgetConfig } from './profile-widgets';

type ProfileTileType = 'text' | 'link' | 'media' | 'stat';
type ProfileBackgroundType = 'solid' | 'gradient' | 'media';
type ProfileMediaFit = 'cover' | 'contain' | 'stretch';
type ProfileMediaOverlay = 'none' | 'dark' | 'light';
type ProfileFont = 'system' | 'display' | 'mono' | 'serif' | 'rounded';

type ProfileTile = {
  tileId: string;
  tileType: ProfileTileType;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string | null;
  body: string | null;
  linkLabel: string | null;
  linkUrl: string | null;
  statValue: string | null;
  backgroundType: ProfileBackgroundType;
  backgroundPrimary: string;
  backgroundSecondary: string;
  backgroundAngle: number;
  backgroundMedia: string | null;
  mediaFit: ProfileMediaFit;
  mediaOverlay: ProfileMediaOverlay;
  textColour: string;
  borderColour: string;
  fontFamily: ProfileFont;
  // A live widget (recent games, best friends...) drawn in this tile; null for a plain tile.
  widget: ProfileWidget | null;
  widgetConfig: WidgetConfig;
};

type TileRow = {
  tile_id: string;
  tile_type: ProfileTileType;
  grid_x: number;
  grid_y: number;
  tile_width: number;
  tile_height: number;
  title: string | null;
  body: string | null;
  link_label: string | null;
  link_url: string | null;
  stat_value: string | null;
  background_type: ProfileBackgroundType;
  background_primary: string;
  background_secondary: string;
  background_angle: number;
  background_media: string | null;
  media_fit: ProfileMediaFit;
  media_overlay: ProfileMediaOverlay;
  text_colour: string;
  border_colour: string;
  font_family: ProfileFont;
  widget: string | null;
  widget_config: string | null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEX_COLOUR = /^#[0-9a-f]{6}$/i;
// Exported so scripts/verify-profile-tile-contract.mjs can assert against the real numbers
// instead of a copy of them - and so the same constants are visible to anything else that needs
// this profile's tile grid contract (this is also the source of truth ProfileTileGrid.cs in
// Grev Home is meant to mirror; see that file's doc comment).
export const MAX_TILES = 40;
export const GRID_COLUMNS = 8;
export const MAX_TILE_WIDTH = 6;
export const MAX_GRID_Y = 199;
export const MAX_TILE_HEIGHT = 4;
const VALID_TILE_TYPES = new Set<ProfileTileType>(['text', 'link', 'media', 'stat']);
const VALID_BACKGROUND_TYPES = new Set<ProfileBackgroundType>(['solid', 'gradient', 'media']);
const VALID_MEDIA_FITS = new Set<ProfileMediaFit>(['cover', 'contain', 'stretch']);
const VALID_MEDIA_OVERLAYS = new Set<ProfileMediaOverlay>(['none', 'dark', 'light']);
const VALID_FONTS = new Set<ProfileFont>(['system', 'display', 'mono', 'serif', 'rounded']);

function cleanText(value: unknown, maximum: number): string | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length <= maximum ? trimmed : undefined;
}

function validUrl(value: string | null): boolean {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function optionalMedia(value: unknown): string | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !validImageDataUrl(value)) return undefined;
  return value;
}

export function validPlacement(tile: ProfileTile): boolean {
  return Number.isInteger(tile.x) && Number.isInteger(tile.y) && Number.isInteger(tile.width) && Number.isInteger(tile.height)
    && tile.x >= 0 && tile.y >= 0 && tile.y <= MAX_GRID_Y
    && tile.width >= 1 && tile.width <= MAX_TILE_WIDTH
    && tile.height >= 1 && tile.height <= 4
    && tile.x + tile.width <= GRID_COLUMNS
    && tile.y + tile.height <= MAX_GRID_Y + 1;
}

export function overlaps(a: ProfileTile, b: ProfileTile): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export function tileFromInput(value: unknown): ProfileTile | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const tileId = String(input.tileId ?? '').trim();
  const tileType = String(input.tileType ?? '') as ProfileTileType;
  const title = cleanText(input.title, 80);
  const body = cleanText(input.body, 2000);
  const linkLabel = cleanText(input.linkLabel, 80);
  const linkUrl = cleanText(input.linkUrl, 500);
  const statValue = cleanText(input.statValue, 80);
  const backgroundType = String(input.backgroundType ?? 'solid') as ProfileBackgroundType;
  const backgroundPrimary = String(input.backgroundPrimary ?? '#11161d').toLowerCase();
  const backgroundSecondary = String(input.backgroundSecondary ?? '#3157c9').toLowerCase();
  const backgroundAngle = Number(input.backgroundAngle ?? 135);
  const backgroundMedia = optionalMedia(input.backgroundMedia);
  const mediaFit = String(input.mediaFit ?? 'cover') as ProfileMediaFit;
  const mediaOverlay = String(input.mediaOverlay ?? 'dark') as ProfileMediaOverlay;
  const textColour = String(input.textColour ?? '#f4f7fb').toLowerCase();
  const borderColour = String(input.borderColour ?? '#394657').toLowerCase();
  const fontFamily = String(input.fontFamily ?? 'system') as ProfileFont;

  if (!UUID_RE.test(tileId) || !VALID_TILE_TYPES.has(tileType)) return null;
  if (title === undefined || body === undefined || linkLabel === undefined || linkUrl === undefined || statValue === undefined) return null;
  if (!VALID_BACKGROUND_TYPES.has(backgroundType) || !VALID_MEDIA_FITS.has(mediaFit) || !VALID_MEDIA_OVERLAYS.has(mediaOverlay) || !VALID_FONTS.has(fontFamily)) return null;
  if (!HEX_COLOUR.test(backgroundPrimary) || !HEX_COLOUR.test(backgroundSecondary) || !HEX_COLOUR.test(textColour) || !HEX_COLOUR.test(borderColour)) return null;
  if (!Number.isInteger(backgroundAngle) || backgroundAngle < 0 || backgroundAngle > 360 || backgroundMedia === undefined) return null;
  if (backgroundType === 'media' && !backgroundMedia) return null;
  if (tileType === 'link' && (!linkUrl || !validUrl(linkUrl))) return null;
  if (tileType === 'media' && !backgroundMedia) return null;
  if (tileType === 'stat' && !statValue) return null;
  const widget = widgetFromInput(input.widget, input.widgetConfig);
  if (!widget || (widget.widget && tileType !== 'text')) return null;

  const tile: ProfileTile = {
    tileId,
    tileType,
    x: Number(input.x),
    y: Number(input.y),
    width: Number(input.width),
    height: Number(input.height),
    title,
    body,
    linkLabel,
    linkUrl,
    statValue,
    backgroundType,
    backgroundPrimary,
    backgroundSecondary,
    backgroundAngle,
    backgroundMedia,
    mediaFit,
    mediaOverlay,
    textColour,
    borderColour,
    fontFamily,
    widget: widget.widget,
    widgetConfig: widget.widgetConfig
  };
  return validPlacement(tile) ? tile : null;
}

function tileFromRow(row: TileRow): ProfileTile {
  return {
    tileId: row.tile_id,
    tileType: row.tile_type,
    x: row.grid_x,
    y: row.grid_y,
    width: row.tile_width,
    height: row.tile_height,
    title: row.title,
    body: row.body,
    linkLabel: row.link_label,
    linkUrl: row.link_url,
    statValue: row.stat_value,
    backgroundType: row.background_type,
    backgroundPrimary: row.background_primary,
    backgroundSecondary: row.background_secondary,
    backgroundAngle: row.background_angle,
    backgroundMedia: row.background_media,
    mediaFit: row.media_fit,
    mediaOverlay: row.media_overlay,
    textColour: row.text_colour,
    borderColour: row.border_colour,
    fontFamily: row.font_family,
    ...widgetFromRow(row.widget, row.widget_config)
  };
}

// Only DB is needed, so callers (e.g. grev-home-sync.ts's GrevHomeSyncEnv) don't have to carry an
// ASSETS binding purely to satisfy ProfileEnv's type.
type ProfileTileSyncEnv = { DB: D1Database };

export async function getProfileTilesForSync(
  env: ProfileTileSyncEnv, userId: string
): Promise<{ tiles: ProfileTile[]; updatedAt: number }> {
  const rows = await env.DB.prepare(`
    SELECT tile_id,tile_type,grid_x,grid_y,tile_width,tile_height,title,body,
      link_label,link_url,stat_value,background_type,background_primary,
      background_secondary,background_angle,background_media,media_fit,media_overlay,
      text_colour,border_colour,font_family,widget,widget_config,updated_at
    FROM user_profile_tiles
    WHERE user_id=?
    ORDER BY grid_y,grid_x,position
  `).bind(userId).all<TileRow & { updated_at: number }>();
  const updatedAt = rows.results.reduce((max, row) => Math.max(max, row.updated_at), 0);
  return { tiles: rows.results.map(tileFromRow), updatedAt };
}

export async function saveProfileTilesForSync(
  env: ProfileTileSyncEnv, userId: string, rawTiles: unknown
): Promise<{ ok: true; tiles: ProfileTile[]; updatedAt: number } | { ok: false; message: string }> {
  if (!Array.isArray(rawTiles) || rawTiles.length > MAX_TILES) {
    return { ok: false, message: `A profile can have up to ${MAX_TILES} tiles.` };
  }

  // Grev Home builds from before widget tiles send no `widget` key at all (current builds send
  // `widget: null` for a plain tile). Without this, an older install saving its layout would turn
  // every widget tile back into a plain text tile on both sides.
  const stored = await env.DB.prepare(`SELECT tile_id,widget,widget_config FROM user_profile_tiles WHERE user_id=? AND widget IS NOT NULL`)
    .bind(userId).all<{ tile_id: string; widget: string; widget_config: string | null }>();
  const storedWidgets = new Map(stored.results.map(row => [row.tile_id, widgetFromRow(row.widget, row.widget_config)]));

  const tiles: ProfileTile[] = [];
  const seen = new Set<string>();
  let totalMediaBytes = 0;
  for (const rawTile of rawTiles) {
    let tile = tileFromInput(rawTile);
    if (!tile || seen.has(tile.tileId)) return { ok: false, message: 'The profile contains an invalid or duplicate tile.' };
    const keptWidget = storedWidgets.get(tile.tileId);
    if (keptWidget?.widget && tile.tileType === 'text' && !Object.hasOwn(rawTile as object, 'widget')) {
      tile = { ...tile, ...keptWidget };
    }
    if (tiles.some(existing => overlaps(existing, tile!))) return { ok: false, message: 'Profile tiles cannot overlap.' };
    if (tile.backgroundMedia) totalMediaBytes += dataUrlByteLength(tile.backgroundMedia);
    if (totalMediaBytes > MAX_PROFILE_MEDIA_BYTES) {
      return { ok: false, message: 'Profile tile media may use up to 8 MB in total.' };
    }
    seen.add(tile.tileId);
    tiles.push(tile);
  }

  const updatedAt = Math.floor(Date.now() / 1000);
  const statements: D1Statement[] = [env.DB.prepare(`DELETE FROM user_profile_tiles WHERE user_id=?`).bind(userId)];
  tiles.forEach((tile, position) => {
    statements.push(env.DB.prepare(`
      INSERT INTO user_profile_tiles(
        user_id,tile_id,tile_type,position,grid_x,grid_y,tile_width,tile_height,
        title,body,link_label,link_url,stat_value,background_type,background_primary,
        background_secondary,background_angle,background_media,media_fit,media_overlay,
        text_colour,border_colour,font_family,widget,widget_config,updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).bind(
      userId, tile.tileId, tile.tileType, position, tile.x, tile.y, tile.width, tile.height,
      tile.title, tile.body, tile.linkLabel, tile.linkUrl, tile.statValue, tile.backgroundType,
      tile.backgroundPrimary, tile.backgroundSecondary, tile.backgroundAngle, tile.backgroundMedia,
      tile.mediaFit, tile.mediaOverlay, tile.textColour, tile.borderColour, tile.fontFamily,
      tile.widget, JSON.stringify(tile.widgetConfig), updatedAt
    ));
  });
  await env.DB.batch(statements);
  return { ok: true, tiles, updatedAt };
}
