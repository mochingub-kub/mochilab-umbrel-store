import assert from 'node:assert/strict';
import test from 'node:test';

const runtime = (process.env.ZADI_RUNTIME ?? new URL('../app', import.meta.url).pathname).replace(/\/$/, '') + '/';
const lib = name => import(new URL('review-20261112/test-source/lib/' + name, 'file://' + runtime));
const {normalizeRecords} = await lib('importer.mjs');
const {calculate, DEFAULT_RULES} = await lib('engine.mjs');
const {platformStockExport, PENDING_ZORT_FIELD, SALES_QUANTITY_FIELD} = await lib('zort-quantities.mjs');
const {migrateStatusRules, FACEBOOK_TRANSFER_MIGRATION} = await import(new URL('phase1/store-core.mjs', 'file://' + runtime));

const line = (order, status, sku, qty, total, value) => ({'ประเภท': 'ขายออก', 'รายการ': order, 'วันที่ทำรายการ': '12/12/2026',
  'รหัสสินค้า': sku, 'จำนวน': qty, 'ราคารวม': value, 'มูลค่า': total, 'สถานะรายการ': status, 'ช่องทางการขาย': 'Facebook'});
const rules = {...DEFAULT_RULES, marketplaceZeroValueTypes: true};
function facts() {
  const parsed = normalizeRecords([
    line('FB-DONE', 'สำเร็จ', 'SKU-A', 2, 300, 300), line('FB-DONE', 'สำเร็จ', 'FG0002', 1, '', 0),
    line('FB-SHIP', 'กำลังส่ง', 'SKU-A', 3, 450, 450), line('FB-SHIP', 'กำลังส่ง', 'FG0003', 1, '', 0),
    line('FB-WAIT', 'รอโอน', 'SKU-A', 2, 300, 300),
  ], 'zort');
  assert.equal(parsed.errorCount, 0);
  return calculate(parsed.orders, rules).rows;
}

test('every counted sales order shows its pieces, pending ZORT pieces are marked', () => {
  const rows = facts();
  const orders = rows.filter(r => r.kind === 'order').map(r => r.payload);
  const units = orders.filter(o => o.salesEligible).reduce((n, o) => n + o.units, 0);
  const out = platformStockExport(rows);
  const byOrder = id => out.platformStockOrders.filter(d => d['เลขออเดอร์'] === id);
  assert.equal(byOrder('FB-DONE').reduce((n, d) => n + d[PENDING_ZORT_FIELD], 0), 0);
  const shipping = byOrder('FB-SHIP');
  assert.equal(shipping.reduce((n, d) => n + d[SALES_QUANTITY_FIELD], 0), 4);
  assert.equal(shipping.reduce((n, d) => n + d[PENDING_ZORT_FIELD], 0), 4);
  assert.equal(shipping.reduce((n, d) => n + d['ของขาย (ชิ้น)'], 0), 3);
  assert.equal(shipping.reduce((n, d) => n + d['ของแถม (ชิ้น)'], 0), 1);
  const monthly = out.platformStockMonthly.filter(r => r.sku === 'SKU-A');
  assert.equal(monthly.reduce((n, r) => n + r['ของขาย (ชิ้น)'], 0), units);
  assert.equal(monthly.reduce((n, r) => n + r[PENDING_ZORT_FIELD], 0), 5);
  assert.deepEqual(out.platformStockGaps, []);
});

test('archive days before the cutoff are never refilled from sales lines', () => {
  const out = platformStockExport(facts(), {pendingAfter: '2026-12-31'});
  assert.equal(out.platformStockOrders.filter(d => d[PENDING_ZORT_FIELD] > 0).length, 0);
});

test('Facebook รอโอน is paid and waits for dispatch: a sale with pending pieces', () => {
  const rows = facts();
  const order = rows.find(r => r.kind === 'order' && r.payload.orderId === 'FB-WAIT').payload;
  assert.equal(order.salesEligible, true);
  assert.equal(order.salesCents, 30000);
  assert.equal(order.canonical, 'Sales Active');
  const pieces = platformStockExport(rows).platformStockOrders.filter(d => d['เลขออเดอร์'] === 'FB-WAIT');
  assert.equal(pieces.reduce((n, d) => n + d[PENDING_ZORT_FIELD], 0), 2);
});

test('Facebook gift lines are counted with marketplace gift lines', () => {
  const orders = facts().filter(r => r.kind === 'order').map(r => r.payload);
  assert.equal(orders.find(o => o.orderId === 'FB-DONE').freeGiftLines, 1);
  assert.equal(orders.find(o => o.orderId === 'FB-SHIP').orderType, 'has_free_gift');
  assert.equal(orders.find(o => o.orderId === 'FB-WAIT').freeGiftLines, undefined);
});

test('legacy and v0.3.19 Facebook รอโอน rules migrate once to paid, an owner choice stays', () => {
  const legacy = {channel: 'Facebook', status: 'รอโอน', group: 'Sales Active', gross: 1, sales: 1, cancelled: 0, stock: 1};
  const saved = {mappings: [], statuses: [legacy]};
  const next = migrateStatusRules(saved);
  const paid = {...legacy, stock: 0};
  assert.deepEqual(next.statuses[0], paid);
  assert.deepEqual(next.statusMigrations, [FACEBOOK_TRANSFER_MIGRATION]);
  const unpaid = {...legacy, group: 'Pending Payment', sales: 0, stock: 0};
  const fixed = migrateStatusRules({mappings: [], statuses: [unpaid], statusMigrations: ['facebook-transfer-unpaid']});
  assert.deepEqual(fixed.statuses, [paid]);
  assert.deepEqual(fixed.statusMigrations, [FACEBOOK_TRANSFER_MIGRATION]);
  assert.equal(migrateStatusRules({...next, statuses: [legacy]}), null);
  const custom = {...legacy, stock: 0};
  assert.deepEqual(migrateStatusRules({mappings: [], statuses: [custom]}).statuses, [custom]);
});

test('a saved database with the v0.3.19 rule migrates on start and keeps it after restart', async () => {
  const {mkdtempSync, rmSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const {Store} = await import(new URL('phase1/store.mjs', 'file://' + runtime));
  const dir = mkdtempSync(join(tmpdir(), 'zadi-migrate-'));
  try {
    const legacy = {channel: 'Facebook', status: 'รอโอน', group: 'Pending Payment', gross: 1, sales: 0, cancelled: 0, stock: 0};
    const {statusMigrations, ...old} = DEFAULT_RULES;
    const saved = {...old, statuses: DEFAULT_RULES.statuses.map(r => r.channel === 'Facebook' && r.status === 'รอโอน' ? legacy : r)};
    const file = join(dir, 'm.sqlite');
    let store = new Store(file, saved);
    const first = store.currentRules();
    assert.equal(first.revision, 2);
    assert.equal(first.rules.statuses.find(r => r.status === 'รอโอน').sales, 1);
    store.db.close();
    store = new Store(file);
    assert.equal(store.currentRules().revision, 2);
    store.db.close();
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('ZORT payment status decides a Facebook sale when the export has it', () => {
  const paid = (order, pay) => ({...line(order, 'รอโอน', 'SKU-A', 1, 150, 150), 'สถานะการชำระเงิน': pay});
  const parsed = normalizeRecords([paid('FB-FULL', 'ชำระครบ'), paid('FB-OVER', 'ชำระเกิน'), paid('FB-COD', 'รอชำระ'),
    {...line('FB-CXL', 'สำเร็จ', 'SKU-A', 1, 150, 150), 'สถานะการชำระเงิน': 'ยกเลิกการชำระ'}], 'zort');
  assert.equal(parsed.errorCount, 0);
  const rows = calculate(parsed.orders, rules).rows;
  const order = id => rows.find(r => r.kind === 'order' && r.payload.orderId === id).payload;
  assert.equal(order('FB-FULL').salesEligible, true);
  assert.equal(order('FB-OVER').salesEligible, true);
  for (const id of ['FB-COD', 'FB-CXL']) {
    assert.equal(order(id).salesEligible, false);
    assert.equal(order(id).canonical, 'Pending Payment');
  }
  const held = rows.filter(r => r.kind === 'issue' && r.payload.code === 'ZORT_PAYMENT_PENDING').map(r => r.payload.key);
  assert.deepEqual(held.sort(), ['FB-COD', 'FB-CXL']);
  const pieces = platformStockExport(rows).platformStockOrders.map(d => d['เลขออเดอร์']);
  assert.ok(!pieces.includes('FB-COD') && !pieces.includes('FB-CXL'));
});
