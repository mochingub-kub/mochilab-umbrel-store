// TikTok sales by order source (Product cards, LIVE, Videos, ...) and creator handle.
// The TikTok order export has "Order Channel" and "Creator Handle". The index reads them from the stored
// original upload files, so files uploaded before this feature also count. Sales and status come from the
// order facts that the rest of the dashboard uses.
import {parseFile} from '../review-20261112/test-source/lib/importer.mjs';
import {salesPeriod} from './sales.mjs';

const schema=`CREATE TABLE IF NOT EXISTS order_attribution(
  order_id TEXT PRIMARY KEY, via TEXT NOT NULL, creator TEXT NOT NULL, job_seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS order_attribution_jobs(job_id TEXT PRIMARY KEY, orders INTEGER NOT NULL, error TEXT);`;

// Index each completed TikTok upload once. A later upload wins for the same order.
export function indexAttribution(db,{originals}={}) {
  db.exec(schema);
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='upload_jobs'").get()) return 0;
  const jobs=db.prepare(`SELECT seq,id,filename FROM upload_jobs WHERE source='tiktok' AND status='complete'
    AND id NOT IN (SELECT job_id FROM order_attribution_jobs) ORDER BY seq`).all();
  if(!jobs.length) return 0;
  const hasOriginals=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='upload_originals'").get();
  const read=hasOriginals?db.prepare('SELECT bytes FROM upload_originals WHERE id=?'):null;
  const upsert=db.prepare(`INSERT INTO order_attribution(order_id,via,creator,job_seq) VALUES(?,?,?,?)
    ON CONFLICT(order_id) DO UPDATE SET via=excluded.via,creator=excluded.creator,job_seq=excluded.job_seq
    WHERE excluded.job_seq>=order_attribution.job_seq`);
  const done=db.prepare('INSERT OR REPLACE INTO order_attribution_jobs(job_id,orders,error) VALUES(?,?,?)');
  let indexed=0;
  for(const job of jobs){
    const bytes=originals?.get(job.id)??read?.get(job.id)?.bytes;
    if(!bytes){done.run(job.id,0,'missing original');continue;}
    let parsed;
    try{parsed=parseFile(new Uint8Array(bytes),job.filename);}
    catch(error){done.run(job.id,0,String(error.message).slice(0,200));continue;}
    db.exec('BEGIN IMMEDIATE');
    try{
      let count=0;
      for(const order of parsed.orders){
        const line=order.lines.find(l=>l.orderChannel)??order.lines[0];
        const creator=order.lines.find(l=>l.creator)?.creator??'';
        if(!line?.orderChannel&&!creator) continue;
        upsert.run(order.orderId,line?.orderChannel||'',creator,job.seq);
        count++;
      }
      done.run(job.id,count,null);
      db.exec('COMMIT');
      indexed+=count;
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  return indexed;
}

export function creatorReport(db,url) {
  const period=salesPeriod(db,url);
  const {from,to}=period;
  db.exec(schema);
  const rows=db.prepare(`SELECT json_extract(f.payload,'$.orderId') AS orderId,
      json_extract(f.payload,'$.salesEligible') AS eligible,json_extract(f.payload,'$.salesCents') AS sales,
      json_extract(f.payload,'$.units') AS units,json_extract(f.payload,'$.orderType') AS type,
      a.via AS via,a.creator AS creator
    FROM report_facts f LEFT JOIN order_attribution a ON a.order_id=json_extract(f.payload,'$.orderId')
    WHERE f.kind='order' AND f.channel='TikTok' AND f.day BETWEEN ? AND ?`).all(from,to);
  const groups=new Map();
  const totals={orders:0,salesCents:0,units:0,samples:0,unknown:0};
  for(const row of rows){
    const sample=row.type==='affiliate_sample';
    if(!row.eligible&&!sample) continue;
    const known=row.via!=null;
    const key=known?row.via+'\u0000'+row.creator:'\u0000unknown';
    if(!groups.has(key)) groups.set(key,{via:known?row.via||'Other':null,creator:known?row.creator:'',orders:0,salesCents:0,units:0,samples:0});
    const group=groups.get(key);
    if(sample||!(row.sales>0)){group.samples++;totals.samples++;}
    else{group.orders++;group.salesCents+=row.sales;group.units+=row.units??0;totals.orders++;totals.salesCents+=row.sales;totals.units+=row.units??0;}
    if(!known) totals.unknown++;
  }
  const list=[...groups.values()].sort((a,b)=>(a.via===null)-(b.via===null)||b.salesCents-a.salesCents||b.samples-a.samples);
  const creators=new Set(list.filter(row=>row.creator).map(row=>row.creator)).size;
  // The last day with TikTok orders in all uploads, so the page can say how far the order data reaches.
  const latestDay=db.prepare(`SELECT MAX(day) AS day FROM report_facts WHERE kind='order' AND channel='TikTok'`).get()?.day??null;
  return {period:{from,to},latestDay,rows:list,totals:{...totals,creators}};
}
