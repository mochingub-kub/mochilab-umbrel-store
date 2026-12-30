// Affiliate reports that come with the marketing files.
// Shopee: Affiliate "Seller Conversion Report" CSV, one row per order item, with affiliate, share channel and commission.
// TikTok: Affiliate "Transaction Analysis Core Metrics" XLSX, one row of shop totals for the file period.
// Both are stored as marketing imports with their own platform name, so the Data page preview, confirm,
// replace and original download work as for the other marketing files. The marketing report never reads them.
import * as XLSX from 'xlsx';
import {csvRows} from '../review-20261112/test-source/lib/importer.mjs';

export const AFFILIATE_PLATFORMS={Shopee:'Shopee Affiliate',TikTok:'TikTok Affiliate',TikTokCreators:'TikTok Creators'};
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

// Shopee wrote this file with raw keys until mid December 2026 and with Thai labels after that. Same columns, same order.
const SHOPEE_COLUMNS={order:['export_order_id','รหัสคำสั่งซื้อ'],status:['export_order_status','สถานะคำสั่งซื้อ'],
  verified:['export_verified_status','สถานะการยืนยัน'],time:['export_order_time','เวลาที่สั่งซื้อ'],item:['export_item_id','รหัสสินค้า'],
  model:['export_model_id','รหัสตัวเลือกสินค้า'],qty:['export_qty','จำนวน'],sales:['export_purchase_value(฿)','มูลค่าที่สั่งซื้อ(฿)'],
  refund:['export_refund_amount(฿)','จำนวนเงินคืน(฿)'],name:['export_affiliate_name','ชื่อพาร์ทเนอร์'],
  user:['export_affiliate_username','Username พาร์ทเนอร์'],channel:['export_channel','ช่องทาง'],type:['export_order_type','ประเภทคำสั่งซื้อ'],
  comm:['export_item_brand_comm(฿)','คอมมิชชั่นสินค้าจากผู้ขาย(฿)'],expense:['export_expense(฿)','ค่าใช้จ่าย(฿)']};
const thaiValues=map=>new Map(Object.entries(map).map(([k,v])=>[text(k),v]));
const THAI_STATUS=thaiValues({'สำเร็จ':'completed','รอดำเนินการ':'pending','ยังไม่ชำระเงิน':'unpaid','ยกเลิก':'cancelled'});
const THAI_VALID=thaiValues({'ถูกต้อง':true,'ไม่ถูกต้อง':false});
const THAI_DIRECT=thaiValues({'คำสั่งซื้อโดยตรง':true,'คำสั่งซื้อทางอ้อม':false});
// A new Thai value must stop the import: a cancelled or invalid order would otherwise count as a sale.
function thaiValue(map,v,label){
  const value=map.get(text(v));
  if(value===undefined) throw new Error(`ไฟล์ Affiliate Shopee มีค่า ${label} ที่ระบบยังไม่รู้จัก: ${text(v).slice(0,40)||'(ว่าง)'}`);
  return value;
}

function shopeeRows(bytes) {
  let rows;
  try { rows=csvRows(new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/^\uFEFF/,'')); }
  catch { return null; }
  const head=rows[0]?.map(text)??[];
  const lang=SHOPEE_COLUMNS.order.findIndex(name=>text(name)===head[0]),thai=lang===1;
  if(lang<0||!['user','expense'].every(key=>head.includes(text(SHOPEE_COLUMNS[key][lang])))) return null;
  if(rows.length>20001) throw new Error('ไฟล์ Affiliate Shopee เกิน 20,000 แถว กรุณาแยกช่วงวันที่');
  const c=Object.fromEntries(Object.entries(SHOPEE_COLUMNS).map(([key,names])=>{
    const i=head.indexOf(text(names[lang]));if(i<0) throw new Error('ไฟล์ Affiliate Shopee ไม่มีคอลัมน์ '+names[lang]);return [key,i];}));
  const lines=[];
  for(const row of rows.slice(1)){
    if(!row.some(v=>text(v))) continue;
    const day=isoDay(row[c.time]);
    if(!day||!text(row[c.order])) throw new Error('แถวในไฟล์ Affiliate Shopee ไม่มีเลขคำสั่งซื้อหรือวันที่');
    lines.push({orderId:text(row[c.order]),key:text(row[c.order])+'|'+text(row[c.item])+'|'+text(row[c.model]),day,
      status:thai?thaiValue(THAI_STATUS,row[c.status],'สถานะคำสั่งซื้อ'):strip(row[c.status],'export_order_status_'),
      valid:thai?thaiValue(THAI_VALID,row[c.verified],'สถานะการยืนยัน'):!/invalid/.test(text(row[c.verified])),
      units:Number(text(row[c.qty]))||0,salesCents:cents(row[c.sales]),refundCents:cents(row[c.refund]),
      affiliate:text(row[c.user])||text(row[c.name]),affiliateName:text(row[c.name]),channel:text(row[c.channel])||'Others',
      direct:thai?thaiValue(THAI_DIRECT,row[c.type],'ประเภทคำสั่งซื้อ'):/direct_order$/.test(text(row[c.type]))&&!/indirect/.test(text(row[c.type])),
      commissionCents:cents(row[c.comm]),expenseCents:cents(row[c.expense])});
  }
  if(!lines.length) throw new Error('ไฟล์ Affiliate Shopee ไม่มีรายการ');
  const days=lines.map(l=>l.day).sort();
  const counted=lines.filter(l=>l.valid&&l.status!=='cancelled');
  return {platform:AFFILIATE_PLATFORMS.Shopee,from:days[0],to:days.at(-1),basis:'Shopee Affiliate Seller Conversion Report',
    summary:{gmvCents:counted.reduce((s,l)=>s+l.salesCents,0)},products:[],lines,
    warnings:['ช่วงวันที่ของไฟล์นี้ใช้วันสั่งซื้อแรกและวันสุดท้ายที่มีในไฟล์ เพราะไฟล์ Shopee ไม่ได้ระบุช่วงที่เลือกตอนดาวน์โหลด']};
}

// TikTok Affiliate "Transaction Analysis" exports. Money is in cents, rates are fractions.
const TIKTOK_FIELDS={gmvCents:'GMV จากครีเอเตอร์',liveGmvCents:'GMV ที่มาจาก LIVE ของครีเอเตอร์',videoGmvCents:'GMV ที่มาจากวิดีโอของแอฟฟิลิเอต',
  cardGmvCents:'GMV จากการ์ดสินค้าแอฟฟิลิเอตที่มีการระบุแหล่งที่มา',refundCents:'การคืนเงิน',orders:'คำสั่งซื้อที่ระบุแหล่งที่มา',
  units:'สินค้าที่ขายได้จากครีเอเตอร์',refundUnits:'รายการที่มีการคืนเงิน',aovCents:'AOV',ctor:'CTOR',ctr:'CTR',
  lives:'ไลฟ์สตรีม',videos:'วิดีโอ',sampleContent:'เนื้อหาจากสินค้าตัวอย่างทั้งหมด',samples:'ตัวอย่างสินค้าที่จัดส่งแล้ว',
  impressions:'ยอดการแสดงผลสินค้า',videoViews:'ยอดการดูวิดีโอ',creators:'ครีเอเตอร์ที่ร่วมงาน',commissionCents:'ค่าคอมมิชชั่นโดยประมาณ',
  dailyCustomers:'ลูกค้าเฉลี่ยรายวัน',dailyUnits:'สินค้าที่ขายได้เฉลี่ยรายวัน',dailyPostingCreators:'ครีเอเตอร์ที่โพสต์เนื้อหาเฉลี่ยรายวัน',
  dailySellingCreators:'ครีเอเตอร์ที่มียอดขายเฉลี่ยรายวัน',dailyCollabProducts:'สินค้าที่อยู่ในการร่วมงานเฉลี่ยรายวัน',
  dailyShowcaseProducts:'จำนวนสินค้าเฉลี่ยรายวันที่เพิ่มไปยังโชว์เคส'};
const CREATOR_NAME='ชื่อครีเอเตอร์';
function tiktokValue(key,v){
  const raw=text(v);
  if(raw===''||raw==='-') return null;
  if(key.endsWith('Cents')) return cents(raw);
  const n=Number(raw.replace(/[,%]/g,''));
  if(!Number.isFinite(n)) return null;
  return key==='ctr'||key==='ctor'?n/100:n;
}
function tiktokRecord(head,row){
  const record={};
  for(const [key,label] of Object.entries(TIKTOK_FIELDS)){
    const i=head.indexOf(text(label));
    if(i>=0) record[key]=tiktokValue(key,row[i]);
  }
  return record;
}
function tiktokAffiliate(bytes,filename) {
  let book;
  try { book=XLSX.read(bytes,{type:'array',sheetRows:20005}); } catch { return null; }
  const rows=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1,raw:false,defval:null});
  const head=rows[0]?.map(text)??[];
  if(!head.includes(text(TIKTOK_FIELDS.gmvCents))||!head.includes(text(TIKTOK_FIELDS.commissionCents))) return null;
  const period=/(\d{4})(\d{2})(\d{2})-(\d{4})(\d{2})(\d{2})/.exec(filename);
  if(!period) throw new Error('ชื่อไฟล์ Affiliate TikTok ต้องมีช่วงวันที่แบบเดิม เช่น _20261201-20261214 กรุณาใช้ไฟล์ต้นฉบับที่ไม่เปลี่ยนชื่อ');
  const from=`${period[1]}-${period[2]}-${period[3]}`,to=`${period[4]}-${period[5]}-${period[6]}`;
  if(from>to) throw new Error('ช่วงวันที่ในชื่อไฟล์ Affiliate TikTok ไม่ถูกต้อง');
  const gmvAt=head.indexOf(text(TIKTOK_FIELDS.gmvCents));
  const isValues=row=>/^฿?-?[\d,.]+$/.test(text(row?.[gmvAt]));
  const nameAt=head.indexOf(text(CREATOR_NAME));
  if(nameAt>=0){
    if(rows.length>20002) throw new Error('ไฟล์รายชื่อครีเอเตอร์เกิน 20,000 แถว กรุณาแยกช่วงวันที่');
    const creators=rows.slice(1).filter(row=>text(row?.[nameAt])&&isValues(row)).map(row=>({creator:text(row[nameAt]),...tiktokRecord(head,row)}));
    if(!creators.length) throw new Error('ไม่พบรายชื่อครีเอเตอร์ในไฟล์');
    return {platform:AFFILIATE_PLATFORMS.TikTokCreators,from,to,basis:'TikTok Affiliate Creator List',
      summary:{gmvCents:creators.reduce((sum,row)=>sum+(row.gmvCents??0),0)},products:[],creators,
      warnings:['GMV ของ TikTok ยังไม่หักยอดยกเลิกหรือคืนเงิน และนับตามระบบ TikTok']};
  }
  const values=rows.slice(1).find(isValues);
  if(!values) throw new Error('ไม่พบแถวตัวเลขในไฟล์ Affiliate TikTok');
  const totals=tiktokRecord(head,values);
  return {platform:AFFILIATE_PLATFORMS.TikTok,from,to,basis:'TikTok Affiliate Transaction Analysis',
    summary:{gmvCents:totals.gmvCents??0},products:[],totals,
    warnings:['ไฟล์นี้มีแต่ยอดรวมของทั้งช่วง ไม่แยกรายครีเอเตอร์ GMV ยังไม่หักยอดยกเลิกหรือคืนเงิน']};
}

// Returns a marketing-import report for an affiliate file, or null when the file is another kind.
export function parseAffiliate(bytes,filename) {
  const buffer=new Uint8Array(bytes);
  if(/\.csv$/i.test(filename)) return shopeeRows(buffer);
  if(/\.xlsx$/i.test(filename)) return tiktokAffiliate(buffer,filename);
  return null;
}
export function looksLikeAffiliateCsv(bytes,filename) {
  if(!/\.csv$/i.test(filename??'')) return false;
  const start=new TextDecoder('utf-8').decode(new Uint8Array(bytes).subarray(0,64)).replace(/^\uFEFF/,'');
  return SHOPEE_COLUMNS.order.some(name=>text(start).startsWith(text(name)+','));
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

const ADDITIVE=['gmvCents','liveGmvCents','videoGmvCents','cardGmvCents','refundCents','orders','units','refundUnits','lives','videos',
  'sampleContent','samples','impressions','videoViews','commissionCents'];
// TikTok creators for a date range. Files whose whole period sits inside the range are added together;
// when none fits, the file that overlaps the range most recently is shown with its own period.
export function tiktokCreatorList(db,{from,to}) {
  const files=db.prepare(`SELECT i.report,p.date_from,p.date_to FROM marketing_periods p JOIN marketing_imports i USING(id)
    WHERE p.platform=? AND p.date_from<=? AND p.date_to>=? ORDER BY p.date_from`).all(AFFILIATE_PLATFORMS.TikTokCreators,to,from);
  if(!files.length) return null;
  const inside=files.filter(f=>f.date_from>=from&&f.date_to<=to);
  const used=inside.length?inside:[files.at(-1)];
  const creators=new Map();
  for(const file of used) for(const row of JSON.parse(file.report).creators??[]){
    const sum=creators.get(row.creator)??{creator:row.creator,clicks:0};
    for(const key of ADDITIVE) sum[key]=(sum[key]??0)+(row[key]??0);
    sum.clicks+=row.ctr!=null&&row.impressions?row.ctr*row.impressions:0;
    creators.set(row.creator,sum);
  }
  const rows=[...creators.values()].map(({clicks,...row})=>({...row,clicks:Math.round(clicks),
    ctr:row.impressions>0?clicks/row.impressions:null,ctor:clicks>0?row.orders/clicks:null}));
  return {inside:inside.length>0,files:used.map(f=>({from:f.date_from,to:f.date_to})),rows};
}
