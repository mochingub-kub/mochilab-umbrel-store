import assert from 'node:assert/strict';
import test from 'node:test';

const runtime = process.env.ZADI_RUNTIME ?? new URL('../app', import.meta.url).pathname;
const {normalizeRecords} = await import(new URL('review-20261112/test-source/lib/importer.mjs', 'file://' + runtime.replace(/\/$/, '') + '/'));

const zort = (sku, total) => ({'ประเภท': 'ขายออก', 'รายการ': 'Z-TEST-1', 'วันที่ทำรายการ': '11/12/2026', 'รหัสสินค้า': sku, 'จำนวน': 1, 'ราคารวม': 100, 'มูลค่า': total, 'สถานะรายการ': 'สำเร็จ', 'ช่องทางการขาย': 'Shopee'});

test('ZORT repeated identical lines count as extra units when the order total matches', () => {
  const parsed = normalizeRecords([zort('A', 300), zort('B', ''), zort('B', '')], 'zort');
  assert.equal(parsed.errorCount, 0);
  assert.equal(parsed.orders[0].lines.length, 3);
});

test('ZORT repeated lines that exceed the order total are rejected as a double export', () => {
  const parsed = normalizeRecords([zort('A', 200), zort('B', ''), zort('B', '')], 'zort');
  assert.equal(parsed.errorCount, 1);
  assert.match(parsed.errors[0].message, /แถวรายละเอียดซ้ำ/);
});

test('Shopee identical rows are still rejected', () => {
  const row = {'หมายเลขคำสั่งซื้อ': 'S1', 'สถานะการสั่งซื้อ': 'สำเร็จแล้ว', 'วันที่ทำการสั่งซื้อ': '2026-12-11 10:00', 'เลขอ้างอิง SKU (SKU Reference No.)': 'A', 'จำนวน': 1, 'ราคาขายสุทธิ': 100, 'จำนวนเงินทั้งหมด': 200};
  assert.equal(normalizeRecords([row, {...row}], 'shopee').errorCount, 1);
});
