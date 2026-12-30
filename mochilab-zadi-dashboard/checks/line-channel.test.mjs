import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const runtime = (process.env.ZADI_RUNTIME ?? new URL('../app', import.meta.url).pathname).replace(/\/$/, '') + '/';
const lib = name => import(new URL('review-20261112/test-source/lib/' + name, 'file://' + runtime));
const {normalizeRecords} = await lib('importer.mjs');
const {calculate, channelFor, DEFAULT_RULES, CHANNELS, ZORT_CHANNELS} = await lib('engine.mjs');
const {migrateLineStatuses, LINE_CHANNEL_MIGRATION} = await import(new URL('phase1/store-core.mjs', 'file://' + runtime));
const {Store} = await import(new URL('phase1/store.mjs', 'file://' + runtime));

const {orders: findOrders} = await import(new URL('phase4b/orders.mjs', 'file://' + runtime));
const {overview} = await import(new URL('phase1/report.mjs', 'file://' + runtime));

const row = (order, status, pay, channel = 'LINE OA zadiandjo') => ({'ประเภท': 'ขายออก', 'รายการ': order, 'วันที่ทำรายการ': '13/12/2026',
  'รหัสสินค้า': 'SKU-A', 'จำนวน': 2, 'ราคารวม': 600, 'มูลค่า': 650, 'ค่าส่ง (ที่เรียกเก็บจากลูกค้า)': 50,
  'สถานะรายการ': status, 'สถานะการชำระเงิน': pay, 'ช่องทางการขาย': channel});

test('ZORT LINE names map to the LINE channel, other words do not', () => {
  assert.equal(channelFor('LINE OA zadiandjo'), 'LINE');
  assert.equal(channelFor('LINE'), 'LINE');
  assert.equal(channelFor('line oa'), 'LINE');
  assert.equal(channelFor('Online shop'), 'Other');
  assert.equal(channelFor('Lineman'), 'Other');
  assert.ok(CHANNELS.includes('LINE') && ZORT_CHANNELS.includes('LINE'));
});

test('a paid LINE order counts as a ZORT sale, cancelled and unpaid ones do not', () => {
  const parsed = normalizeRecords([row('SO-1', 'สำเร็จ', 'ชำระครบ'), row('SO-2', 'ถูกยกเลิก', 'ยกเลิกการชำระ'),
    row('SO-3', 'สำเร็จ', 'รอชำระ'), row('SO-4', 'รอโอน', 'ชำระครบ')], 'zort');
  assert.equal(parsed.errorCount, 0);
  const rules = {...DEFAULT_RULES, zortSalesBasis: 'exclude-customer-shipping'};
  const orders = calculate(parsed.orders, rules).rows.filter(r => r.kind === 'order').map(r => r.payload);
  const order = id => orders.find(o => o.orderId === id);
  assert.equal(order('SO-1').channel, 'LINE');
  assert.equal(order('SO-1').salesEligible, true);
  assert.equal(order('SO-2').salesEligible, false);
  assert.equal(order('SO-3').salesEligible, false);
  assert.equal(order('SO-4').salesEligible, true);
});

test('saved rules get the LINE status rows once, an owner row stays', () => {
  const {statusMigrations, ...old} = DEFAULT_RULES;
  const owner = {channel: 'LINE', status: 'สำเร็จ', group: 'Completed', gross: 1, sales: 0, cancelled: 0, stock: 1};
  const saved = {...old, statusMigrations: ['facebook-transfer-paid-awaiting-dispatch'],
    statuses: [...old.statuses.filter(r => r.channel !== 'LINE'), owner]};
  const next = migrateLineStatuses(saved);
  assert.deepEqual(next.statusMigrations.at(-1), LINE_CHANNEL_MIGRATION);
  const line = next.statuses.filter(r => r.channel === 'LINE');
  assert.deepEqual(line.filter(r => r.status === 'สำเร็จ'), [owner]);
  assert.deepEqual(line.map(r => r.status).sort(), ['กำลังส่ง', 'ขายแล้ว', 'ถูกยกเลิก', 'รอโอน', 'สำเร็จ'].sort());
  assert.equal(migrateLineStatuses(next), null);
});

test('LINE orders saved as Other before v0.3.24 move to LINE on start and count', () => {
  const dir = mkdtempSync(join(tmpdir(), 'zadi-line-'));
  try {
    const file = join(dir, 'l.sqlite');
    let store = new Store(file);
    const parsed = normalizeRecords([row('SO-OLD', 'สำเร็จ', 'ชำระครบ')], 'zort');
    // Store the order as an older version did: channel Other, source channel name kept.
    const orders = parsed.orders.map(o => ({...o, channel: 'Other', key: 'zort|Other|' + o.orderId,
      lines: o.lines.map(l => ({...l, channel: 'Other'}))}));
    store.publishUpload({hash: 'h-line-old', filename: 'order_detail_old.xlsx', source: 'zort', orders}, () => {});
    const before = store.db.prepare("SELECT channel FROM source_orders WHERE order_id='SO-OLD'").get();
    assert.equal(before.channel, 'Other');
    store.db.close();
    store = new Store(file);
    const after = store.db.prepare("SELECT channel,metadata FROM source_orders WHERE order_id='SO-OLD'").get();
    assert.equal(after.channel, 'LINE');
    assert.equal(JSON.parse(after.metadata).key, 'zort|LINE|SO-OLD');
    const sale = store.facts('2026-12-13', '2026-12-13').find(r => r.kind === 'order' && r.payload.orderId === 'SO-OLD');
    assert.equal(sale.payload.channel, 'LINE');
    assert.equal(sale.payload.salesEligible, true);
    store.db.close();
    store = new Store(file);
    assert.equal(store.db.prepare("SELECT channel FROM source_orders WHERE order_id='SO-OLD'").get().channel, 'LINE');
    store.db.close();
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('the unknown-SKU filter finds the orders that the overview counts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'zadi-sku-'));
  try {
    const store = new Store(join(dir, 's.sqlite'));
    // The public build has an empty SKU catalog, so each line is an unknown SKU.
    const parsed = normalizeRecords([row('SO-1', 'สำเร็จ', 'ชำระครบ'), row('SO-10', 'สำเร็จ', 'ชำระครบ')], 'zort');
    store.publishUpload({hash: 'h-sku', filename: 'order_detail_sku.xlsx', source: 'zort', orders: parsed.orders}, () => {});
    const find = (extra = {}) => findOrders(store.db, new URL('http://local/api/orders?' +
      new URLSearchParams({from: '2026-12-01', to: '2026-12-31', check: 'sku', ...extra}))).orders.map(o => o.orderId).sort();
    assert.equal(overview(store.db, '2026-12-01', '2026-12-31', 'all').attention.unknownSkuIssues, 2);
    assert.deepEqual(find(), ['SO-1', 'SO-10']);
    assert.deepEqual(find({channel: 'Shopee'}), []);
    // With only the issue of SO-10 left, SO-1 must not match by its shorter number.
    store.db.prepare("DELETE FROM report_facts WHERE kind='issue' AND json_extract(payload,'$.key')='SO-1|SKU-A'").run();
    assert.deepEqual(find(), ['SO-10']);
    store.db.close();
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
