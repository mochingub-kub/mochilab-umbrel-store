import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';

const runtime = process.env.ZADI_RUNTIME ?? new URL('../app', import.meta.url).pathname;
const base = 'file://' + runtime.replace(/\/$/, '') + '/';
const {indexAttribution, creatorReport} = await import(new URL('phase4/attribution.mjs', base));

const header = ['Order ID', 'Order Status', 'Order Substatus', 'Cancelation/Return Type', 'Normal or Pre-order', 'SKU ID', 'Seller SKU', 'Product Name', 'Variation', 'Quantity', 'Sku Quantity of return', 'SKU Unit Original Price', 'SKU Subtotal Before Discount', 'SKU Platform Discount', 'SKU Seller Discount', 'SKU Subtotal After Discount', 'Shipping Fee After Discount', 'Original Shipping Fee', 'Shipping Fee Seller Discount', 'Shipping Fee Platform Discount', 'Payment platform discount', 'Taxes', 'Order Amount', 'Order Refund Amount', 'Created Time', 'Paid Time', 'RTS Time', 'Shipped Time', 'Delivered Time', 'Cancelled Time', 'Cancel By', 'Cancel Reason', 'Fulfillment Type', 'Warehouse Name', 'Tracking ID', 'Delivery Option', 'Shipping Provider Name', 'Buyer Message', 'Buyer Username', 'Recipient', 'Phone #', 'Zipcode', 'Country', 'Province', 'District', 'Districts', 'Detail Address', 'Additional address information', 'Payment Method', 'Weight(kg)', 'Product Category', 'Package ID', 'Seller Note', 'Checked Status', 'Checked Marked by', 'Order Channel', 'Creator Handle', 'Request Tax Invoice', 'Tax Info - Buyer Tax ID', 'Tax Info - Type', 'Tax Info - Full Name of Buyer', 'Tax Info - Email', 'Tax Info - Phone Number', 'Tax Info - Registered Address', 'Tax Info - Address Type'];
const values = {'Order Status':'Completed','Seller SKU':'SKU-A','Product Name':'Test product','Quantity':'1','Created Time':'11/05/2026 10:00:00 AM'};
const row = (id, channel, creator, amount) => header.map(name => ({...values, 'Order ID':id, 'SKU Unit Original Price':String(amount), 'SKU Subtotal Before Discount':String(amount), 'SKU Subtotal After Discount':String(amount), 'Order Amount':String(amount), 'Order Refund Amount':'0', 'Order Channel':channel, 'Creator Handle':creator})[name] ?? (/Discount|Fee|Taxes|Amount|Price|Subtotal|return|Weight/.test(name) ? '0' : ''));
const csv = rows => new TextEncoder().encode([header, ...rows].map(r => r.join(',')).join('\n'));

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE sales_day_channel(day TEXT, channel TEXT);
    INSERT INTO sales_day_channel VALUES('2026-11-30','TikTok');
    CREATE TABLE report_facts(kind TEXT, channel TEXT, day TEXT, payload TEXT);
    CREATE TABLE upload_jobs(seq INTEGER PRIMARY KEY, id TEXT, filename TEXT, source TEXT, status TEXT);`);
  const fact = db.prepare("INSERT INTO report_facts VALUES('order','TikTok','2026-11-05',?)");
  fact.run(JSON.stringify({orderId:'T1', salesEligible:true, salesCents:30000, units:1}));
  fact.run(JSON.stringify({orderId:'T2', salesEligible:true, salesCents:10000, units:1}));
  fact.run(JSON.stringify({orderId:'T3', salesEligible:false, salesCents:0, units:1, orderType:'affiliate_sample'}));
  fact.run(JSON.stringify({orderId:'T4', salesEligible:true, salesCents:5000, units:2}));
  fact.run(JSON.stringify({orderId:'T5', salesEligible:false, salesCents:9000, units:1}));
  return db;
}

test('TikTok order source and creator are indexed from the stored export and grouped by creator', () => {
  const db = fixture();
  db.exec("INSERT INTO upload_jobs VALUES(1,'j1','orders.csv','tiktok','complete')");
  const originals = new Map([['j1', csv([row('T1','Videos','creator_a',300), row('T2','LIVE','shop_live',100), row('T3','Product cards','',0)])]]);
  assert.equal(indexAttribution(db, {originals}), 3);
  assert.equal(indexAttribution(db, {originals}), 0, 'each upload is indexed only once');
  const report = creatorReport(db, new URL('http://x/?from=2026-11-01&to=2026-11-30'));
  const video = report.rows.find(r => r.creator === 'creator_a');
  assert.deepEqual({via:video.via, orders:video.orders, salesCents:video.salesCents}, {via:'Videos', orders:1, salesCents:30000});
  assert.equal(report.rows.find(r => r.via === 'Product cards').samples, 1);
  const unknown = report.rows.at(-1);
  assert.equal(unknown.via, null, 'orders without a TikTok export row are listed last as unknown');
  assert.equal(unknown.orders, 1);
  assert.deepEqual({orders:report.totals.orders, salesCents:report.totals.salesCents, samples:report.totals.samples, unknown:report.totals.unknown, creators:report.totals.creators},
    {orders:3, salesCents:45000, samples:1, unknown:1, creators:2});
});

test('TikTok source report says the last day that has TikTok orders', () => {
  const db = fixture();
  db.prepare("INSERT INTO report_facts VALUES('order','TikTok','2026-11-14',?)").run(JSON.stringify({orderId:'T6', salesEligible:true, salesCents:100, units:1}));
  db.prepare("INSERT INTO report_facts VALUES('order','Shopee','2026-11-20',?)").run(JSON.stringify({orderId:'S1', salesEligible:true, salesCents:100, units:1}));
  assert.equal(creatorReport(db, new URL('http://x/?from=2026-11-01&to=2026-11-10')).latestDay, '2026-11-14', 'latest day is for all TikTok uploads, not the selected range');
});

test('A later TikTok upload replaces the source of the same order', () => {
  const db = fixture();
  db.exec("INSERT INTO upload_jobs VALUES(1,'j1','a.csv','tiktok','complete'),(2,'j2','b.csv','tiktok','complete')");
  const originals = new Map([['j1', csv([row('T1','Product cards','',300)])], ['j2', csv([row('T1','Videos','creator_b',300)])]]);
  indexAttribution(db, {originals});
  assert.deepEqual({...db.prepare("SELECT via,creator FROM order_attribution WHERE order_id='T1'").get()}, {via:'Videos', creator:'creator_b'});
});
