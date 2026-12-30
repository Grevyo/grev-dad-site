// grev.dad v2: the Grevstation (formerly Grev Home) companion site. Serves the sign-in pages, the single app page for
// Home / Profile / Friends / Grevstation / Settings / Admin, the v2 API, and the few account APIs it
// keeps from the original site (sign-in, sign-up, sign-out, usernames, admin accounts).
// Grev Home's own /api/grev-home/* routes are handled before this, in worker-grev-home.ts.
import { handleAccountApi, type AccountEnv } from './account-api';
import { handleSiteApiRequest, type SiteEnv } from './site-api';
import { handleWebSocialRequest, sessionUser, type GrevHomeEnv } from './grev-home';
import { handleWebMessages } from './grev-home-messages';
import { json } from './shared/http-security';
import { handleGrevosUpdates, installerDownloadUrl } from './grevos-updates';
import { handleGrevstationUpdates } from './grevstation-updates';
import { handleGrevosDevices } from './grevos-devices';
import { connectRedirect, handleConnectApi } from './connect';

interface AssetsBinding { fetch(request: Request): Promise<Response> }
type Env = SiteEnv & { ASSETS: AssetsBinding };

// The gaming app was renamed Grev Home -> Grevstation; /download/grev-home stays as an alias for old links.
const GREVSTATION_INSTALLER_URL = 'https://github.com/Grevyo/Grevstation/releases/latest/download/GrevstationSetup.exe';
const INSTALLER_DOWNLOAD_PATHS = new Set(['/download/grevstation', '/download/grev-home']);
// GrevOS: the family of smart-screen operating systems. Grevbian (Debian 13 with Grev Home built in) is the
// first edition, from Grevyo/Grev-Home releases. /download/grevos and /download/grevbian open its project page;
// the .iso and .sha256 links go straight to the files of the newest release.
const GREVOS_PAGES = new Map([['/download/grevos', '/projects/grevos#grevbian'], ['/download/grevbian', '/projects/grevos#grevbian']]);
const GREVBIAN_FILES = new Map([
  ['/download/grevos.iso', ''], ['/download/grevbian.iso', ''],
  ['/download/grevos.sha256', '.sha256'], ['/download/grevbian.sha256', '.sha256'],
]);

const STATIC_PREFIXES = ['/app/', '/achievement-badges/'];
const STATIC_FILES = new Set(['/lock-screen.js', '/lock-screen.css', '/grev-ambient.js', '/grevstation-logo.png', '/grev-home-logo.png', '/grev-dad-logo-full.png', '/grev-dad-icon.png', '/favicon.png', '/apple-touch-icon.png', '/favicon.svg']);

/** App sections, each served by the one app page; the client router draws the right view. */
// Public app sections: anyone can open these, signed in or not.
const PUBLIC_APP_ROUTES = [/^\/projects(\/[a-z0-9-]+)?$/];
const APP_ROUTES = [/^\/home$/, /^\/profile(\/[^/]+)?$/, /^\/friends(\/[0-9a-f-]{36})?$/i, /^\/grev-home$/, /^\/grevos$/, /^\/settings$/, /^\/admin$/];

function withPageHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'same-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if ((headers.get('Content-Type') ?? '').includes('text/html')) headers.set('Cache-Control', 'no-store');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function asset(env: Env, request: Request, path: string): Promise<Response> {
  const url = new URL(request.url);
  url.pathname = path;
  url.search = '';
  return env.ASSETS.fetch(new Request(url.toString(), request));
}

const redirect = (to: string, status = 302) => new Response(null, { status, headers: { Location: to, 'Cache-Control': 'no-store' } });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      if (path.startsWith('/api/')) {
        const v2 = await handleGrevosUpdates(request)
          ?? await handleGrevstationUpdates(request)
          ?? await handleGrevosDevices(request, env as unknown as GrevHomeEnv)
          ?? await handleWebSocialRequest(request, env as unknown as GrevHomeEnv)
          ?? await handleWebMessages(request, env as unknown as GrevHomeEnv)
          ?? await handleConnectApi(request, env)
          ?? await handleSiteApiRequest(request, env)
          ?? await handleAccountApi(request, env as unknown as AccountEnv);
        if (v2) return v2;
        return json({ ok: false, message: 'Not found.' }, 404);
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') return json({ ok: false, message: 'Method not allowed.' }, 405);

      if (INSTALLER_DOWNLOAD_PATHS.has(path)) return redirect(GREVSTATION_INSTALLER_URL);
      // A Grev Home screen shows grev.dad/link and a code; this opens the GrevOS page with it filled in.
      if (path === '/link') return redirect(`/grevos${url.search}`);
      const grevosPage = GREVOS_PAGES.get(path);
      if (grevosPage) return redirect(grevosPage);
      const grevbianFile = GREVBIAN_FILES.get(path);
      if (grevbianFile !== undefined) return redirect(await installerDownloadUrl(grevbianFile));
      if (STATIC_FILES.has(path) || STATIC_PREFIXES.some(prefix => path.startsWith(prefix))) return env.ASSETS.fetch(request);

      if (PUBLIC_APP_ROUTES.some(pattern => pattern.test(path))) return withPageHeaders(await asset(env, request, '/app/app.html'));

      const user = await sessionUser(request, env as unknown as GrevHomeEnv);
      if (path === '/' || path === '/login') return user ? redirect(safeNext(url) ?? '/home') : withPageHeaders(await asset(env, request, '/login.html'));
      if (path === '/signup') return user ? redirect('/home') : withPageHeaders(await asset(env, request, '/signup.html'));
      // GCSTV's "Continue with Grev.dad" (see connect.ts).
      if (path === '/connect/gcstv') {
        if (!user) return redirect(`/login?next=${encodeURIComponent(path + url.search)}`);
        return redirect(await connectRedirect(url, env, user.id) ?? '/home');
      }
      if (path === '/profile' && user) return redirect(`/profile/${encodeURIComponent(user.username)}`);
      if (APP_ROUTES.some(pattern => pattern.test(path))) {
        if (!user) return redirect(`/login?next=${encodeURIComponent(path + url.search)}`);
        if (path === '/admin' && !user.isAdmin) return redirect('/home');
        return withPageHeaders(await asset(env, request, '/app/app.html'));
      }
      return withPageHeaders(new Response(await (await asset(env, request, '/app/404.html')).text(), { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'UNKNOWN';
      if (message === 'JSON_REQUIRED' || message === 'INVALID_BODY' || error instanceof SyntaxError) return json({ ok: false, message: 'A valid JSON request body is required.' }, 400);
      console.error('grev.dad request failed', error);
      return json({ ok: false, message: 'Something went wrong. Please try again.' }, 500);
    }
  }
};

/** ?next= only ever sends people to a path on this site. */
function safeNext(url: URL): string | null {
  const next = url.searchParams.get('next');
  return next && next.startsWith('/') && !next.startsWith('//') ? next : null;
}
