import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const runtime = process.env.ZADI_RUNTIME ?? new URL('../app', import.meta.url).pathname;
const load = file => import(new URL(file, 'file://' + runtime.replace(/\/$/, '') + '/'));
const XLSX = await load('node_modules/xlsx/xlsx.mjs');
const {Store} = await load('phase1/store.mjs');
const {startUmbrelServer} = await load('deploy-umbrel/start.mjs');

const sheet = (name, rows) => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
  return Buffer.from(XLSX.write(book, {type: 'buffer', bookType: 'xlsx'}));
};
const footer = time => [[''], ['', 'Exported by', 'owner@example.test'], ['', 'Date Time', time]];
const products = (rows, time = '1') => sheet('สินค้า', [['สินค้า'], ['#', 'รหัสสินค้า', 'ชื่อสินค้า', 'ราคาขาย', 'ราคาซื้อ'],
  ...rows.map((row, index) => [index + 1, ...row]), ...footer(time)]);
const bundles = (rows, time = '1') => sheet('สินค้าเป็นชุด', [['สินค้าเป็นชุด'],
  ['#', 'รหัสสินค้าเป็นชุด', 'ชื่อสินค้าเป็นชุด', 'รหัสสินค้าย่อย', 'จำนวนสินค้าย่อย/ชุด', 'ราคาขายสินค้าเป็นชุด'],
  ...rows.map((row, index) => [index + 1, ...row]), ...footer(time)]);
const singles = [['T1', 'Test serum', 300, 100], ['T2', 'Test cream', 200, 80]];
const firstBundle = [['TB1', 'Test serum pair', 'T1', 2, 500]];
const newBundle = [...firstBundle, ['TB2', 'Test duo', 'T1', 1, 400], ['TB2', 'Test duo', 'T2', 1, 400]];

async function app(t) {
  const dir = mkdtempSync(join(tmpdir(), 'zadi-catalog-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const db = join(dir, 'zadi.sqlite');
  const store = new Store(db);
  store.importSkuCatalog(products(singles), bundles(firstBundle));
  const csv = 'Order ID,Order Status,Seller SKU,Quantity,SKU Subtotal After Discount,SKU Platform Discount,Created Time,Product Name\n' +
    'D1,Completed,TB2,1,400,0,2026-11-04,Test duo\nD2,Completed,TB2,2,800,0,2026-11-05,Test duo\n' +
    'D3,Completed,T1,1,300,0,2026-11-05,Test serum\nD4,Completed,LOST,1,50,0,2026-11-06,Lost item\n';
  store.importFile(Buffer.from(csv), 'sales.csv');
  store.db.close();
  const instance = startUmbrelServer({ZADI_PORT: '0', ZADI_BIND: '127.0.0.1', NODE_ENV: 'test',
    ZADI_INSECURE_LOCAL_TEST_BYPASS: '1', ZADI_DB_PATH: db});
  if (!instance.server.listening) await new Promise((resolve, reject) => instance.server.once('listening', resolve).once('error', reject));
  t.after(() => instance.close());
  const local = 'http://127.0.0.1:' + instance.server.address().port;
  const get = async path => (await fetch(local + path)).json();
  const post = async (body, headers = {}) => {
    const response = await fetch(local + '/api/settings/catalog', {method: 'POST', body: JSON.stringify(body),
      headers: {'content-type': 'application/json', origin: local, 'x-zadi-settings': '1', ...headers}});
    return {status: response.status, data: await response.json()};
  };
  const upload = async (files, apply = false, revision) => post({revision: revision ?? (await get('/api/settings')).revision,
    files: files.map(file => file.toString('base64')), apply});
  const choose = async entries => {
    const response = await fetch(local + '/api/settings/sku', {method: 'PUT', body: JSON.stringify({revision: (await get('/api/settings')).revision, entries}),
      headers: {'content-type': 'application/json', origin: local, 'x-zadi-settings': '1'}});
    assert.equal(response.status, 200);
  };
  return {get, post, upload, choose};
}
const range = '?from=2026-11-01&to=2026-11-30&channel=all';

test('the catalog upload previews first, then resolves missing SKUs and keeps sales', async t => {
  const {get, upload} = await app(t);
  const before = await get('/api/settings'), sales = await get('/api/overview' + range);
  assert.deepEqual(before.missingSkus.map(({sku, orders, product}) => [sku, orders, product]), [['TB2', 2, 'Test duo'], ['LOST', 1, 'Lost item']]);

  // The files can be in either order.
  const files = [bundles(newBundle, '2'), products(singles, '2')];
  const {status, data} = await upload(files);
  assert.equal(status, 200);
  assert.deepEqual(data.preview.added.map(row => [row.sku, row.bundle, row.category]), [['TB2', true, 'skincare']]);
  assert.deepEqual(data.preview.changed, []);
  assert.deepEqual(data.preview.resolved.map(row => row.sku), ['TB2']);
  assert.deepEqual(data.preview.stillMissing.map(row => row.sku), ['LOST']);
  assert.deepEqual(await get('/api/settings'), before, 'a preview writes nothing');

  const applied = await upload(files, true);
  assert.equal(applied.status, 200);
  assert.equal(applied.data.applied, true);
  assert.equal(applied.data.settings.revision, before.revision + 1);
  const after = await get('/api/settings');
  assert.deepEqual(after.missingSkus.map(row => row.sku), ['LOST']);
  assert.ok(after.catalog.some(row => row.sku === 'TB2'));
  const total = await get('/api/overview' + range);
  assert.deepEqual(total.kpis, sales.kpis);
  assert.deepEqual(total.daily, sales.daily);
  assert.equal(total.kpis.current.salesCents, 155000);
  assert.equal((await get('/api/orders' + range + '&check=sku')).total, 1);

  // A later export with the same content has a different time stamp and makes no new revision.
  const again = await upload([products(singles, '3'), bundles(newBundle, '3')], true);
  assert.equal(again.data.applied, false);
  assert.equal(again.data.settings.revision, after.revision);
});

test('the catalog upload keeps SKUs that are not in the files, lists changes and asks for an unknown category', async t => {
  const {get, upload} = await app(t);
  const files = [products([['T1', 'Test serum', 350, 100], ['T2', 'Test cream', 200, 80], ['T9', 'Mystery box', 90, 10]]),
    bundles([['TB2', 'Test duo', 'T1', 1, 400], ['TB2', 'Test duo', 'T2', 1, 400]])];
  const {data} = await upload(files, true);
  assert.deepEqual(data.preview.changed, [{sku: 'T1', name: 'Test serum', fields: ['price']}]);
  assert.deepEqual(data.preview.uncategorized, ['T9']);
  assert.deepEqual(data.preview.kept, ['TB1']);
  const {catalog} = await get('/api/settings');
  assert.equal(catalog.find(row => row.sku === 'T9').category, null);
  assert.ok(catalog.some(row => row.sku === 'TB1'));
});

test('the catalog upload refuses wrong files, old revisions and other origins', async t => {
  const {get, post, upload} = await app(t);
  const before = await get('/api/settings');
  const good = [products(singles), bundles(newBundle)];
  for (const [files, message] of [
    [[good[0]], /ยังขาดไฟล์จากหน้าสินค้าเป็นชุด/], [[good[0], good[0]], /ซ้ำ/], [[Buffer.from('a,b\n1,2'), good[1]], /ไม่ใช่ไฟล์สินค้า/],
    [[], /2 ไฟล์/], [[good[0], bundles([['TB3', 'Bad', 'NONE', 1, 10]])], /TB3 \/ NONE/],
    [[products([...singles, singles[0]]), good[1]], /ซ้ำในไฟล์สินค้า: T1/],
    [[products([['T1', 'Test serum', 'x', 1]]), good[1]], /ราคา/],
  ]) {
    const {status, data} = await upload(files, true);
    assert.equal(status, 400, String(message));
    assert.match(data.error, message);
  }
  assert.equal((await upload(good, true, before.revision - 1)).status, 409);
  assert.equal((await upload([Buffer.concat([good[0], Buffer.alloc(2 * 1024 * 1024)]), good[1]], true)).status, 413);
  const body = {revision: before.revision, files: good.map(file => file.toString('base64')), apply: true};
  assert.equal((await post(body, {origin: 'https://other.example'})).status, 403);
  assert.equal((await post(body, {'x-zadi-settings': '0'})).status, 403);
  assert.deepEqual(await get('/api/settings'), before);
});

test('a bundle with an unknown part has no category until the owner chooses one, and the choice stays', async t => {
  const {get, upload, choose} = await app(t);
  const files = name => [products([...singles, ['T9', name, 900, 10]]),
    bundles([...firstBundle, ['TB9', 'Mixed set', 'T9', 5, 3000], ['TB9', 'Mixed set', 'T1', 1, 3000]])];
  const category = async sku => (await get('/api/settings')).catalog.find(row => row.sku === sku).category;
  const first = await upload(files('Mystery box'), true);
  assert.deepEqual(first.data.preview.uncategorized, ['T9']);
  assert.equal(await category('TB9'), null);

  await choose([{sku: 'T9', category: 'perfume'}]);
  assert.equal(await category('TB9'), 'perfume');
  const {data} = await upload(files('Mystery box 2'), true);
  assert.deepEqual(data.preview.uncategorized, []);
  assert.deepEqual(data.preview.changed.map(row => [row.sku, row.fields]), [['T9', ['name']]]);
  assert.equal(await category('T9'), 'perfume');
  assert.equal(await category('TB9'), 'perfume');
});
