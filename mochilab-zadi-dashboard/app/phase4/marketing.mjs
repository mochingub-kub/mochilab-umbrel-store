import {readSync} from '../phase1/read-query.mjs';
import {randomUUID} from 'node:crypto';
import {sha256} from '../phase1/store-core.mjs';
import {parseInsights,parseShopeeDaily,validateInsightsFile} from '../review-20261112/test-source/lib/insights-engine.mjs';

import {MarketingError,marketingReads,monthlyMarketingReads} from './marketing-report.mjs';
import {AFFILIATE_PLATFORMS,looksLikeAffiliateCsv,parseAffiliate} from './affiliate.mjs';
export {MarketingError};
const schema=`
CREATE TABLE IF NOT EXISTS marketing_imports (
 id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, filename TEXT NOT NULL,
 platform TEXT NOT NULL, date_from TEXT NOT NULL, date_to TEXT NOT NULL,
 basis TEXT NOT NULL, created TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('preview','complete')),
 report TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS marketing_originals (
 id TEXT PRIMARY KEY REFERENCES marketing_imports(id), bytes BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS marketing_periods (
 platform TEXT NOT NULL, date_from TEXT NOT NULL, date_to TEXT NOT NULL,
 id TEXT UNIQUE NOT NULL REFERENCES marketing_imports(id),
 PRIMARY KEY(platform,date_from,date_to)
) WITHOUT ROWID;
`;

export class Marketing {
  constructor(store,{originals}={}) {
    this.store=store;
    this.db=store.db;
    this.originals=originals;
    this.dailyCache=new Map();
    if(!originals) this.db.exec(schema);
  }
  row(id) {
    const row=this.db.prepare('SELECT * FROM marketing_imports WHERE id=?').get(id);
    if (!row) throw new MarketingError('ไม่พบรายการนำเข้าการตลาด',404);
    return row;
  }
  covered(row) {
    return this.db.prepare(`SELECT i.filename,p.date_from AS "from",p.date_to AS "to"
      FROM marketing_periods p JOIN marketing_imports i USING(id)
      WHERE p.platform=? AND p.date_from>=? AND p.date_to<=? AND p.id<>? ORDER BY p.date_from`)
      .all(row.platform,row.date_from,row.date_to,row.id);
  }
  partial(platform,from,to) {
    return this.db.prepare(`SELECT date_from,date_to FROM marketing_periods
      WHERE platform=? AND date_from<=? AND date_to>=? AND (date_from<? OR date_to>?) ORDER BY date_from`)
      .all(platform,to,from,from,to);
  }
  // Shopee gives only about three months of affiliate history, so a new file cannot always cover a long older one.
  // Its report merges the files by order item and the newest file wins, so a file that starts inside an older period
  // and ends on the same day or later is safe. A file that ends earlier would bring back older order statuses.
  assertNoPartial(platform,from,to) {
    const conflict=this.partial(platform,from,to)
      .find(row=>platform!==AFFILIATE_PLATFORMS.Shopee||row.date_to>to);
    if (conflict) throw new MarketingError(
      `ช่วงไฟล์ทับข้อมูล ${conflict.date_from} ถึง ${conflict.date_to} เพียงบางส่วน กรุณาใช้ไฟล์ที่ครอบคลุมช่วงเดิมทั้งหมดหรือเลือกช่วงที่ไม่ทับกัน`,409);
  }
  get(id) {
    const row=this.row(id);
    const report=JSON.parse(row.report);
    return {id,filename:row.filename,status:row.status,platform:row.platform,from:row.date_from,to:row.date_to,
      basis:row.basis,created:row.created,active:!!this.db.prepare('SELECT id FROM marketing_periods WHERE id=?').get(id),
      replaces:row.status==='preview'?this.covered(row):[],summary:report.summary,products:report.products.length,
      warnings:row.status==='preview'&&row.platform===AFFILIATE_PLATFORMS.Shopee
        ?[...this.partial(row.platform,row.date_from,row.date_to).map(old=>
          `วันที่ซ้ำกับไฟล์เดิม ${old.date_from} ถึง ${old.date_to} ระบบใช้ข้อมูลจากไฟล์ใหม่แทนรายการเดิม ไม่นับซ้ำ`),...report.warnings]
        :report.warnings};
  }
  stage(bytes,filename,{created=new Date().toISOString(),allowUnrecognized=false}={}) {
    if (!filename||filename.length>240||/[\/\\\u0000-\u001f\u007f]/.test(filename)) throw new MarketingError('ชื่อไฟล์การตลาดไม่ถูกต้อง');
    const buffer=new Uint8Array(bytes);
    const affiliateCsv=looksLikeAffiliateCsv(buffer,filename);
    if (affiliateCsv&&(!buffer.byteLength||buffer.byteLength>8*1024*1024)) throw new MarketingError('ไฟล์ต้องไม่เกิน 8 MB');
    if (!affiliateCsv) try { validateInsightsFile(buffer,filename); } catch (error) { throw new MarketingError(error.message); }
    const hash=sha256(buffer);
    const lookup=this.db.prepare('SELECT id FROM marketing_imports WHERE hash=?');
    const existing=lookup.get(hash);
    if (existing) return {job:this.get(existing.id),duplicate:true};
    let report;
    try { report=parseAffiliate(buffer,filename)??(affiliateCsv?null:parseInsights(buffer,filename,{allowUnrecognized})); }
    catch (error) { throw new MarketingError(error.message); }
    if (!report) return null;
    return this.store.write(()=>{
      const retry=lookup.get(hash);
      if (retry) return {job:this.get(retry.id),duplicate:true};
      this.assertNoPartial(report.platform,report.from,report.to);
      const id=randomUUID();
      this.db.prepare(`INSERT INTO marketing_imports VALUES (?,?,?,?,?,?,?,?,'preview',?)`)
        .run(id,hash,filename,report.platform,report.from,report.to,report.basis,created,JSON.stringify(report));
      if(this.originals) this.originals.set(id,buffer);
      else this.db.prepare('INSERT INTO marketing_originals VALUES (?,?)').run(id,buffer);
      return {job:this.get(id),duplicate:false};
    });
  }
  confirm(id) {
    return this.store.write(()=>{
      const row=this.row(id);
      if (row.status==='complete') return this.get(id);
      this.assertNoPartial(row.platform,row.date_from,row.date_to);
      this.db.prepare('DELETE FROM marketing_periods WHERE platform=? AND date_from>=? AND date_to<=?')
        .run(row.platform,row.date_from,row.date_to);
      this.db.prepare('INSERT INTO marketing_periods VALUES (?,?,?,?)').run(row.platform,row.date_from,row.date_to,id);
      this.db.prepare("UPDATE marketing_imports SET status='complete' WHERE id=?").run(id);
      return this.get(id);
    });
  }
  // The Data page sends .xlsx files and Shopee affiliate .csv files here first.
  claims(bytes,filename) {
    return /\.xlsx$/i.test(filename??'')||looksLikeAffiliateCsv(bytes,filename);
  }
  history() {
    return this.db.prepare('SELECT id FROM marketing_imports ORDER BY created DESC,rowid DESC LIMIT 100').all().map(row=>this.get(row.id));
  }
  original(id) {
    const row=this.row(id);
    const bytes=this.originals?this.originals.get(id):this.db.prepare('SELECT bytes FROM marketing_originals WHERE id=?').get(id)?.bytes;
    if (!bytes) throw new MarketingError('ไม่พบไฟล์ต้นฉบับ',404);
    return {filename:row.filename,bytes};
  }
  shopeeDaily({from,to}) {
    const sources=this.db.prepare(`SELECT p.id,p.date_from,p.date_to,i.basis
      FROM marketing_periods p JOIN marketing_imports i USING(id)
      WHERE p.platform='Shopee' AND p.date_from<=? AND p.date_to>=? ORDER BY p.date_from`).all(to,from);
    const points=new Map();
    const coverage=[];
    const unavailable=[];
    for(const row of sources){
      let daily=this.dailyCache.get(row.id);
      if(daily===undefined){
        const bytes=this.originals?this.originals.get(row.id):
          this.db.prepare('SELECT bytes FROM marketing_originals WHERE id=?').get(row.id)?.bytes;
        try{
          daily=bytes?parseShopeeDaily(bytes,{basis:row.basis,from:row.date_from,to:row.date_to}):[];
        }catch{
          daily=[];
        }
        this.dailyCache.set(row.id,daily);
        if(this.dailyCache.size>24) this.dailyCache.delete(this.dailyCache.keys().next().value);
      }
      const period={from:row.date_from,to:row.date_to};
      if(daily.length) coverage.push(period);
      else unavailable.push(period);
      for(const point of daily) if(point.date>=from&&point.date<=to) points.set(point.date,point);
    }
    const series=[];
    for(let t=Date.parse(from),end=Date.parse(to);t<=end;t+=86400000){
      const date=new Date(t).toISOString().slice(0,10);
      const missing=coverage.some(period=>period.from<=date&&period.to>=date)?0:null;
      series.push(points.get(date)??{date,orders:missing,visitors:missing,clicks:missing});
    }
    return {series,unavailable};
  }
  monthly(platform) {
    return readSync(this.db,monthlyMarketingReads(platform));
  }
  report(url,{includeSourceReports=false}={}) {
    return readSync(this.db,marketingReads(url,{includeSourceReports}));
  }
}
