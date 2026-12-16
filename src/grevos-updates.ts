// GrevOS update feed: GET /api/grevos/latest tells GrevOS devices which release is newest and where its
// package bundle is. The bundle itself is downloaded from the Grev-Home GitHub release (devices accept no
// other address) and checked against the SHA-256 given here. Public: devices don't sign in to ask.
import { json } from './shared/http-security';

const REPO = 'Grevyo/Grev-Home';
const PACKAGES = 'grevos-packages.tar.gz';
// The Grevbian installer image. Releases before 0.2.7 called it GrevOS-installer-amd64.iso.
const INSTALLERS = ['Grevbian-installer-amd64.iso', 'GrevOS-installer-amd64.iso'];
export const CACHE_SECONDS = 300;

interface ReleaseAsset { name: string; size: number; browser_download_url: string }
export interface Release { tag_name: string; published_at: string; body: string | null; html_url: string; assets: ReleaseAsset[] }

/** Cloudflare caches GitHub's answers for a few minutes, so many devices checking at once is one GitHub call. */
export const cached = (url: string, accept: string) =>
  fetch(url, { headers: { 'User-Agent': 'grev.dad', Accept: accept }, cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true } } as RequestInit);

export async function handleGrevosUpdates(request: Request): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  if (path !== '/api/grevos/latest') return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ ok: false, message: 'Method not allowed.' }, 405);

  const response = await cached(`https://api.github.com/repos/${REPO}/releases/latest`, 'application/vnd.github+json');
  if (response.status === 404) return json({ ok: false, message: 'No GrevOS release has been published yet.' }, 404);
  if (!response.ok) return json({ ok: false, message: 'Could not read the GrevOS releases. Try again later.' }, 502);
  const release = await response.json() as Release;

  const asset = (name: string) => release.assets.find(a => a.name === name);
  const packages = asset(PACKAGES);
  const checksum = asset(`${PACKAGES}.sha256`);
  if (!packages || !checksum) return json({ ok: false, message: 'The newest GrevOS release has no update bundle.' }, 404);

  const sumResponse = await cached(checksum.browser_download_url, 'text/plain');
  const sha256 = sumResponse.ok ? (await sumResponse.text()).trim().split(/\s+/)[0]?.toLowerCase() ?? '' : '';
  if (!/^[0-9a-f]{64}$/.test(sha256)) return json({ ok: false, message: 'Could not read the update checksum. Try again later.' }, 502);

  const installer = INSTALLERS.map(asset).find(Boolean);
  const result = json({
    ok: true,
    version: release.tag_name.replace(/^v/, ''),
    published: release.published_at,
    notes: (release.body ?? '').slice(0, 4000),
    url: release.html_url,
    packages: { url: packages.browser_download_url, sha256, size: packages.size },
    installer: installer ? { url: installer.browser_download_url, size: installer.size } : null,
  });
  result.headers.set('Cache-Control', `public, max-age=${CACHE_SECONDS}`);
  result.headers.set('Access-Control-Allow-Origin', '*');
  return result;
}

/** Where the newest Grevbian installer image (suffix '') or its checksum ('.sha256') can be downloaded. */
export async function installerDownloadUrl(suffix: '' | '.sha256' | string): Promise<string> {
  const base = `https://github.com/${REPO}/releases/latest/download/`;
  try {
    const response = await cached(`https://api.github.com/repos/${REPO}/releases/latest`, 'application/vnd.github+json');
    if (response.ok) {
      const release = await response.json() as Release;
      const name = INSTALLERS.find(n => release.assets.some(a => a.name === n + suffix));
      if (name) return base + name + suffix;
    }
  } catch { /* fall back to the current name */ }
  return base + INSTALLERS[0] + suffix;
}
