import {randomUUID} from 'node:crypto';
import {CHANNELS} from '../review-20261112/test-source/lib/engine.mjs';
import {EVE_CHANNEL} from '../phase1/eve.mjs';
import {lengthOf} from '../phase1/report.mjs';
import {moveDay,parseWindow,salesWindow} from './compare.mjs';

const channels=new Set([...CHANNELS,EVE_CHANNEL,'Other']);
const bad=(message,status=400)=>Object.assign(new Error(message),{status});
const localDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok'}).format(new Date());
const isoDate=day=>typeof day==='string'&&/^\d{4}-\d\d-\d\d$/.test(day)&&day>='1900-01-01'&&
  Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day;

export function campaignCatalog(db) {
  return db.prepare("SELECT sku,COALESCE(json_extract(payload,'$.name'),sku) AS name FROM sku_catalog ORDER BY sku").all();
}
function campaign(db,id) {
  const row=db.prepare(`SELECT id,name,channel,start_day AS "from",end_day AS "to",notes,revision,
    archived_at AS archived FROM campaigns WHERE id=?`).get(id);
  if(!row) throw bad('ไม่พบแคมเปญ',404);
  const skus=db.prepare('SELECT sku FROM campaign_skus WHERE campaign_id=? ORDER BY sku').all(id).map(row=>row.sku);
  return {...row,skus};
}
export function campaignCalendar(db,url) {
  const today=localDay();
  const month=url.searchParams.get('month')??today.slice(0,7), channel=url.searchParams.get('channel')??'all';
  if(!isoDate(month+'-01')||channel!=='all'&&!channels.has(channel)) throw bad('เลือกเดือนและช่องทางที่ถูกต้อง');
  const first=month+'-01';
  const marker=new Date(first+'T00:00:00Z');
  marker.setUTCMonth(marker.getUTCMonth()+1,0);
  const last=marker.toISOString().slice(0,10);
  const rows=db.prepare(`SELECT id FROM campaigns WHERE archived_at IS NULL AND start_day<=? AND end_day>=?
    AND (?='all' OR channel=?) ORDER BY start_day, end_day, name, id`).all(last,first,channel,channel);
  return {month,today,channel,items:rows.map(row=>campaign(db,row.id))};
}
function normalized(db,url,payload,prior) {
  if(!payload||typeof payload!=='object'||Array.isArray(payload)) throw bad('แคมเปญไม่ถูกต้อง');
  const {channel,from,to,skus,revision}=payload;
  const name=typeof payload.name==='string'?payload.name.trim():'';
  const notes=typeof payload.notes==='string'?payload.notes.trim():'';
  if(!name||name.length>120||notes.length>2000||!channels.has(channel)) throw bad('กรอกชื่อ ช่องทาง และหมายเหตุให้ถูกต้อง');
  if(!isoDate(from)||!isoDate(to)||to<from||lengthOf(from,to)>366) throw bad('เลือกช่วงแคมเปญไม่เกิน 366 วัน');
  const range=new URL(url);
  range.searchParams.set('channel',channel);
  parseWindow(db,range,from,to);
  if(!Array.isArray(skus)||skus.length>250||skus.some(sku=>typeof sku!=='string'||!sku.trim()||sku.length>150)){
    throw bad('เลือก SKU ที่ถูกต้อง');
  }
  const eligible=new Set([...(prior?.skus??[]),...campaignCatalog(db).map(entry=>entry.sku)]);
  const selected=[...new Set(skus)];
  if(selected.some(sku=>!eligible.has(sku))) throw bad('พบ SKU ที่ไม่มีในทะเบียน');
  if(prior&&prior.revision!==revision) throw bad('แคมเปญเปลี่ยนในอีกหน้าหนึ่ง โปรดเปิดใหม่',409);
  return {name,channel,from,to,notes,skus:selected};
}
export function saveCampaign(store,url,id,payload) {
  const {db}=store;
  return store.write(()=>{
    const prior=id?campaign(db,id):null;
    if(prior?.archived) throw bad('แคมเปญนี้เก็บถาวรแล้ว',409);
    const record=normalized(db,url,payload,prior);
    const now=new Date().toISOString();
    id??=randomUUID();
    const args=[record.name,record.channel,record.from,record.to,record.notes];
    if(prior){
      db.prepare(`UPDATE campaigns SET name=?,channel=?,start_day=?,end_day=?,notes=?,updated_at=?,revision=revision+1
        WHERE id=?`).run(...args,now,id);
      db.prepare('DELETE FROM campaign_skus WHERE campaign_id=?').run(id);
    }else{
      db.prepare(`INSERT INTO campaigns(id,name,channel,start_day,end_day,notes,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?)`).run(id,...args,now,now);
    }
    const put=db.prepare('INSERT INTO campaign_skus(campaign_id,sku) VALUES(?,?)');
    for(const sku of record.skus) put.run(id,sku);
    return campaign(db,id);
  });
}
export function archiveCampaign(store,id,revision) {
  return store.write(()=>{
    const row=campaign(store.db,id);
    if(row.archived) return row;
    if(row.revision!==revision) throw bad('แคมเปญเปลี่ยนในอีกหน้าหนึ่ง โปรดเปิดใหม่',409);
    const now=new Date().toISOString();
    store.db.prepare('UPDATE campaigns SET archived_at=?,updated_at=?,revision=revision+1 WHERE id=?').run(now,now,id);
    return campaign(store.db,id);
  });
}
function summary(db,period,skus) {
  if(!isoDate(period.from)||!isoDate(period.to)) return null;
  const value=salesWindow(db,period);
  let {salesCents,units}=value.summary;
  if(skus.length&&value.observedDays){
    const selected=new Set(skus),items=value.products.filter(row=>selected.has(row.sku));
    salesCents=items.reduce((sum,row)=>sum+row.salesCents,0);
    units=items.reduce((sum,row)=>sum+row.units,0);
  }
  return {period:value.period,days:value.days,observedDays:value.observedDays,salesCents,units,estimate:value.estimate};
}
export function campaignDetail(db,id) {
  const item=campaign(db,id);
  const {from,to,channel,skus}=item,span=lengthOf(from,to);
  const windows={
    before:{from:moveDay(from,-span),to:moveDay(from,-1),channel},
    during:{from,to,channel},
    after:{from:moveDay(to,1),to:moveDay(to,span),channel}
  };
  const selected=new Set(skus);
  const overlap=db.prepare(`SELECT id FROM campaigns WHERE channel=? AND id<>? AND archived_at IS NULL
    AND end_day>=? AND start_day<=? ORDER BY start_day,name`).all(channel,id,from,to)
    .map(row=>campaign(db,row.id)).filter(other=>!selected.size||!other.skus.length||other.skus.some(sku=>selected.has(sku)))
    .map(({id,name})=>({id,name}));
  return {item,windows:Object.fromEntries(Object.entries(windows).map(([key,period])=>[key,summary(db,period,skus)])),overlap};
}
