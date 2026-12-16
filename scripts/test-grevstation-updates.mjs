// Run with a bundled grevstation-updates module as the first argument. GitHub is faked, so no network is used.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const { handleGrevstationUpdates } = await import(pathToFileURL(process.argv[2]));

const base = 'https://github.com/Grevyo/Grevstation/releases/download/v1.2.3/';
const sha = 'AB'.repeat(32);
const release = () => ({
  tag_name: 'v1.2.3', published_at: '2026-12-16T12:00:00Z', body: '* Faster start', html_url: 'https://github.com/Grevyo/Grevstation/releases/tag/v1.2.3',
  assets: ['GrevstationSetup.exe', 'GrevstationSetup.sha256.txt'].map(name => ({ name, size: 100, browser_download_url: base + name })),
});
let api, sum;
globalThis.fetch = async url => {
  if (url === 'https://api.github.com/repos/Grevyo/Grevstation/releases/latest') return api();
  if (url === base + 'GrevstationSetup.sha256.txt') return sum();
  throw new Error(`Unexpected request: ${url}`);
};
const reset = () => { api = () => Response.json(release()); sum = () => new Response(`${sha}  GrevstationSetup.exe\r\n`); };
const ask = (path = '/api/grevstation/latest', method = 'GET') => handleGrevstationUpdates(new Request(`https://grev.dad${path}`, { method }));

reset();
const ok = await ask();
assert.equal(ok.status, 200);
assert.match(ok.headers.get('Cache-Control'), /max-age=300/);
assert.deepEqual(await ok.json(), {
  ok: true, version: '1.2.3', published: '2026-12-16T12:00:00Z', notes: '* Faster start', url: release().html_url,
  installer: { url: base + 'GrevstationSetup.exe', sha256: sha.toLowerCase(), size: 100 },
});
assert.equal(await ask('/api/grevos/latest'), null, 'other routes are left alone');
assert.equal((await ask(undefined, 'POST')).status, 405);

api = () => new Response('', { status: 403 });
assert.equal((await ask()).status, 502, 'GitHub rate limit');
api = () => new Response('', { status: 404 });
assert.equal((await ask()).status, 404, 'no release');
api = () => Response.json({ ...release(), assets: [] });
assert.equal((await ask()).status, 404, 'release without an installer');
reset(); sum = () => new Response('not a checksum');
const bad = await ask();
assert.equal(bad.status, 502, 'never announce an update without its checksum');
assert.equal((await bad.json()).ok, false);
console.log('Grevstation update feed verified.');
