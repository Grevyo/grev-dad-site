// Entry point: Grev Home's /api/grev-home/* routes, then everything else via site-worker.ts.
import siteWorker from './site-worker';
import { json } from './shared/http-security';
import { handleGrevHomeMessages } from './grev-home-messages';
import { handleGrevHomeBrowserAccountRequest } from './grev-home-browser-account';
import { handleGrevHomeCapabilitiesRequest } from './grev-home-capabilities';
import { handleGrevHomeFriendProfiles } from './grev-home-friend-profiles';
import { handleGrevHomeLinkMetadataRequest } from './grev-home-link-metadata';
import { handleGrevHomeRequest, type GrevHomeEnv } from './grev-home';
import { handleGrevHomeSavesRequest, type SaveBucket } from './grev-home-saves';
import { handleGrevHomeSyncRequest } from './grev-home-sync';
import { handleGrevHomePlay } from './grev-home-play';
import { handleGrevHomeProfileRequest } from './profile-unified';
import { handleGrevHomeTokenLifecycleRequest } from './grev-home-token-lifecycle';

type AppEnv = GrevHomeEnv & {
  ASSETS: { fetch(request: Request): Promise<Response> };
  GREV_HOME_SAVES?: SaveBucket;
  RETROACHIEVEMENTS_API_KEY?: string;
};

const site = siteWorker as unknown as { fetch(request: Request, env: AppEnv): Promise<Response> };

export default {
  async fetch(request: Request, env: AppEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/grev-home/')) {
      try {
        const capabilitiesResponse = await handleGrevHomeCapabilitiesRequest(request, env);
        if (capabilitiesResponse) return capabilitiesResponse;

        const messagesResponse = await handleGrevHomeMessages(request, env);
        if (messagesResponse) return messagesResponse;

        const playResponse = await handleGrevHomePlay(request, env);
        if (playResponse) return playResponse;

        const browserResponse = await handleGrevHomeBrowserAccountRequest(request, env);
        if (browserResponse) return browserResponse;

        const linkMetadataResponse = await handleGrevHomeLinkMetadataRequest(request, env);
        if (linkMetadataResponse) return linkMetadataResponse;

        const tokenLifecycleResponse = await handleGrevHomeTokenLifecycleRequest(request, env);
        if (tokenLifecycleResponse) return tokenLifecycleResponse;

        const savesResponse = await handleGrevHomeSavesRequest(request, env);
        if (savesResponse) return savesResponse;

        const syncResponse = await handleGrevHomeSyncRequest(request, env);
        if (syncResponse) return syncResponse;

        const profileResponse = await handleGrevHomeProfileRequest(request, env);
        if (profileResponse) return profileResponse;

        const friendProfilesResponse = await handleGrevHomeFriendProfiles(request, env);
        if (friendProfilesResponse) return friendProfilesResponse;

        const response = await handleGrevHomeRequest(request, env);
        return response ?? json({ ok:false, message:'Unknown Grevstation API route.' }, 404);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'UNKNOWN';
        if (message === 'JSON_REQUIRED' || message === 'INVALID_BODY' || error instanceof SyntaxError) {
          return json({ ok:false, message:'A valid JSON request body is required.' }, 400);
        }
        console.error('Grev Home API request failed', error);
        return json({ ok:false, message:'The Grevstation request could not be completed.' }, 500);
      }
    }

    // Grev Home opens /link-grev-home?code=… to approve a console; approval now lives on the Grev Home page.
    if (request.method === 'GET' && url.pathname === '/link-grev-home') {
      return new Response(null, { status: 302, headers: { Location: `/grev-home${url.search}`, 'Cache-Control': 'no-store' } });
    }

    return site.fetch(request, env);
  }
};
