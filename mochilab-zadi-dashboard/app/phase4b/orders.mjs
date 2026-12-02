import {channelWhere} from '../phase1/channel-scope.mjs';
import {salesPeriod} from '../phase4/sales.mjs';

export const bad=(message,status=400)=>Object.assign(new Error(message),{status});
const orderId="json_extract(f.payload,'$.orderId')";
const orderStatus="json_extract(f.payload,'$.status')";
const canonical="json_extract(f.payload,'$.canonical')";
const maxPage=Number.MAX_SAFE_INTEGER;
const pageSize=25;

function filters(db,url) {
  const {searchParams:p}=url;
  const normalized=new URL(url);
  for (const key of ['from','to','channel']) if (p.get(key)==='') normalized.searchParams.delete(key);
  const period=salesPeriod(db,normalized);
  const terms=Object.fromEntries(['order','sku','status','check','type'].map(key=>[key,(p.get(key)??'').trim()]));
  if (Object.values(terms).some(term=>term.length>150)) throw bad('ตัวกรองยาวเกิน 150 ตัวอักษร');
  if(!['','returns','sku','zort'].includes(terms.check)) throw bad('เลือกประเภทรายการตรวจสอบจากรายการ');
  if(!['','affiliate_sample','has_free_gift'].includes(terms.type)) throw bad('เลือกประเภทออเดอร์จากรายการ');
  const page=Number(p.get('page')??1);
  if (!Number.isSafeInteger(page)||page<1||page>Math.floor(maxPage/pageSize)) throw bad('เลขหน้าไม่ถูกต้อง');
  return {period,terms,page};
}
const search=` AND (?='' OR instr(lower(${orderId}),lower(?))>0)
  AND (?='' OR lower(${orderStatus})=lower(?) OR lower(${canonical})=lower(?))
  AND (?='' OR EXISTS (SELECT 1 FROM json_each(f.payload,'$.detailLines') l
    WHERE instr(lower(json_extract(l.value,'$.sku')),lower(?))>0)
    OR instr(lower(json_extract(f.payload,'$.composition')),lower(?))>0)`;
const checks={
  '':'',
  returns:" AND json_type(f.payload,'$.returnReview')='object'",
  sku:` AND EXISTS(SELECT 1 FROM report_facts i WHERE i.origin=f.origin AND i.day=f.day AND i.channel=f.channel
    AND i.kind='issue' AND json_extract(i.payload,'$.code')='SKU_MASTER_MISSING'
    AND instr(i.fact_key,${orderId}||'|')=1)`,
  zort:` AND EXISTS(SELECT 1 FROM report_facts s WHERE s.origin=f.origin AND s.day=f.day AND s.channel=f.channel
    AND s.kind='stock' AND json_extract(s.payload,'$.orderId')=${orderId}
    AND json_extract(s.payload,'$.source')='MARKETPLACE_RAW'
    AND json_extract(s.payload,'$.expected')>0 AND json_extract(s.payload,'$.exists')=0)`
};
const skuDetails=(row,order)=>({
  id:[row.origin,row.channel,order.orderId],orderId:order.orderId,date:row.day,channel:row.channel,
  status:order.status??'',canonical:order.canonical??'',salesCents:order.salesCents??0,units:order.units??0,
  composition:order.composition??'',orderType:order.orderType??null,freeGiftLines:order.freeGiftLines??0,documentType:order.documentType??null,salesEligible:!!order.salesEligible
});
const summarize=rows=>rows.map(row=>skuDetails(row,JSON.parse(row.payload)));

export function orders(db,url,{full=false}={}) {
  const {period,terms,page}=filters(db,url);
  const {from,to,channel}=period,{order,sku,status,check,type}=terms;
  const scope=channelWhere(channel,'f.channel');
  const base=`FROM report_facts f WHERE f.kind='order' AND f.day BETWEEN ? AND ? ${scope.sql}`;
  const filtered=base+search+checks[check]+" AND (?='' OR json_extract(f.payload,'$.orderType')=?)";
  const scopeArgs=[from,to,...scope.args];
  const args=[...scopeArgs,order,order,status,status,status,sku,sku,sku,type,type];
  const totals=db.prepare(`SELECT COUNT(*) AS count,COALESCE(SUM(json_extract(f.payload,'$.salesCents')),0) AS salesCents,
    COALESCE(SUM(json_extract(f.payload,'$.units')),0) AS units,
    COALESCE(MAX(json_extract(f.payload,'$.salesCents') % 100 <> 0),0) AS fractionalSales ${filtered}`).get(...args);
  const select=`SELECT origin,day,channel,payload ${filtered} ORDER BY day DESC,channel,${orderId},origin,ordinal`;
  const rows=full?db.prepare(select).all(...args):db.prepare(select+' LIMIT ? OFFSET ?').all(...args,pageSize,(page-1)*pageSize);
  const statuses=db.prepare(`SELECT DISTINCT ${orderStatus} AS status ${base} AND ${orderStatus} IS NOT NULL ORDER BY status`)
    .all(...scopeArgs).map(row=>row.status).filter(Boolean);
  return {period,terms,page,pageSize,total:totals.count,salesCents:totals.salesCents,units:totals.units,fractionalSales:!!totals.fractionalSales,statuses,orders:summarize(rows)};
}

export function orderDetail(db,origin,channel,id) {
  if(!['archive','live'].includes(origin)||!id||id.length>150) throw bad('เลขออเดอร์ไม่ถูกต้อง');
  const row=db.prepare(`SELECT origin,day,channel,payload,revision FROM report_facts f
    WHERE kind='order' AND origin=? AND channel=? AND fact_key=? AND ${orderId}=? ORDER BY day DESC,ordinal LIMIT 1`)
    .get(origin,channel,channel+'|'+id,id);
  if(!row) throw bad('ไม่พบออเดอร์',404);
  const order=JSON.parse(row.payload);
  const jobTables=!!db.prepare("SELECT 1 FROM sqlite_master WHERE name='upload_jobs'").get();
  const source=origin==='archive'
    ?db.prepare("SELECT id AS batch,filename,source,NULL AS orderKey FROM import_batches WHERE source='archive' LIMIT 1").get()
    :db.prepare(`SELECT o.id AS orderKey,o.batch,b.filename,b.source,r.revision AS fieldRevision
      FROM source_orders o JOIN import_batches b ON b.id=o.batch LEFT JOIN import_field_revisions r ON r.batch=b.id
      WHERE o.channel=? AND o.order_id=? AND o.day=? ORDER BY CASE WHEN o.source='zort' THEN 1 ELSE 0 END,o.id LIMIT 1`)
      .get(channel,id,row.day);
  const jobs=jobTables?db.prepare('SELECT id,created,status FROM upload_jobs WHERE batch=? ORDER BY seq DESC LIMIT 1'):null;
  const job=source?jobs?.get(source.batch):null;
  const observations=source?.orderKey?db.prepare(`SELECT h.batch,h.status,h.day,b.filename
    FROM order_status_observations h JOIN import_batches b ON b.id=h.batch WHERE h.order_id=? ORDER BY h.batch`)
    .all(source.orderKey):[];
  const history=observations.map(item=>({...item,observedAt:jobs?.get(item.batch)?.created??null}));
  if(!history.length&&order.status) history.push({status:order.status,day:row.day,filename:source?.filename??null,observedAt:job?.created??null});
  const first=source?.orderKey?db.prepare('SELECT payload FROM source_lines WHERE order_id=? AND position=0').get(source.orderKey):null;
  const raw=first?JSON.parse(first.payload):null;
  return {...skuDetails(row,order),revision:row.revision,detailCoverage:order.detailCoverage??origin,
    lines:(order.detailLines??[]).map(({sku,product,qty,returned,valueCents,refundCents,lineType})=>
      ({sku,product,qty:qty??null,returned:returned??null,valueCents:valueCents??null,refundCents:refundCents??null,lineType:lineType??null})),
    source:source?{filename:source.filename,batch:source.batch,type:source.source,fieldRevision:source.fieldRevision??null,job:job??null}:null,
    sourceAmountCents:raw?.orderValuePresent?raw.orderValueCents:null,refundCents:order.returnReview?.refundCents??null,
    revisionHistory:history};
}
