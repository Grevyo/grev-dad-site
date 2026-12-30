// Run with a bundled connect module as the first argument.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
const { connectRedirect, handleConnectApi, BACK, CODE_SECONDS } = await import(pathToFileURL(process.argv[2]));
const sqlite = new DatabaseSync(':memory:');
sqlite.exec('CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,status TEXT,is_owner INTEGER DEFAULT 0);CREATE TABLE user_roles(user_id TEXT,role_id TEXT)');
sqlite.exec(readFileSync(new URL('../migrations/20261230_connect_codes.sql', import.meta.url), 'utf8'));
sqlite.exec("INSERT INTO users VALUES('u1','ann','Ann','active',0),('u2','bob','Bob','suspended',0),('u3','own','Own','active',1),('u4','adm','Adm','active',0);INSERT INTO user_roles VALUES('u4','role-admin'),('u1','role-member')");
const DB = {
  prepare(sql) { let v = []; return { bind(...a) { v = a; return this; }, async first() { return sqlite.prepare(sql).get(...v) ?? null; }, async run() { return sqlite.prepare(sql).run(...v); } }; },
  async batch(all) { for (const s of all) await s.run(); }
};
const env = { DB }, token = () => randomBytes(32).toString('base64url'), hash = v => createHash('sha256').update(v).digest('base64url');
const start = async (user, verifier, at) => { const state = token(), to = await connectRedirect(new URL(`https://grev.dad/connect/gcstv?state=${state}&challenge=${hash(verifier)}`), env, user, at); const u = new URL(to); assert.equal(u.origin + u.pathname, BACK); assert.equal(u.searchParams.get('state'), state); return u.searchParams.get('code'); };
const swap = async (code, verifier, at) => { const r = await handleConnectApi(new Request('https://grev.dad/api/connect/gcstv', { method: 'POST', body: JSON.stringify({ code, verifier }) }), env, at); return { status: r.status, ...await r.json() }; };
const v = token(), t = 1_800_000_000;

let code = await start('u1', v, t);
assert.deepEqual((await swap(code, v, t + 5)).user, { id: 'u1', username: 'ann', displayName: 'Ann', isAdmin: false });
for (const u of ['u3', 'u4']) assert.equal((await swap(await start(u, v, t), v, t)).user.isAdmin, true, 'owners and admins are marked');
assert.equal((await swap(code, v, t + 6)).status, 400, 'a code works once');
code = await start('u1', v, t);
assert.equal((await swap(code, token(), t)).status, 400, 'the wrong secret is refused');
assert.equal((await swap(code, v, t)).status, 400, 'and uses the code up');
code = await start('u1', v, t);
assert.equal((await swap(code, v, t + CODE_SECONDS)).status, 400, 'codes run out');
assert.equal((await swap(await start('u2', v, t), v, t)).status, 400, 'suspended members are refused');
assert.equal(await connectRedirect(new URL('https://grev.dad/connect/gcstv?state=x&challenge=y'), env, 'u1', t), null);
assert.equal(await handleConnectApi(new Request('https://grev.dad/api/other'), env), null);
assert.ok(!sqlite.prepare('SELECT code_hash FROM connect_codes').all().some(r => r.code_hash === code), 'only hashes are stored');
console.log('GCSTV sign-in checks passed.');
