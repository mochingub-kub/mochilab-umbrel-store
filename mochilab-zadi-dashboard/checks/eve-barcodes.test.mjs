import assert from 'node:assert/strict';
import test from 'node:test';

const runtime = (process.env.ZADI_RUNTIME ?? new URL('../app', import.meta.url).pathname).replace(/\/$/, '') + '/';
const {parseEve, EVE_BARCODES} = await import(new URL('phase1/eve.mjs', 'file://' + runtime));

const header = ['Trans Date','Brand Code','Store Code','PRODUCT_CODE','PRODUCT_NAME','PRODUCT_STATUS','RSP','QTY','NETSALES','UNIT_PRICE'];
const sheet = rows => [{name: 'Sales Report', rows: [['Date: 2026-12-01 to 2026-12-16'], ['Brand: ZADI&JO'], ['Store: All Stores'], [], header, ...rows]}];
const row = (code, day = '2026-12-13') => [day, 'ZADI&JO', '05_ZPL', code, 'ZADI&JO-Example', 'ACTIVE', 390, 1, 319, 319];
const catalog = new Set(Object.values(EVE_BARCODES));
const lookup = sku => catalog.has(sku) ? {sku, name: sku} : null;

test('a new EVE barcode maps to its catalog SKU without an earlier EVE import', () => {
  const parsed = parseEve(sheet([row('8859762805765'), row('8858992294882', '2026-12-14')]), lookup,
    new Map(Object.entries(EVE_BARCODES)));
  assert.equal(parsed.errorCount, 0);
  assert.deepEqual(parsed.orders.map(o => o.lines[0].sku), ['MUP0001', 'FR0001']);
});

test('a link learned from imported EVE rows wins over the fixed table', () => {
  const codes = new Map([...Object.entries(EVE_BARCODES), ['8858992294882', 'FR0002']]);
  assert.equal(parseEve(sheet([row('8858992294882')]), lookup, codes).orders[0].lines[0].sku, 'FR0002');
});

test('the cleansing gel barcode maps to the original gel SC0001', () => {
  assert.equal(EVE_BARCODES['8859301601803'], 'SC0001');
});

test('an unknown barcode is still rejected', () => {
  const parsed = parseEve(sheet([row('8859301601899')]), lookup, new Map(Object.entries(EVE_BARCODES)));
  assert.equal(parsed.errorCount, 1);
  assert.match(parsed.errors[0].message, /ไม่พบรหัสสินค้า/);
});

test('every fixed barcode points to a single-product SKU code', () => {
  for (const [code, sku] of Object.entries(EVE_BARCODES)) {
    assert.match(code, /^88[56]\d{10}$/);
    assert.match(sku, /^(FR|MUC|MUL|MUP|SC)\d{4}$/);
  }
});
