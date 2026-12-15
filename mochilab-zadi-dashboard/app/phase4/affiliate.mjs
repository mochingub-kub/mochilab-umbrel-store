// Affiliate reports that come with the marketing files.
// Shopee: Affiliate "Seller Conversion Report" CSV, one row per order item, with affiliate, share channel and commission.
// TikTok: Affiliate "Transaction Analysis Core Metrics" XLSX, one row of shop totals for the file period.
// Both are stored as marketing imports with their own platform name, so the Data page preview, confirm,
// replace and original download work as for the other marketing files. The marketing report never reads them.
import * as XLSX from 'xlsx';
import {csvRows} from '../review-20261112/test-source/lib/importer.mjs';

export const AFFILIATE_PLATFORMS={Shopee:'Shopee Affiliate',TikTok:'TikTok Affiliate'};
const text=v=>String(v??'').normalize('NFKC').trim();
const cents=v=>{
  const value=text(v).replace(/[฿,\s]/g,'');
  if(value===''||value==='-') return 0;
  const n=Number(value);
  if(!Number.isFinite(n)) throw new Error('ตัวเลขในไฟล์ Affiliate ไม่ถูกต้อง: '+text(v).slice(0,20));
  return Math.round(n*100);
};
const isoDay=v=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(text(v));return m?`${m[1]}-${m[2]}-${m[3]}`:null;};
const strip=(v,prefix)=>text(v).replace(prefix,'');

function shopeeRows(bytes) {
  let rows;
  try { rows=csvRows(new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/^﻿/,'')); }
  catch { return null; }
  const head=rows[0]?.map(text)??[];
  if(head[0]!=='export_order_id'||!head.includes('export_affiliate_username')||!head.includes('export_expense(฿)')) return null;
  if(rows.length>20001) throw new Error('ไฟล์ Affiliate Shopee เกิน 20,000 แถว กรุณาแยกช่วงวันที่');
  const col=name=>{const i=head.indexOf(name);if(i<0) throw new Error('ไฟล์ Affiliate Shopee ไม่มีคอลัมน์ '+name);return i;};
  const c={order:col('export_order_id'),status:col('export_order_status'),verified:col('export_verified_status'),
    time:col('export_order_time'),item:col('export_item_id'),model:col('export_model_id'),qty:col('export_qty'),
    sales:col('export_purchase_value(฿)'),refund:col('export_refund_amount(฿)'),name:col('export_affiliate_name'),
    user:col('export_affiliate_username'),channel:col('export_channel'),type:col('export_order_type'),
    comm:col('export_item_brand_comm(฿)'),expense:col('export_expense(฿)')};
  const lines=[];
  for(const row of rows.slice(1)){
    if(!row.some(v=>text(v))) continue;
    const day=isoDay(row[c.time]);
    if(!day||!text(row[c.order])) throw new Error('แถวในไฟล์ Affiliate Shopee ไม่มีเลขคำสั่งซื้อหรือวันที่');
    lines.push({orderId:text(row[c.order]),key:text(row[c.order])+'|'+text(row[c.item])+'|'+text(row[c.model]),day,
      status:strip(row[c.status],'export_order_status_'),valid:!/invalid/.test(text(row[c.verified])),
      units:Number(text(row[c.qty]))||0,salesCents:cents(row[c.sales]),refundCents:cents(row[c.refund]),
      affiliate:text(row[c.user])||text(row[c.name]),affiliateName:text(row[c.name]),channel:text(row[c.channel])||'Others',
      direct:/direct_order$/.test(text(row[c.type]))&&!/indirect/.test(text(row[c.type])),
      commissionCents:cents(row[c.comm]),expenseCents:cents(row[c.expense])});
  }
  if(!lines.length) throw new Error('ไฟล์ Affiliate Shopee ไม่มีรายการ');
  const days=lines.map(l=>l.day).sort();
  const counted=lines.filter(l=>l.valid&&l.status!=='cancelled');
  return {platform:AFFILIATE_PLATFORMS.Shopee,from:days[0],to:days.at(-1),basis:'Shopee Affiliate Seller Conversion Report',
    summary:{gmvCents:counted.reduce((s,l)=>s+l.salesCents,0)},products:[],lines,
    warnings:['ช่วงวันที่ของไฟล์นี้ใช้วันสั่งซื้อแรกและวันสุดท้ายที่มีในไฟล์ เพราะไฟล์ Shopee ไม่ได้ระบุช่วงที่เลือกตอนดาวน์โหลด']};
}

const TIKTOK_FIELDS={gmvCents:'GMV จากครีเอเตอร์',units:'สินค้าที่ขายได้จากครีเอเตอร์',refundCents:'การคืนเงิน',
  videos:'วิดีโอ',lives:'ไลฟ์สตรีม',creators:'ครีเอเตอร์ที่ร่วมงาน',commissionCents:'ค่าคอมมิชชั่นโดยประมาณ',
  samples:'ตัวอย่างสินค้าที่จัดส่งแล้ว',ctor:'CTOR'};
function tiktokSummary(bytes,filename) {
  const period=/(\d{4})(\d{2})(\d{2})-(\d{4})(\d{2})(\d{2})/.exec(filename);
  let book;
  try { book=XLSX.read(bytes,{type:'array',sheetRows:12}); } catch { return null; }
  const rows=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1,raw:false,defval:null});
  const head=rows[0]?.map(text)??[];
  if(!head.includes(TIKTOK_FIELDS.gmvCents)||!head.includes(TIKTOK_FIELDS.commissionCents)) return null;
  if(!period) throw new Error('ชื่อไฟล์ Affiliate TikTok ต้องมีช่วงวันที่แบบเดิม เช่น _20261201-20261214 กรุณาใช้ไฟล์ต้นฉบับที่ไม่เปลี่ยนชื่อ');
  const values=rows.slice(1).find(row=>/^฿?[\d,.]+$/.test(text(row?.[head.indexOf(TIKTOK_FIELDS.gmvCents)])));
  if(!values) throw new Error('ไม่พบแถวตัวเลขในไฟล์ Affiliate TikTok');
  const get=name=>values[head.indexOf(name)];
  const count=v=>{const n=Number(text(v).replace(/,/g,''));return Number.isFinite(n)?n:null;};
  const totals={gmvCents:cents(get(TIKTOK_FIELDS.gmvCents)),refundCents:cents(get(TIKTOK_FIELDS.refundCents)),
    commissionCents:cents(get(TIKTOK_FIELDS.commissionCents)),units:count(get(TIKTOK_FIELDS.units)),
    videos:count(get(TIKTOK_FIELDS.videos)),lives:count(get(TIKTOK_FIELDS.lives)),creators:count(get(TIKTOK_FIELDS.creators)),
    samples:count(get(TIKTOK_FIELDS.samples)),ctor:text(get(TIKTOK_FIELDS.ctor))||null};
  const from=`${period[1]}-${period[2]}-${period[3]}`,to=`${period[4]}-${period[5]}-${period[6]}`;
  if(from>to) throw new Error('ช่วงวันที่ในชื่อไฟล์ Affiliate TikTok ไม่ถูกต้อง');
  return {platform:AFFILIATE_PLATFORMS.TikTok,from,to,basis:'TikTok Affiliate Transaction Analysis',
    summary:{gmvCents:totals.gmvCents},products:[],totals,
    warnings:['ไฟล์นี้มีแต่ยอดรวมของทั้งช่วง ไม่แยกรายครีเอเตอร์ GMV ยังไม่หักยอดยกเลิกหรือคืนเงิน']};
}

// Returns a marketing-import report for an affiliate file, or null when the file is another kind.
export function parseAffiliate(bytes,filename) {
  const buffer=new Uint8Array(bytes);
  if(/\.csv$/i.test(filename)) return shopeeRows(buffer);
  if(/\.xlsx$/i.test(filename)) return tiktokSummary(buffer,filename);
  return null;
}
export function looksLikeAffiliateCsv(bytes,filename) {
  if(!/\.csv$/i.test(filename??'')) return false;
  const start=new TextDecoder('utf-8').decode(new Uint8Array(bytes).subarray(0,64)).replace(/^﻿/,'');
  return start.startsWith('export_order_id,');
}

const pct=(a,b)=>b>0?a/b:null;
// Shopee affiliate sales, cost and share channel for a date range. The latest import wins for the same order item.
export function shopeeAffiliateReport(db,{from,to}) {
  const files=db.prepare(`SELECT i.report,i.created,p.date_from,p.date_to FROM marketing_periods p JOIN marketing_imports i USING(id)
    WHERE p.platform=? AND p.date_from<=? AND p.date_to>=? ORDER BY i.created`).all(AFFILIATE_PLATFORMS.Shopee,to,from);
  const lines=new Map();
  for(const file of files) for(const line of JSON.parse(file.report).lines??[]) if(line.day>=from&&line.day<=to) lines.set(line.key,line);
  const affiliates=new Map(),channels=new Map();
  const totals={orders:0,salesCents:0,units:0,commissionCents:0,expenseCents:0,cancelledOrders:0,affiliates:0,directSalesCents:0};
  const seen=new Set(),cancelled=new Set();
  const add=(map,key,line,extra={})=>{
    if(!map.has(key)) map.set(key,{...extra,orderIds:new Set(),salesCents:0,units:0,expenseCents:0,channels:new Set()});
    const row=map.get(key);
    row.orderIds.add(line.orderId);row.salesCents+=line.salesCents;row.units+=line.units;row.expenseCents+=line.expenseCents;row.channels.add(line.channel);
  };
  for(const line of lines.values()){
    if(!line.valid) continue;
    if(line.status==='cancelled'){cancelled.add(line.orderId);continue;}
    add(affiliates,line.affiliate,line,{affiliate:line.affiliate,name:line.affiliateName});
    add(channels,line.channel,line,{channel:line.channel});
    if(!seen.has(line.orderId)){seen.add(line.orderId);totals.orders++;}
    totals.salesCents+=line.salesCents;totals.units+=line.units;totals.commissionCents+=line.commissionCents;totals.expenseCents+=line.expenseCents;
    if(line.direct) totals.directSalesCents+=line.salesCents;
  }
  totals.cancelledOrders=[...cancelled].filter(id=>!seen.has(id)).length;
  totals.affiliates=affiliates.size;
  const finish=row=>{const {orderIds,channels:ch,...rest}=row;return {...rest,orders:orderIds.size,channels:[...ch].sort(),costShare:pct(row.expenseCents,row.salesCents)};};
  return {period:{from,to},files:files.map(f=>({from:f.date_from,to:f.date_to})),
    totals:{...totals,costShare:pct(totals.expenseCents,totals.salesCents)},
    affiliates:[...affiliates.values()].map(finish).sort((a,b)=>b.salesCents-a.salesCents),
    channels:[...channels.values()].map(finish).map(({channels:_,...row})=>row).sort((a,b)=>b.salesCents-a.salesCents)};
}
// TikTok affiliate totals: files whose whole period sits inside the range.
export function tiktokAffiliateSummary(db,{from,to}) {
  const files=db.prepare(`SELECT i.report,p.date_from,p.date_to FROM marketing_periods p JOIN marketing_imports i USING(id)
    WHERE p.platform=? AND p.date_from<=? AND p.date_to>=? ORDER BY p.date_from`).all(AFFILIATE_PLATFORMS.TikTok,to,from);
  return files.map(file=>({from:file.date_from,to:file.date_to,inside:file.date_from>=from&&file.date_to<=to,...JSON.parse(file.report).totals}));
}
