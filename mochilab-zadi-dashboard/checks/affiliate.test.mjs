import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {createRequire} from 'node:module';

const runtime = process.env.ZADI_RUNTIME ?? new URL('../app', import.meta.url).pathname;
const base = 'file://' + runtime.replace(/\/$/, '') + '/';
const {parseAffiliate, looksLikeAffiliateCsv, shopeeAffiliateReport, tiktokAffiliateSummary, tiktokCreatorList} = await import(new URL('phase4/affiliate.mjs', base));
const XLSX = createRequire(new URL('package.json', base))('xlsx');

const head = ['export_order_id','export_order_status','export_verified_status','export_order_time','export_order_completed_time','export_conversion_completed_time','export_item_id','export_item_name','export_model_id','export_l1_global_category','export_l2_global_category','export_l3_global_category','export_promotion_id','export_price(฿)','export_qty','export_affiliate_name','export_affiliate_username','export_linked_mcn','export_attr_comm_id','export_campaign_partner','export_campaign_type_title','export_purchase_value(฿)','export_refund_amount(฿)','export_order_type','export_item_brand_comm(฿)','export_item_brand_comm_aff(฿)','export_item_brand_comm_rate_aff','export_item_brand_comm_mcn(฿)','export_item_brand_comm_rate_mcn','export_order_brand_comm(฿)','export_order_brand_comm_aff(฿)','export_order_brand_comm_mcn(฿)','export_item_note','export_channel','export_expense(฿)','export_deduction_status','export_deduction_method','export_deduction_time'];
const line = (order, status, day, item, user, channel, sales, comm, expense, verified = 'export_fraud_status_valid') => {
  const v = {export_order_id: order, export_order_status: 'export_order_status_' + status, export_verified_status: verified,
    'export_order_time': day + ' 10:00:00', export_item_id: item, export_model_id: 'm' + item, export_qty: '1',
    export_affiliate_name: user.toUpperCase(), export_affiliate_username: user, export_channel: channel, export_order_type: 'export_direct_order',
    'export_purchase_value(฿)': String(sales), 'export_refund_amount(฿)': '0', 'export_item_brand_comm(฿)': String(comm), 'export_expense(฿)': String(expense)};
  return head.map(name => v[name] ?? '').join(',');
};
const csv = rows => new TextEncoder().encode('\uFEFF' + [head.join(','), ...rows].join('\n'));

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

// Shopee changed the labels and the status values of this file to Thai in December 2026.
const thaiHead = ['รหัสคำสั่งซื้อ','สถานะคำสั่งซื้อ','สถานะการยืนยัน','เวลาที่สั่งซื้อ','เวลาที่คำสั่งซื้อสำเร็จ','เวลาตรวจสอบคำสั่งซื้อสำเร็จ','รหัสสินค้า','ชื่อสินค้า','รหัสตัวเลือกสินค้า','L1 หมวดหมู่สากล','L2 หมวดหมู่สากล','L3 หมวดหมู่สากล','รหัสโปรโมชั่น','ราคา(฿)','จำนวน','ชื่อพาร์ทเนอร์','Username พาร์ทเนอร์','MCN ที่ผูกไว้','รหัสการแจกจ่ายคอมมิชชั่น','พาร์ทเนอร์ในแคมเปญ','ประเภทแคมเปญ','มูลค่าที่สั่งซื้อ(฿)','จำนวนเงินคืน(฿)','ประเภทคำสั่งซื้อ','คอมมิชชั่นสินค้าจากผู้ขาย(฿)','คอมมิชชั่นสินค้าจากผู้ขายที่พาร์ทเนอร์ได้รับ(฿)','อัตราคอมมิชชั่นสินค้าจากผู้ขายที่พาร์ทเนอร์ได้รับ','คอมมิชชั่นสินค้าจากผู้ขายที่ MCN ได้รับ(฿)','อัตราคอมมิชชั่นสินค้าจากผู้ขายที่ MCN ได้รับ','คอมมิชชั่นคำสั่งซื้อจากผู้ขาย(฿)','คอมมิชชั่นคำสั่งซื้อจากผู้ขายที่พาร์ทเนอร์ได้รับ(฿)','คอมมิชชั่นคำสั่งซื้อจากผู้ขายที่ MCN ได้รับ(฿)','หมายเหตุสินค้า','ช่องทาง','ค่าใช้จ่าย(฿)','สถานะการชำระเงิน','ช่องทางการชำระเงิน','เวลาที่ชำระค่าคอมมิชชั่นสำเร็จ'];
const thaiWords = {export_order_status_completed: 'สำเร็จ', export_order_status_pending: 'รอดำเนินการ', export_order_status_unpaid: 'ยังไม่ชำระเงิน', export_order_status_cancelled: 'ยกเลิก',
  export_fraud_status_valid: 'ถูกต้อง', export_fraud_status_invalid: 'ไม่ถูกต้อง', export_direct_order: 'คำสั่งซื้อโดยตรง', export_indirect_order: 'คำสั่งซื้อทางอ้อม'};
const toThai = row => row.split(',').map(value => thaiWords[value] ?? value).join(',');
const thaiCsv = rows => new TextEncoder().encode('\uFEFF' + [thaiHead.join(','), ...rows].join('\n'));

test('Shopee affiliate CSV with Thai labels gives the same report as the raw-key file', () => {
  assert.equal(thaiHead.length, head.length);
  const rows = [
    line('A1','completed','2026-12-01','1','alice','Facebook',300,60,64),
    line('A2','pending','2026-12-02','2','alice','Line',200,12,13).replace('export_direct_order','export_indirect_order'),
    line('B1','unpaid','2026-12-03','1','bob','Line',100,6,7),
    line('C1','cancelled','2026-12-04','1','bob','Line',50,0,0),
    line('D1','completed','2026-12-05','1','eve','Facebook',900,90,96,'export_fraud_status_invalid')];
  const thai = thaiCsv(rows.map(toThai));
  assert.equal(looksLikeAffiliateCsv(thai, 'SellerConversionReport_2.csv'), true);
  const report = parseAffiliate(thai, 'SellerConversionReport_2.csv');
  assert.deepEqual(report, parseAffiliate(csv(rows), 'SellerConversionReport_2.csv'));
  assert.equal(report.summary.gmvCents, 60000, 'cancelled and invalid rows are left out');
  assert.deepEqual(report.lines.map(l => l.direct), [true, false, true, true, true]);
});

test('Shopee affiliate CSV stops on a Thai value it does not know', () => {
  const row = toThai(line('A1','completed','2026-12-01','1','alice','Facebook',300,60,64));
  for (const [from, to] of [['สำเร็จ','ยกเลิกบางส่วน'], ['ถูกต้อง','รอตรวจสอบ'], ['คำสั่งซื้อโดยตรง','อื่น ๆ']])
    assert.throws(() => parseAffiliate(thaiCsv([row.replace(from, to)]), 'SellerConversionReport_3.csv'), /ยังไม่รู้จัก/);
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

test('TikTok creator list XLSX keeps one row per creator and adds files inside the range', () => {
  const head = ['ชื่อครีเอเตอร์','GMV จากครีเอเตอร์','GMV ที่มาจาก LIVE ของครีเอเตอร์','GMV ที่มาจากวิดีโอของแอฟฟิลิเอต','การคืนเงิน','คำสั่งซื้อที่ระบุแหล่งที่มา','CTOR','วิดีโอ','เนื้อหาจากสินค้าตัวอย่างทั้งหมด','ตัวอย่างสินค้าที่จัดส่งแล้ว','CTR','ยอดการแสดงผลสินค้า','ยอดการดูวิดีโอ','ค่าคอมมิชชั่นโดยประมาณ'];
  const make = rows => { const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([head, head.map(() => 'คำอธิบาย'), ...rows]), 'Sheet 1'); return XLSX.write(book, {type: 'array', bookType: 'xlsx'}); };
  const first = parseAffiliate(make([
    ['alice','฿1,000.00','฿0.00','฿1,000.00','฿100.00','4','2%','1','1','1','10%','2000','1500','฿150.00'],
    ['bob','฿0.00','฿0.00','฿0.00','฿0.00','0','0%','0','0','0','0%','0','0','฿0.00']]), 'Transaction_Analysis_Creator_List_20261201-20261207.xlsx');
  assert.equal(first.platform, 'TikTok Creators');
  assert.deepEqual(first.creators[0], {creator: 'alice', gmvCents: 100000, liveGmvCents: 0, videoGmvCents: 100000, refundCents: 10000, orders: 4, ctor: 0.02, videos: 1, sampleContent: 1, samples: 1, ctr: 0.1, impressions: 2000, videoViews: 1500, commissionCents: 15000});
  const second = parseAffiliate(make([['alice','฿500.00','฿500.00','฿0.00','฿0.00','1','1%','0','0','0','5%','2000','0','฿50.00']]), 'Transaction_Analysis_Creator_List_20261208-20261214.xlsx');
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE marketing_imports(id TEXT, report TEXT, created TEXT);
    CREATE TABLE marketing_periods(platform TEXT, date_from TEXT, date_to TEXT, id TEXT);`);
  for (const [id, report] of [['c1', first], ['c2', second]]) {
    db.prepare('INSERT INTO marketing_imports VALUES(?,?,?)').run(id, JSON.stringify(report), '2026-12-15');
    db.prepare("INSERT INTO marketing_periods VALUES('TikTok Creators',?,?,?)").run(report.from, report.to, id);
  }
  const both = tiktokCreatorList(db, {from: '2026-12-01', to: '2026-12-14'});
  const alice = both.rows.find(r => r.creator === 'alice');
  assert.deepEqual({inside: both.inside, gmv: alice.gmvCents, orders: alice.orders, impressions: alice.impressions, clicks: alice.clicks, ctr: alice.ctr},
    {inside: true, gmv: 150000, orders: 5, impressions: 4000, clicks: 300, ctr: 0.075});
  const partial = tiktokCreatorList(db, {from: '2026-12-10', to: '2026-12-31'});
  assert.deepEqual({inside: partial.inside, files: partial.files}, {inside: false, files: [{from: '2026-12-08', to: '2026-12-14'}]});
  assert.equal(tiktokCreatorList(db, {from: '2027-01-01', to: '2027-01-31'}), null);
});

test('Other marketing and order files are not taken as affiliate files', () => {
  assert.equal(parseAffiliate(new TextEncoder().encode('Order ID,Order Status\n1,Completed'), 'orders.csv'), null);
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Product ID','Product Name','GMV']]), 'S');
  assert.equal(parseAffiliate(XLSX.write(book, {type: 'array', bookType: 'xlsx'}), 'product.xlsx'), null);
});

test('A Shopee affiliate file for one month joins a longer older file without double counting', async () => {
  const {Marketing} = await import(new URL('phase4/marketing.mjs', base));
  const db = new DatabaseSync(':memory:');
  const marketing = new Marketing({db, write: work => work()});
  let clock = 0;
  const load = (name, rows) => {
    const {job} = marketing.stage(csv(rows), name, {created: `2026-12-30T00:00:0${clock++}.000Z`});
    return {preview: job, done: marketing.confirm(job.id)};
  };
  load('SellerConversionReport_1.csv', [
    line('O1','completed','2026-10-01','1','alice','Facebook',100,10,11),
    line('D1','pending','2026-12-05','1','bob','Line',200,20,22),
    line('D2','pending','2026-12-29','1','bob','Line',300,30,33)]);
  const december = load('SellerConversionReport_2.csv', [
    line('D1','completed','2026-12-05','1','bob','Line',200,20,22),
    line('D2','cancelled','2026-12-29','1','bob','Line',300,30,33),
    line('D3','completed','2026-12-31','1','eve','Facebook',400,40,44)]);
  assert.match(december.preview.warnings[0], /2026-10-01 ถึง 2026-12-29/);
  assert.equal(december.done.active, true);

  const all = shopeeAffiliateReport(db, {from: '2026-10-01', to: '2026-12-31'}).totals;
  assert.deepEqual([all.orders, all.salesCents, all.expenseCents, all.cancelledOrders], [3, 70000, 7700, 1]);
  assert.equal(shopeeAffiliateReport(db, {from: '2026-10-01', to: '2026-10-31'}).totals.salesCents, 10000);

  // An older export that ends earlier would bring back old statuses.
  assert.throws(() => load('SellerConversionReport_3.csv', [
    line('D1','pending','2026-12-02','1','bob','Line',200,20,22),
    line('D2','pending','2026-12-20','1','bob','Line',300,30,33)]), /เพียงบางส่วน/);
  // The next month does not touch the older files.
  load('SellerConversionReport_4.csv', [line('J1','completed','2027-01-02','1','eve','Facebook',500,50,55)]);
  assert.equal(shopeeAffiliateReport(db, {from: '2026-10-01', to: '2027-01-31'}).totals.salesCents, 120000);
});

test('TikTok affiliate files still need to cover the whole older period', async () => {
  const {Marketing} = await import(new URL('phase4/marketing.mjs', base));
  const marketing = new Marketing({db: new DatabaseSync(':memory:'), write: work => work()});
  marketing.db.exec(`INSERT INTO marketing_imports VALUES ('x','h','f.xlsx','TikTok Affiliate','2026-10-01','2026-12-28','b','c','complete','{}');
    INSERT INTO marketing_periods VALUES ('TikTok Affiliate','2026-10-01','2026-12-28','x')`);
  assert.throws(() => marketing.assertNoPartial('TikTok Affiliate', '2026-12-01', '2026-12-31'), /เพียงบางส่วน/);
  assert.doesNotThrow(() => marketing.assertNoPartial('TikTok Affiliate', '2026-10-01', '2026-12-31'));
});
