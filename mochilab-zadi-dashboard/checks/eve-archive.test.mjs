import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const runtime = (process.env.ZADI_RUNTIME ?? new URL('../app', import.meta.url).pathname).replace(/\/$/, '') + '/';
const {Store} = await import(new URL('phase1/store.mjs', 'file://' + runtime));
const {EVE_CHANNEL} = await import(new URL('phase1/eve.mjs', 'file://' + runtime));
const lib = name => import(new URL('review-20261112/test-source/lib/' + name, 'file://' + runtime));
const {normalizeRecords} = await lib('importer.mjs');
const {calculate, DEFAULT_RULES} = await lib('engine.mjs');

// Archive facts made by the engine from one paid Facebook order on 11/08/2026.
const zortRow = {'ประเภท': 'ขายออก', 'รายการ': 'SO-A', 'วันที่ทำรายการ': '11/08/2026', 'รหัสสินค้า': 'SKU-A', 'จำนวน': 1,
  'ราคารวม': 123, 'มูลค่า': 123, 'ค่าส่ง (ที่เรียกเก็บจากลูกค้า)': 0, 'สถานะรายการ': 'สำเร็จ',
  'สถานะการชำระเงิน': 'ชำระครบ', 'ช่องทางการขาย': 'Facebook'};
const archiveRows = calculate(normalizeRecords([zortRow], 'zort').orders, DEFAULT_RULES).rows;

const eve = (date, cents, from = '2026-08-01', to = '2026-08-31') => ({source: 'eve', channel: EVE_CHANNEL,
  orderId: JSON.stringify([date, '05_ZPL', '8858992294882']), date, reportFrom: from, reportTo: to,
  store: '05_ZPL', productCode: '8858992294882', lines: [{sku: 'FR0001', product: 'FR0001', qty: 1, valueCents: cents,
    unitPriceCents: cents, referencePriceCents: cents, sourceRow: 6, status: 'Sell-out estimate'}]});

// An archive up to 2026-08-31: one Facebook order on 08-11 and one EVE AND BOY fact on 08-12.
function withArchive(run) {
  const dir = mkdtempSync(join(tmpdir(), 'zadi-eve-archive-'));
  const store = new Store(join(dir, 'a.sqlite'));
  try {
    store.db.prepare("INSERT INTO archive_state VALUES (1,'2026-08-31','r1')").run();
    store.replaceFacts('archive', '2026-08-11', archiveRows, 1);
    store.replaceRollups('2026-08-11', store.facts('2026-08-11', '2026-08-11'));
    store.replaceFacts('archive', '2026-08-12', [{channel: EVE_CHANNEL, kind: 'channel', key: EVE_CHANNEL,
      payload: {date: '2026-08-12', channel: EVE_CHANNEL, salesCents: 50000, units: 1, orders: 0}}], 1);
    run(store);
  } finally { store.db.close(); rmSync(dir, {recursive: true, force: true}); }
}

test('EVE rows on archive days without archive EVE facts are not locked', () => withArchive(store => {
  assert.equal(store.archiveLocked([eve('2026-08-10', 60000), eve('2026-08-11', 60000)]), false);
  assert.equal(store.archiveLocked([eve('2026-09-02', 60000)]), false);
}));

test('EVE rows on an archive day that has EVE facts stay locked', () => withArchive(store => {
  assert.equal(store.archiveLocked([eve('2026-08-10', 60000), eve('2026-08-12', 60000)]), true);
}));

test('other sources stay locked on every archive day', () => withArchive(store => {
  const zort = {source: 'zort', channel: 'Facebook', orderId: 'SO-1', date: '2026-08-10', lines: []};
  assert.equal(store.archiveLocked([zort]), true);
  assert.equal(store.archiveLocked([{...zort, date: '2026-09-01'}]), false);
}));

test('a pre-cutoff EVE upload shows on the open archive day and leaves archive facts unchanged', () => withArchive(store => {
  const archiveBefore = store.facts('0000-01-01', '9999-12-31', 'archive');
  store.publishUpload({hash: 'h-eve-aug', filename: 'sales-report-2026-08-01_to_2026-08-31.xlsx', source: 'eve',
    orders: [eve('2026-08-10', 60000), eve('2026-08-11', 35000)]}, () => {});
  assert.deepEqual(store.facts('0000-01-01', '9999-12-31', 'archive'), archiveBefore);
  const live = store.facts('2026-08-01', '2026-08-31', 'live').filter(r => r.kind === 'channel');
  assert.deepEqual(live.map(r => [r.date, r.channel, r.payload.salesCents]),
    [['2026-08-10', EVE_CHANNEL, 60000], ['2026-08-11', EVE_CHANNEL, 35000]]);
  const day = store.db.prepare('SELECT channel,sales AS s FROM sales_day_channel WHERE day=? ORDER BY channel');
  assert.deepEqual(day.all('2026-08-10').map(r => [r.channel, r.s]), [[EVE_CHANNEL, 60000]]);
  assert.deepEqual(day.all('2026-08-11').map(r => [r.channel, r.s]), [[EVE_CHANNEL, 35000], ['Facebook', 12300]]);
}));

test('an EVE row already saved on a locked archive EVE day is not counted again', () => withArchive(store => {
  store.publishUpload({hash: 'h-eve-locked', filename: 'sales-report-2026-08-12_to_2026-08-12.xlsx', source: 'eve',
    orders: [eve('2026-08-12', 99900, '2026-08-12', '2026-08-12')]}, () => {});
  assert.deepEqual(store.facts('2026-08-12', '2026-08-12', 'live'), []);
}));
