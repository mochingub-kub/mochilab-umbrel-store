import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {createRequire} from 'node:module';

const runtime = process.env.ZADI_RUNTIME ?? new URL('../app', import.meta.url).pathname;
const base = 'file://' + runtime.replace(/\/$/, '') + '/';
const {parseAffiliate, looksLikeAffiliateCsv, shopeeAffiliateReport, tiktokAffiliateSummary} = await import(new URL('phase4/affiliate.mjs', base));
const XLSX = createRequire(new URL('package.json', base))('xlsx');

const head = ['export_order_id','export_order_status','export_verified_status','export_order_time','export_order_completed_time','export_conversion_completed_time','export_item_id','export_item_name','export_model_id','export_l1_global_category','export_l2_global_category','export_l3_global_category','export_promotion_id','export_price(฿)','export_qty','export_affiliate_name','export_affiliate_username','export_linked_mcn','export_attr_comm_id','export_campaign_partner','export_campaign_type_title','export_purchase_value(฿)','export_refund_amount(฿)','export_order_type','export_item_brand_comm(฿)','export_item_brand_comm_aff(฿)','export_item_brand_comm_rate_aff','export_item_brand_comm_mcn(฿)','export_item_brand_comm_rate_mcn','export_order_brand_comm(฿)','export_order_brand_comm_aff(฿)','export_order_brand_comm_mcn(฿)','export_item_note','export_channel','export_expense(฿)','export_deduction_status','export_deduction_method','export_deduction_time'];
const line = (order, status, day, item, user, channel, sales, comm, expense, verified = 'export_fraud_status_valid') => {
  const v = {export_order_id: order, export_order_status: 'export_order_status_' + status, export_verified_status: verified,
    'export_order_time': day + ' 10:00:00', export_item_id: item, export_model_id: 'm' + item, export_qty: '1',
    export_affiliate_name: user.toUpperCase(), export_affiliate_username: user, export_channel: channel, export_order_type: 'export_direct_order',
    'export_purchase_value(฿)': String(sales), 'export_refund_amount(฿)': '0', 'export_item_brand_comm(฿)': String(comm), 'export_expense(฿)': String(expense)};
  return head.map(name => v[name] ?? '').join(',');
};
const csv = rows => new TextEncoder().encode('﻿' + [head.join(','), ...rows].join('\n'));

test('Shopee affiliate conversion CSV is recognised and summed by affiliate and share channel', () => {
  const bytes = csv([
    line('A1','completed','2026-12-01','1','alice','Facebook',300,60,64),
    line('A1','completed','2026-12-01','2','alice','Facebook',200,40,43),
    line('B1','pending','2026-12-03','1','bob','Line',100,6,7),
    line('C1','cancelled','2026-12-04','1','bob','Line',0,0,0),
    line('D1','pending','2026-12-05','1','eve','Facebook',900,90,96,'export_fraud_status_invalid')]);
  assert.equal(looksLikeAffiliateCsv(bytes, 'SellerConversionReport_1.csv'), true);
  assert.equal(looksLikeAffiliateCsv(new TextEncoder().encode('Order ID,x'), 'orders.csv'), false);
  const report = parseAffiliate(bytes, 'SellerConversionReport_1.csv');
  assert.deepEqual({platform: report.platform, from: report.from, to: report.to, gmv: report.summary.gmvCents}, {platform: 'Shopee Affiliate', from: '2026-12-01', to: '2026-12-05', gmv: 60000});
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE marketing_imports(id TEXT, report TEXT, created TEXT);
    CREATE TABLE marketing_periods(platform TEXT, date_from TEXT, date_to TEXT, id TEXT);`);
  db.prepare("INSERT INTO marketing_imports VALUES('i1',?,'2026-12-15')").run(JSON.stringify(report));
  db.prepare("INSERT INTO marketing_periods VALUES('Shopee Affiliate',?,?,'i1')").run(report.from, report.to);
  const result = shopeeAffiliateReport(db, {from: '2026-12-01', to: '2026-12-31'});
  assert.deepEqual({orders: result.totals.orders, sales: result.totals.salesCents, expense: result.totals.expenseCents, cancelled: result.totals.cancelledOrders, affiliates: result.totals.affiliates},
    {orders: 2, sales: 60000, expense: 11400, cancelled: 1, affiliates: 2});
  assert.deepEqual(result.affiliates.map(r => [r.affiliate, r.orders, r.salesCents]), [['alice', 1, 50000], ['bob', 1, 10000]]);
  assert.deepEqual(result.channels.map(r => r.channel), ['Facebook', 'Line']);
  assert.equal(shopeeAffiliateReport(db, {from: '2026-12-02', to: '2026-12-31'}).totals.salesCents, 10000, 'lines outside the range are left out');
});

test('TikTok affiliate summary XLSX takes its period from the file name', () => {
  const sheet = XLSX.utils.aoa_to_sheet([
    ['GMV จากครีเอเตอร์','สินค้าที่ขายได้จากครีเอเตอร์','การคืนเงิน','วิดีโอ','ไลฟ์สตรีม','ครีเอเตอร์ที่ร่วมงาน','ค่าคอมมิชชั่นโดยประมาณ','ตัวอย่างสินค้าที่จัดส่งแล้ว'],
    ['คำอธิบาย','คำอธิบาย','คำอธิบาย','คำอธิบาย','คำอธิบาย','คำอธิบาย','คำอธิบาย','คำอธิบาย'],
    ['฿1,234.50','7','฿100.00','3','1','5','฿98.76','2']]);
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, 'Sheet 1');
  const bytes = XLSX.write(book, {type: 'array', bookType: 'xlsx'});
  const report = parseAffiliate(bytes, 'Transaction_Analysis_Core_Metrics_20261201-20261214.xlsx');
  assert.deepEqual({platform: report.platform, from: report.from, to: report.to}, {platform: 'TikTok Affiliate', from: '2026-12-01', to: '2026-12-14'});
  assert.deepEqual({gmv: report.totals.gmvCents, commission: report.totals.commissionCents, samples: report.totals.samples, creators: report.totals.creators}, {gmv: 123450, commission: 9876, samples: 2, creators: 5});
  assert.throws(() => parseAffiliate(bytes, 'renamed.xlsx'), /ชื่อไฟล์/);
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE marketing_imports(id TEXT, report TEXT, created TEXT);
    CREATE TABLE marketing_periods(platform TEXT, date_from TEXT, date_to TEXT, id TEXT);`);
  db.prepare("INSERT INTO marketing_imports VALUES('t1',?,'2026-12-15')").run(JSON.stringify(report));
  db.prepare("INSERT INTO marketing_periods VALUES('TikTok Affiliate','2026-12-01','2026-12-14','t1')").run();
  assert.equal(tiktokAffiliateSummary(db, {from: '2026-12-01', to: '2026-12-31'})[0].inside, true);
  assert.equal(tiktokAffiliateSummary(db, {from: '2026-12-05', to: '2026-12-31'})[0].inside, false);
});

test('Other marketing and order files are not taken as affiliate files', () => {
  assert.equal(parseAffiliate(new TextEncoder().encode('Order ID,Order Status\n1,Completed'), 'orders.csv'), null);
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Product ID','Product Name','GMV']]), 'S');
  assert.equal(parseAffiliate(XLSX.write(book, {type: 'array', bookType: 'xlsx'}), 'product.xlsx'), null);
});
