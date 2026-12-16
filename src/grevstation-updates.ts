// Grevstation update feed: GET /api/grevstation/latest tells Grevstation PCs which release is newest, where its
// installer is and the installer's SHA-256. The installer itself is downloaded from the Grevstation GitHub release
// (PCs accept no other address). Public: PCs don't sign in to ask. If this fails, Grevstation asks GitHub itself.
import { json } from './shared/http-security';
import { CACHE_SECONDS, cached, type Release } from './grevos-updates';

const REPO = 'Grevyo/Grevstation';
const INSTALLER = 'GrevstationSetup.exe';
const CHECKSUM = 'GrevstationSetup.sha256.txt';

export async function handleGrevstationUpdates(request: Request): Promise<Response | null> {
  if (new URL(request.url).pathname !== '/api/grevstation/latest') return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ ok: false, message: 'Method not allowed.' }, 405);

  const response = await cached(`https://api.github.com/repos/${REPO}/releases/latest`, 'application/vnd.github+json');
  if (response.status === 404) return json({ ok: false, message: 'No Grevstation release has been published yet.' }, 404);
  if (!response.ok) return json({ ok: false, message: 'Could not read the Grevstation releases. Try again later.' }, 502);
  const release = await response.json() as Release;

  const installer = release.assets.find(a => a.name === INSTALLER);
  const checksum = release.assets.find(a => a.name === CHECKSUM);
  if (!installer || !checksum) return json({ ok: false, message: 'The newest Grevstation release has no installer.' }, 404);

  const sumResponse = await cached(checksum.browser_download_url, 'text/plain');
  const sha256 = sumResponse.ok ? (await sumResponse.text()).match(/\b[0-9a-f]{64}\b/i)?.[0].toLowerCase() : undefined;
  if (!sha256) return json({ ok: false, message: 'Could not read the update checksum. Try again later.' }, 502);

  const result = json({
    ok: true,
    version: release.tag_name.replace(/^v/, ''),
    published: release.published_at,
    notes: (release.body ?? '').slice(0, 4000),
    url: release.html_url,
    installer: { url: installer.browser_download_url, sha256, size: installer.size },
  });
  result.headers.set('Cache-Control', `public, max-age=${CACHE_SECONDS}`);
  return result;
}
