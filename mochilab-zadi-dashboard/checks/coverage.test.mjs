// Data coverage: month cells, gaps and the "through" dates on synthetic data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
const runtime = process.env.ZADI_RUNTIME ?? new URL('../app', import.meta.url).pathname;
const {dataCoverage} = await import(new URL('phase4/coverage.mjs', 'file://' + runtime.replace(/\/$/, '') + '/'));

function fixture(){
  const db=new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE source_orders(id INTEGER PRIMARY KEY, source TEXT, channel TEXT, order_id TEXT, day TEXT, batch TEXT, metadata TEXT);
    CREATE TABLE marketing_periods(platform TEXT, date_from TEXT, date_to TEXT, PRIMARY KEY(platform,date_from,date_to));`);
  const order=db.prepare('INSERT INTO source_orders(source,channel,order_id,day,batch) VALUES (?,?,?,?,?)');
  // Shopee: October from the 2nd to the 30th (within tolerance), November to the 29th.
  order.run('shopee','Shopee','s1','2026-10-02','b1');order.run('shopee','Shopee','s2','2026-10-30','b1');
  order.run('shopee','Shopee','s3','2026-11-01','b2');order.run('shopee','Shopee','s4','2026-11-29','b2');
  // TikTok: only October, so November is missing.
  order.run('tiktok','TikTok','t1','2026-10-01','b3');order.run('tiktok','TikTok','t2','2026-10-31','b3');
  const period=db.prepare('INSERT INTO marketing_periods VALUES (?,?,?)');
  period.run('Shopee','2026-10-01','2026-10-25');period.run('Shopee','2026-11-01','2026-11-30');
  period.run('Shopee Affiliate','2026-12-01','2026-12-14');
  return db;
}

test('coverage marks full, partial, missing and pending months', () => {
  const c=dataCoverage(fixture(),{today:'2026-12-15'});
  assert.deepEqual(c.months,['2026-10','2026-11','2026-12']);
  const rows=Object.fromEntries(c.groups.flatMap(g=>g.rows).map(r=>[r.key,r]));
  assert.equal(rows.shopee.cells['2026-10'].state,'full');
  assert.equal(rows.shopee.cells['2026-11'].state,'full');
  assert.equal(rows.shopee.cells['2026-12'].state,'pending');
  assert.equal(rows.tiktok.cells['2026-11'].state,'missing');
  assert.equal(rows['shopee-mkt'].cells['2026-10'].state,'partial');
  assert.deepEqual(rows['shopee-mkt'].cells['2026-10'].missing,[{from:'2026-10-26',to:'2026-10-31'}]);
  assert.equal(rows['tiktok-mkt'].cells['2026-10'].state,'none');
  assert.equal(rows['shopee-aff'].cells['2026-12'].state,'full');
  assert.equal(c.salesThrough,'2026-10-31');
  assert.equal(c.salesNewest,'2026-11-29');
  assert.equal(c.marketingThrough,'2026-11-30');
  assert.equal(c.affiliateLatest,'2026-12-14');
});

test('a data set that starts mid-month is not missing the days before it', () => {
  const db=fixture();
  db.prepare('INSERT INTO source_orders(source,channel,order_id,day,batch) VALUES (?,?,?,?,?)').run('eve','EVE AND BOY','e1','2026-11-20','b9');
  db.prepare('INSERT INTO source_orders(source,channel,order_id,day,batch) VALUES (?,?,?,?,?)').run('eve','EVE AND BOY','e2','2026-11-30','b9');
  const eve=dataCoverage(db,{today:'2026-12-15'}).groups[0].rows.find(r=>r.key==='eve');
  assert.equal(eve.cells['2026-10'].state,'none');
  assert.equal(eve.cells['2026-11'].state,'full');
});
