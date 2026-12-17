import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { EveOverlapError } from '../phase1/eve.mjs';
import { sha256 } from '../phase1/store-core.mjs';
import { ReversalUploadError } from '../phase1/sales-file.mjs';
import { marketplaceZeroValue,statusFor } from '../review-20261112/test-source/lib/engine.mjs';

export const limit=8*1024*1024;
const pending=['queued','staging','rebuild'];
const checks=['ready',...pending];
export class UploadError extends Error {
  constructor(message,status=400) { super(message); this.status=status; }
}
function format(row) {
  return {...JSON.parse(row.summary),id:row.id,seq:row.seq,filename:row.filename,source:row.source,
    status:row.status,created:row.created,cursor:row.cursor,total:row.total,failure:row.failure,download:true};
}
function preview(parsed,rules) {
  const issues=parsed.errors.slice(0,100);
  if (!parsed.orderCount && !issues.length) issues.push({row:0,message:'ไฟล์ไม่มีรายการที่นำเข้าได้'});
  const cancelledRows=parsed.orders.filter(o=>statusFor(o.channel,o.lines[0].status).cancelled===1)
    .slice(0,100).map(o=>({row:o.lines[0].sourceRow,message:'ออเดอร์ยกเลิก'}));
  const zero=parsed.orders.filter(order=>{
    const flags=statusFor(order.channel,order.lines[0].status,rules);
    return flags.sales===1&&!flags.cancelled;
  }).map(order=>marketplaceZeroValue(order,rules)).filter(Boolean);
  return {...(rules.marketplaceZeroValueTypes&&['shopee','tiktok'].includes(parsed.source)?{
      affiliateSampleOrders:zero.filter(row=>row.orderType==='affiliate_sample').length,
      freeGiftLines:zero.reduce((total,row)=>total+row.freeGiftLines,0)}:{}),from:parsed.from,to:parsed.to,rowCount:parsed.rowCount,skipped:parsed.skipped,
    warnings:parsed.review.warnings,cancelledOrders:parsed.review.cancelledOrders,returnReviewOrders:parsed.review.returnReviewOrders,
    cancelledRows,skippedRows:parsed.skippedRows??[],errors:issues,errorCount:Math.max(parsed.errorCount,issues.length)};
}

export class Uploads {
  constructor(store,{originals,schema}={}) {
    this.store=store;
    this.db=store.db;
    this.originals=originals;
    if(!originals) this.db.exec(schema??readFileSync(new URL('./uploads.sql',import.meta.url),'utf8'));
    this.cached=null;
  }

  stage(bytes,filename,{created=new Date().toISOString()}={}) {
    if (!Buffer.isBuffer(bytes)||bytes.byteLength>limit) throw new UploadError('ไฟล์ใหญ่เกิน 8 MB กรุณาแยกช่วงวันที่',413);
    if (!filename||filename.length>255||/[\/\\\u0000-\u001f\u007f]/.test(filename)||!/\.(csv|xlsx)$/i.test(filename)) {
      throw new UploadError('เลือกไฟล์ยอดขาย .csv หรือ .xlsx ที่มีชื่อไฟล์ถูกต้อง');
    }
    const hash=sha256(bytes);
    const existing=this.db.prepare('SELECT * FROM upload_jobs WHERE sha256=?').get(hash);
    if (existing) return this.returnExisting(existing);
    const batch=this.db.prepare('SELECT id FROM import_batches WHERE sha256=?').get(hash)?.id??null;
    const {revision:fieldRevision,rules}=this.store.currentRules();
    let source=null,total=0,summary;
    try {
      const parsed=this.store.parseUpload(bytes,filename,rules);
      source=parsed.source;
      total=parsed.orderCount;
      summary=preview(parsed,rules);
      if(!batch&&source==='eve'&&this.store.eveOverlap(parsed.from,parsed.to)){
        summary.errors.unshift({row:0,message:'ช่วงรายงาน EVE AND BOY ซ้อนกับไฟล์ที่นำเข้าแล้ว'});
        summary.errorCount++;
      }
      const cutoff=this.store.cutoff();
      if (!batch && cutoff && parsed.from && summary.errors.length<100 &&
          (source==='eve'?this.store.archiveLocked(parsed.orders):parsed.from<=cutoff)) {
        summary.errors.push({row:0,message:'ไฟล์มีวันที่อยู่ในข้อมูลย้อนหลังที่ล็อกไว้ กรุณาแยกไฟล์เฉพาะช่วงหลังข้อมูลย้อนหลัง'});
        summary.errorCount++;
      }
      this.cached={hash,orders:parsed.orders};
    } catch (error) {
      summary={errors:[{row:0,message:error.message}],errorCount:1};
    }
    const id=randomUUID();
    return this.store.write(()=>{
      const retry=this.db.prepare('SELECT * FROM upload_jobs WHERE sha256=?').get(hash);
      if (retry) return this.existingInsideWrite(retry);
      const status=batch?'complete':summary.errorCount?'invalid':'ready';
      const existingBatch=this.db.prepare('SELECT id FROM import_batches WHERE sha256=?').get(hash)?.id??batch;
      const finalStatus=existingBatch?'complete':status;
      const row=this.db.prepare(`INSERT INTO upload_jobs(id,sha256,filename,source,created,status,summary,total,cursor,batch)
        VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING *`)
        .get(id,hash,filename,source,created,finalStatus,JSON.stringify({...summary,fieldRevision}),total,existingBatch?total:0,existingBatch);
      if(this.originals) this.originals.set(id,bytes);
      else this.db.prepare('INSERT INTO upload_originals VALUES (?,?)').run(id,bytes);
      return {job:format(row),duplicate:existingBatch!==null};
    });
  }

  returnExisting(row) {
    return this.store.write(()=>this.existingInsideWrite(this.current(row.id)));
  }
  existingInsideWrite(row) {
    if (row.status!=='cancelled') return {job:format(row),duplicate:true};
    const reopened=this.db.prepare("UPDATE upload_jobs SET status='ready',cursor=0,failure=NULL WHERE id=? RETURNING *").get(row.id);
    return {job:format(reopened),duplicate:false,restarted:true};
  }

  history(before=Number.MAX_SAFE_INTEGER) {
    if (!Number.isSafeInteger(before)||before<1) throw new UploadError('เลขหน้าประวัติไม่ถูกต้อง');
    const rows=this.db.prepare('SELECT * FROM upload_jobs WHERE seq<? ORDER BY seq DESC LIMIT 26').all(before);
    const page=rows.slice(0,25);
    return {jobs:page.map(format),next:rows.length>25?page.at(-1).seq:null};
  }
  active() {
    return this.db.prepare("SELECT * FROM upload_jobs WHERE status IN ('ready','queued','staging','rebuild') ORDER BY seq").all().map(format);
  }
  current(id) {
    const row=this.db.prepare('SELECT * FROM upload_jobs WHERE id=?').get(id);
    if (!row) throw new UploadError('ไม่พบไฟล์ในประวัติ',404);
    return row;
  }
  get(id) { return format(this.current(id)); }

  confirm(id) {
    return this.store.write(()=>{
      const row=this.current(id);
      if (row.status!=='ready') {
        if ([...pending,'complete'].includes(row.status)) return format(row);
        throw new UploadError('ยืนยันได้เฉพาะไฟล์ที่ผ่านการตรวจ',409);
      }
      return format(this.db.prepare("UPDATE upload_jobs SET status='queued' WHERE id=? RETURNING *").get(id));
    });
  }
  cancel(id) {
    return this.store.write(()=>{
      const row=this.current(id);
      if (row.status==='cancelled') return format(row);
      if (!checks.includes(row.status)) throw new UploadError('งานนี้เสร็จแล้วหรือยกเลิกไม่ได้',409);
      this.db.prepare('DELETE FROM upload_staged_orders WHERE id=?').run(id);
      return format(this.db.prepare("UPDATE upload_jobs SET status='cancelled' WHERE id=? RETURNING *").get(id));
    });
  }
  original(id) {
    const row=this.current(id);
    const bytes=this.originals?this.originals.get(id):this.db.prepare('SELECT bytes FROM upload_originals WHERE id=?').get(id)?.bytes;
    if (!bytes) throw new UploadError('ไม่พบไฟล์ต้นฉบับ',404);
    return {filename:row.filename,bytes:Buffer.from(bytes)};
  }

  tick() {
    let running, workingId;
    try {
      running=this.store.write(()=>{
        const row=this.db.prepare(`SELECT * FROM upload_jobs WHERE status IN ('queued','staging','rebuild')
          ORDER BY CASE status WHEN 'queued' THEN 1 ELSE 0 END, seq LIMIT 1`).get();
        if (!row) return null;
        workingId=row.id;
        if (row.status==='rebuild') return row;
        const orders=this.ordersFor(row);
        // Persist a bounded number of orders and lines in one step.
        const insert=this.db.prepare('INSERT INTO upload_staged_orders VALUES (?,?,?)');
        let lines=0;
        let cursor=row.cursor;
        for (;cursor<orders.length&&cursor-row.cursor<100;cursor++) {
          const order=orders[cursor];
          if (lines&&lines+order.lines.length>400) break;
          insert.run(row.id,cursor,JSON.stringify(order));
          lines+=order.lines.length;
        }
        const status=cursor===orders.length?'rebuild':'staging';
        this.db.prepare('UPDATE upload_jobs SET cursor=?,status=? WHERE id=?').run(cursor,status,row.id);
        return null;
      });
    } catch (error) {
      // A corrupted original can block this queue. Fail that job and keep the others moving.
      if (!workingId||error.code?.startsWith('ERR_SQLITE')) throw error;
      this.fail(workingId,'อ่านไฟล์เดิมไม่สำเร็จ กรุณาตรวจไฟล์แล้วอัปโหลดฉบับใหม่');
      return;
    }
    if (!running) return;
    try {
      const orders=this.db.prepare('SELECT payload FROM upload_staged_orders WHERE id=? ORDER BY position').all(running.id)
        .map(row=>JSON.parse(row.payload));
      if (orders.length!==running.total) throw new Error('Staged order count mismatch');
      if (this.store.archiveLocked(orders)) {
        this.fail(running.id,'ไฟล์มีวันที่อยู่ในข้อมูลย้อนหลังที่ล็อกไว้ กรุณาแยกไฟล์เฉพาะช่วงหลังข้อมูลย้อนหลัง');
        return;
      }
      this.store.publishUpload({hash:running.sha256,filename:running.filename,source:running.source,orders,fieldRevision:JSON.parse(running.summary).fieldRevision},batch=>{
        if (this.current(running.id).status!=='rebuild') throw new UploadError('งานนี้ยกเลิกแล้ว',409);
        this.db.prepare("UPDATE upload_jobs SET status='complete',batch=? WHERE id=?").run(batch,running.id);
        this.db.prepare('DELETE FROM upload_staged_orders WHERE id=?').run(running.id);
      });
    } catch (error) {
      this.fail(running.id,error instanceof ReversalUploadError||error instanceof EveOverlapError?error.message:
        'ตรวจยอดแล้วพบข้อมูลไม่ตรงกัน กรุณาตรวจไฟล์ต้นฉบับก่อนอัปโหลดใหม่ ยอดขายเดิมยังแสดงอยู่');
    }
  }
  ordersFor(row) {
    if (this.cached?.hash!==row.sha256) {
      const bytes=this.original(row.id).bytes;
      if (sha256(bytes)!==row.sha256) throw new Error('Original changed');
      const revision=JSON.parse(row.summary).fieldRevision;
      const saved=revision===undefined?null:this.db.prepare('SELECT payload FROM rules_history WHERE revision=?').get(revision);
      if(revision!==undefined&&!saved) throw new Error('Import field rules missing');
      const rules=saved?JSON.parse(saved.payload):{};
      const parsed=this.store.parseUpload(bytes,row.filename,rules);
      if (parsed.errorCount||parsed.orderCount!==row.total) throw new Error('Preview changed');
      this.cached={hash:row.sha256,orders:parsed.orders};
    }
    return this.cached.orders;
  }
  fail(id,message) {
    this.store.write(()=>{
      if (!pending.includes(this.current(id).status)) return;
      this.db.prepare("UPDATE upload_jobs SET status='failed',failure=? WHERE id=?").run(message,id);
      this.db.prepare('DELETE FROM upload_staged_orders WHERE id=?').run(id);
    });
  }
}
