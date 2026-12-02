import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
import {createServer, get} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';

const runtime = process.env.ZADI_RUNTIME ?? new URL('../app', import.meta.url).pathname;
const load = file => import(new URL(file, 'file://' + runtime.replace(/\/$/, '') + '/'));
const {Store} = await load('phase1/store.mjs');
const {startUmbrelServer} = await load('deploy-umbrel/start.mjs');
const {runOnlineBackup} = await load('deploy-umbrel/backup.mjs');
const {generateKeyPair, exportJWK, SignJWT} = await load('node_modules/jose/dist/webapi/index.js');
const wait = server => new Promise((resolve, reject) => {
  if (server.listening) return resolve();
  server.once('listening', resolve).once('error', reject);
});
const base = {NODE_ENV: 'production', ZADI_PORT: '0', ZADI_BIND: '127.0.0.1'};
const origin = server => 'http://127.0.0.1:' + server.address().port;

test('production setup fails closed without creating an empty database', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'zadi-setup-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const db = join(dir, 'zadi.sqlite');
  const settings = {
    ZADI_ACCESS_ISSUER: 'https://unit-test.cloudflareaccess.com',
    ZADI_ACCESS_AUDIENCE: 'zadi-test', ZADI_OWNER_EMAIL: 'owner@example.test',
    ZADI_APP_HOST: '127.0.0.1',
  };
  for (const env of [base, {...base, ...settings}, {...base, ZADI_INSECURE_LOCAL_TEST_BYPASS: '1'}]) {
    const instance = startUmbrelServer({...env, ZADI_DB_PATH: db});
    try {
      await wait(instance.server);
      for (const path of ['/', '/api/overview', '/api/uploads', '/api/settings']) {
        const response = await fetch(origin(instance.server) + path);
        assert.equal(response.status, 403, path);
        await response.text();
      }
      assert.equal(existsSync(db), false);
    } finally {
      await instance.close();
    }
  }
});

test('signed requests reach all pages and APIs through the packaged runtime', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'zadi-image-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const db = join(dir, 'zadi.sqlite');
  if (process.env.ZADI_TEST_SNAPSHOT) {
    const {copyFileSync} = await import('node:fs');
    copyFileSync(process.env.ZADI_TEST_SNAPSHOT, db);
  } else {
    new Store(db).db.close();
  }
  const {publicKey, privateKey} = await generateKeyPair('RS256');
  const wrongKey = (await generateKeyPair('RS256')).privateKey;
  const key = await exportJWK(publicKey);
  const jwks = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({keys: [{...key, kid: 'local-key', alg: 'RS256'}]}));
  });
  jwks.listen(0, '127.0.0.1');
  await wait(jwks);
  t.after(() => { jwks.closeAllConnections(); jwks.close(); });

  const iss = 'https://unit-test.cloudflareaccess.com';
  const aud = 'zadi-test';
  const email = 'owner@example.test';
  const app = startUmbrelServer({
    ...base, NODE_ENV: 'test', ZADI_DB_PATH: db, ZADI_ACCESS_ISSUER: iss,
    ZADI_ACCESS_AUDIENCE: aud, ZADI_OWNER_EMAIL: email, ZADI_APP_HOST: 'zadi.example.test',
    ZADI_TEST_JWKS_URL: origin(jwks) + '/cdn-cgi/access/certs',
  });
  t.after(() => app.close());
  await wait(app.server);
  const token = ({claim = email, type = 'app', issuer = iss, audience = aud,
    expires = '5m', key = privateKey} = {}) =>
    new SignJWT({email: claim, type}).setProtectedHeader({alg: 'RS256', kid: 'local-key'})
      .setIssuer(issuer).setAudience(audience).setExpirationTime(expires).sign(key);
  const owner = await token();
  const call = (path, value, host = 'zadi.example.test') =>
    new Promise((resolve, reject) => {
      const headers = {host, ...(value ? {'cf-access-jwt-assertion': value} : {})};
      get(origin(app.server) + path, {headers}, async response => {
        try {
          const chunks = [];
          for await (const chunk of response) chunks.push(chunk);
          resolve(new Response(Buffer.concat(chunks), {status: response.statusCode}));
        } catch (error) { reject(error); }
      }).on('error', reject);
    });
  for (const bad of [
    undefined, 'not-a-jwt', await token({claim: 'wrong@example.test'}),
    await token({expires: '-1h'}), await token({key: wrongKey}),
    await token({issuer: 'https://other.cloudflareaccess.com'}), await token({audience: 'other'}),
    await token({type: 'service'}),
  ]) {
    const response = await call('/api/overview', bad);
    assert.equal(response.status, 403);
    await response.text();
  }
  assert.equal((await call('/api/overview', owner, 'localhost')).status, 403);

  for (const path of ['/', '/products', '/channels', '/marketing', '/data', '/orders', '/settings',
    '/overview.js', '/analytics-view.mjs', '/marketing-import.mjs', '/operations.mjs',
    '/polish/controls.mjs', '/api/settings', '/api/uploads', '/api/exports/orders.xlsx?from=2026-11-01&to=2026-11-29']) {
    const response = await call(path, owner);
    assert.equal(response.status, 200, path);
    await response.arrayBuffer();
  }
  if (process.env.ZADI_TEST_SNAPSHOT) {
    const response = await call('/api/overview?from=2026-11-01&to=2026-11-29', owner);
    assert.deepEqual((await response.json()).kpis.current,
      {salesCents: 16613475, units: 668, orders: 155, aovCents: 97466});
  }
  const backup = runOnlineBackup(db, join(dir, 'backups'));
  assert.ok(backup.size > 0);
});
