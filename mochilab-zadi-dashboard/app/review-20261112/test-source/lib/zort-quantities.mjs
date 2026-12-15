// These facts contain ZORT quantities, never marketplace bundle mappings or selling units.
import {CHANNELS} from './channels.mjs';
export const ZORT_QUANTITY_KIND = 'zort-quantity';
export const ZORT_QUANTITY_CLASSES = ['sold','gift','adjustment','excluded','unclassified','suppressed'];
export const ZORT_QUANTITY_HEADERS = ['sku','ช่องทาง','ชื่อสินค้า','สินค้าขาย (ชิ้น)','ของแถม/แจก (ชิ้น)','ปรับสต็อก/ของหาย (ชิ้น)','ไม่นับยอดขาย (ชิ้น)','รอตรวจประเภท (ชิ้น)','จำนวนตัดจริง ZORT (ชิ้น)','CN ที่ไม่ตัดซ้ำ (ชิ้น)','เอกสาร ZORT','วันที่ ZORT แรก','วันที่ ZORT ล่าสุด'];

export function zortQuantityExportRows(rows){
 const groups=new Map();
 for(const row of rows){
  if(row.kind!==ZORT_QUANTITY_KIND)continue;
  const p=typeof row.payload==='string'?JSON.parse(row.payload):row.payload;
  const channel=p.sourceChannel||p.channel,key=JSON.stringify([p.sku,channel]);
  let group=groups.get(key);
  if(!group){group={sku:p.sku,channel,product:p.product,sold:0,gift:0,adjustment:0,excluded:0,unclassified:0,suppressed:0,documents:new Set(),from:p.date,to:p.date};groups.set(key,group);}
  group[p.classification]+=p.quantity;
  if(p.classification!=='suppressed')group.documents.add(p.orderKey);
  group.from=group.from<p.date?group.from:p.date;group.to=group.to>p.date?group.to:p.date;
  if(p.product)group.product=p.product;
 }
 const result=[...groups.values()].sort((a,b)=>a.sku.localeCompare(b.sku)||a.channel.localeCompare(b.channel)).map(g=>({
  sku:g.sku,ช่องทาง:g.channel==='Other'?'เอกสารอื่น':g.channel,ชื่อสินค้า:g.product,
  'สินค้าขาย (ชิ้น)':g.sold,'ของแถม/แจก (ชิ้น)':g.gift,'ปรับสต็อก/ของหาย (ชิ้น)':g.adjustment,
  'ไม่นับยอดขาย (ชิ้น)':g.excluded,'รอตรวจประเภท (ชิ้น)':g.unclassified,
  'จำนวนตัดจริง ZORT (ชิ้น)':g.sold+g.gift+g.adjustment+g.excluded+g.unclassified,
  'CN ที่ไม่ตัดซ้ำ (ชิ้น)':g.suppressed,'เอกสาร ZORT':g.documents.size,'วันที่ ZORT แรก':g.from,'วันที่ ZORT ล่าสุด':g.to,
 }));
 for(const row of result)for(const field of ZORT_QUANTITY_HEADERS.slice(3,11))if(!Number.isSafeInteger(row[field])||row[field]<0)throw new Error('จำนวนสินค้า ZORT เกินขอบเขตที่รองรับ');
 return result;
}

export const ORDER_MATCH_BASES = ['marketplace-raw','sales-archive','zort-document'];
export const SALES_QUANTITY_FIELD = 'จำนวนสินค้าจากออเดอร์ขาย (ชิ้น)';
export const PLATFORM_STOCK_HEADERS = ['sku','ช่องทาง','ชื่อสินค้า',SALES_QUANTITY_FIELD,'ออเดอร์ขายที่พบ SKU นี้'];
export const SALES_OUT_CATEGORY_FIELDS = ['ของขาย (ชิ้น)','ของแถม (ชิ้น)','ไม่ระบุประเภท (ชิ้น)'];
// Part of SALES_QUANTITY_FIELD: pieces of counted sales orders that ZORT has not cut from stock yet.
export const PENDING_ZORT_FIELD = 'รอ ZORT ตัดสต็อก (ชิ้น)';
export const PLATFORM_STOCK_DETAIL_HEADERS = ['วันที่ขาย','ช่องทาง','เลขออเดอร์','SKU ที่ขายทั้งออเดอร์','หน่วยขายทั้งออเดอร์','sku','ชื่อสินค้า','ประเภทสินค้า',...SALES_OUT_CATEGORY_FIELDS,SALES_QUANTITY_FIELD,PENDING_ZORT_FIELD,'วันที่ ZORT','หลักฐานจับคู่','หลักฐานประเภทสินค้า','หมายเหตุ'];
export const PLATFORM_STOCK_MONTHLY_HEADERS = ['เดือน','ช่องทาง','sku','ชื่อสินค้า',...SALES_OUT_CATEGORY_FIELDS,SALES_QUANTITY_FIELD,PENDING_ZORT_FIELD,'ออเดอร์ขายที่พบ SKU นี้'];
export const PLATFORM_STOCK_EXCEPTION_HEADERS = ['วันที่ขาย','วันที่ ZORT','ช่องทาง','เลขเอกสาร','sku','ชื่อสินค้า','จำนวนตามเอกสาร ZORT (ชิ้น)','เหตุผลแยกออก'];
export function validOrderMatch(p){
 const m=p.orderMatch;
 return !!m&&CHANNELS.includes(p.channel)&&m.channel===p.channel&&m.orderId===p.orderId&&ORDER_MATCH_BASES.includes(m.basis)&&/^\d{4}-\d{2}-\d{2}$/.test(m.orderDate);
}
// Only reviewed sales metadata qualifies. Legacy identity-only matches remain in exceptions.
export function validSalesMatch(p){
 const m=p.orderMatch;
 return validOrderMatch(p)&&m.salesEligible===true&&Number.isSafeInteger(m.salesUnits)&&m.salesUnits>0&&typeof m.salesSku==='string'&&!!m.salesSku.trim()&&(['Shopee','TikTok'].includes(p.channel)?m.basis!=='zort-document':m.basis==='zort-document');
}
export function quantityReportDate(row){
 if(row.kind!==ZORT_QUANTITY_KIND)return row.date;
 const p=typeof row.payload==='string'?JSON.parse(row.payload):row.payload;
 return validOrderMatch(p)?p.orderMatch.orderDate:row.date;
}
const matchLabels={'marketplace-raw':'ออเดอร์ขายจากไฟล์แพลตฟอร์ม','sales-archive':'ออเดอร์ขายจากยอดขายย้อนหลัง','zort-document':'เอกสารขาย ZORT (ไม่มีไฟล์แพลตฟอร์มอิสระ)'};
const quantityTypes={sold:'ของขาย',gift:'ของแถม',unclassified:'ไม่ระบุประเภท'};
const quantityNotes={sold:'สินค้าในออเดอร์ขาย',gift:'ของแถมในออเดอร์ขาย',unclassified:'SKU จริงในออเดอร์ขาย (รวมบรรทัดราคา 0)'};
const quantityIdentity=p=>JSON.stringify([p.channel,p.orderId,p.sku]);
const payloadOf=row=>typeof row.payload==='string'?JSON.parse(row.payload):row.payload;

// Use the classification evidence captured with these exact report facts, including
// archived/frozen facts. Never reclassify historical goods using today's mapping.
// All unknown pieces must be explained by the recorded marketplace gift quantity;
// paid quantities and total ZORT pieces must reconcile independently as well.
function confirmedMarketplaceGifts(rows){
 const stock=new Map(),groups=new Map();
 for(const row of rows){
  if(row.kind==='stock'){
   const p=payloadOf(row),key=quantityIdentity(p);
   stock.set(key,stock.has(key)?null:p); // Ambiguous duplicate evidence cannot qualify.
  }else if(row.kind===ZORT_QUANTITY_KIND){
   const p=payloadOf(row),key=quantityIdentity(p),g=groups.get(key)??{sold:0,gift:0,unclassified:0,other:0,date:p.orderMatch?.orderDate,facts:[]};
   g.facts.push(p);
   g[['sold','gift','unclassified'].includes(p.classification)?p.classification:'other']+=p.quantity;
   if(!validSalesMatch(p)||g.date!==p.orderMatch.orderDate)g.other++;
   groups.set(key,g);
  }
 }
 const confirmed=new Map();
 for(const [key,g]of groups){
  const s=stock.get(key),total=g.sold+g.gift+g.unclassified;
  if(g.other===0&&s?.source==='MARKETPLACE_RAW'&&['Shopee','TikTok'].includes(s.channel)&&s.date===g.date&&s.exists===true&&
     s.gift>0&&s.sold+s.gift===total&&s.physical===total&&
     s.expected===total&&s.actual===total&&s.variance===0&&s.review===0&&
     s.unclassified===0&&s.adjustment===0&&s.pending===0){
   if(g.unclassified>0&&s.gift===g.gift+g.unclassified&&s.sold===g.sold)confirmed.set(key,{mode:'unknown-gift'});
   // One ZORT line can contain a paid piece and a free piece of the same SKU.
   // Keep that line/quantity intact; show the captured per-order split in columns.
   // Multiple ambiguous document lines are never assigned invented gift fractions.
   else if(g.facts.length===1&&['sold','unclassified'].includes(g.facts[0].classification))confirmed.set(key,{mode:'single-line',sold:s.sold,gift:s.gift});
  }
 }
 return confirmed;
}
// Sales orders and their component pieces (after bundle mapping), from the same report facts.
function salesOrderPieces(rows,pendingAfter){
 const orders=new Map(),pieces=new Map();
 for(const row of rows){
  if(row.kind!=='order'&&row.kind!=='stock')continue;
  const p=payloadOf(row),key=JSON.stringify([p.channel,p.orderId]);
  if(row.kind==='order'){
   if(p.salesEligible===true&&p.documentType!=='credit-note'&&CHANNELS.includes(p.channel)&&p.date>pendingAfter)orders.set(key,p);
  }else if(['MARKETPLACE_RAW','ZORT_DIRECT'].includes(p.source)){
   const list=pieces.get(key)??[];list.push(p);pieces.set(key,list);
  }
 }
 return {orders,pieces};
}
export const SALES_OUT_GAP_CODE='SALES_OUT_PIECES_MISSING';
// pendingAfter: archive cutoff. Locked history before it is never refilled.
export function platformStockExport(rows,{pendingAfter=''}={}){
 const groups=new Map(),details=[],exceptions=[],giftEvidence=confirmedMarketplaceGifts(rows),zortOrders=new Set();
 for(const row of rows){
  if(row.kind!==ZORT_QUANTITY_KIND)continue;
  const p=typeof row.payload==='string'?JSON.parse(row.payload):row.payload;
  const excluded=['suppressed','adjustment','excluded'].includes(p.classification);
  zortOrders.add(JSON.stringify([p.channel,p.orderId]));
  if(!validSalesMatch(p)||excluded){
   const reason=p.classification==='suppressed'?'CN ที่เชื่อมแล้ว: ไม่ตัดซ้ำ':p.classification==='adjustment'?'ปรับสต็อก / ของหาย / CN: ไม่ใช่สินค้าจากออเดอร์ขาย':!CHANNELS.includes(p.channel)?'เอกสารช่องทางอื่น':validOrderMatch(p)&&p.orderMatch.salesEligible===false?'ออเดอร์ไม่เข้าเกณฑ์ขาย':'ยังไม่ยืนยันออเดอร์ขายที่ตรงกัน';
   exceptions.push({'วันที่ขาย':p.orderMatch?.orderDate??'','วันที่ ZORT':p.date,ช่องทาง:p.sourceChannel||p.channel,'เลขเอกสาร':p.orderId,sku:p.sku,ชื่อสินค้า:p.product,'จำนวนตามเอกสาร ZORT (ชิ้น)':p.quantity,'เหตุผลแยกออก':reason});
   continue;
  }
  const key=JSON.stringify([p.channel,p.sku]),g=groups.get(key)??{sku:p.sku,channel:p.channel,product:p.product,quantity:0,orders:new Set()};
  g.quantity+=p.quantity;g.orders.add(p.orderId);if(p.product)g.product=p.product;groups.set(key,g);
  const proof=giftEvidence.get(quantityIdentity(p)),confirmedGift=p.classification==='unclassified'&&proof?.mode==='unknown-gift',type=confirmedGift?'gift':p.classification;
  const split=proof?.mode==='single-line'?[proof.sold,proof.gift,0]:[type==='sold'?p.quantity:0,type==='gift'?p.quantity:0,type==='unclassified'?p.quantity:0];
  const evidenced=confirmedGift||proof?.mode==='single-line';
  const label=split[0]>0&&split[1]>0?'ของขายและของแถม':split[1]>0?'ของแถม':quantityTypes[type]??'ไม่ระบุประเภท';
  details.push({'วันที่ขาย':p.orderMatch.orderDate,ช่องทาง:p.channel,'เลขออเดอร์':p.orderId,'SKU ที่ขายทั้งออเดอร์':p.orderMatch.salesSku,'หน่วยขายทั้งออเดอร์':p.orderMatch.salesUnits,sku:p.sku,ชื่อสินค้า:p.product,'ประเภทสินค้า':label,...Object.fromEntries(SALES_OUT_CATEGORY_FIELDS.map((f,i)=>[f,split[i]])),[SALES_QUANTITY_FIELD]:p.quantity,[PENDING_ZORT_FIELD]:0,'วันที่ ZORT':p.date,'หลักฐานจับคู่':matchLabels[p.orderMatch.basis],'หลักฐานประเภทสินค้า':evidenced?'รายการของแถมจากแพลตฟอร์มในออเดอร์เดียวกัน จำนวนขาย/ของแถม/รวมตรงกับ ZORT':type==='unclassified'?'หลักฐานยังไม่พอจัดประเภท':'ประเภทที่บันทึกจากเอกสาร ZORT',หมายเหตุ:label==='ของขายและของแถม'?'ZORT รวม SKU เดียวกันในบรรทัดเดียว แยกจำนวนขายและของแถมตามหลักฐานแพลตฟอร์ม':quantityNotes[split[1]>0?'gift':type]});
 }
 // Every counted sales order must show its pieces. When ZORT has not completed the document
 // (for example "กำลังส่ง" or "ที่ต้องจัดส่ง"), use the sales order lines and mark the pieces as pending.
 const counted=new Set(details.map(d=>JSON.stringify([d.ช่องทาง,d['เลขออเดอร์']]))),gaps=[];
 const {orders,pieces}=salesOrderPieces(rows,pendingAfter);
 for(const [key,o]of orders){
  if(counted.has(key))continue;
  const lines=(pieces.get(key)??[]).map(s=>({s,split:[s.sold,s.gift,s.unclassified]})).filter(x=>x.split.every(n=>Number.isSafeInteger(n)&&n>=0)&&x.split.some(n=>n>0));
  if(!lines.length){gaps.push({date:o.date,channel:o.channel,orderId:o.orderId,reason:'no-lines'});continue;}
  const mismatch=zortOrders.has(key);
  if(mismatch)gaps.push({date:o.date,channel:o.channel,orderId:o.orderId,reason:'zort-unmatched'});
  for(const {s,split}of lines){
   const quantity=split[0]+split[1]+split[2],gkey=JSON.stringify([o.channel,s.sku]),g=groups.get(gkey)??{sku:s.sku,channel:o.channel,product:s.product,quantity:0,orders:new Set()};
   g.quantity+=quantity;g.orders.add(o.orderId);if(s.product)g.product=s.product;groups.set(gkey,g);
   const label=split[0]>0&&split[1]>0?'ของขายและของแถม':split[1]>0?'ของแถม':split[0]>0?'ของขาย':'ไม่ระบุประเภท';
   details.push({'วันที่ขาย':o.date,ช่องทาง:o.channel,'เลขออเดอร์':o.orderId,'SKU ที่ขายทั้งออเดอร์':o.composition??'','หน่วยขายทั้งออเดอร์':o.units,sku:s.sku,ชื่อสินค้า:s.product,'ประเภทสินค้า':label,
    ...Object.fromEntries(SALES_OUT_CATEGORY_FIELDS.map((f,i)=>[f,split[i]])),[SALES_QUANTITY_FIELD]:quantity,[PENDING_ZORT_FIELD]:quantity,'วันที่ ZORT':'',
    'หลักฐานจับคู่':mismatch?'ออเดอร์ขาย · เอกสาร ZORT ยังจับคู่ไม่ได้':'ออเดอร์ขาย · ZORT ยังไม่ตัดสต็อก',
    'หลักฐานประเภทสินค้า':'รายการในออเดอร์ขาย แตกเซ็ตตาม Mapping',
    หมายเหตุ:'นับจากออเดอร์ขายชั่วคราว จะใช้จำนวนจริงจาก ZORT เมื่อเอกสารสำเร็จ'});
  }
 }
 const summary=[...groups.values()].sort((a,b)=>a.sku.localeCompare(b.sku)||a.channel.localeCompare(b.channel)).map(g=>{if(!Number.isSafeInteger(g.quantity))throw new Error('จำนวนสินค้า ZORT เกินขอบเขตที่รองรับ');return {sku:g.sku,ช่องทาง:g.channel,ชื่อสินค้า:g.product,[SALES_QUANTITY_FIELD]:g.quantity,'ออเดอร์ขายที่พบ SKU นี้':g.orders.size};});
 const sort=(a,b)=>(a['วันที่ขาย']||a['วันที่ ZORT']).localeCompare(b['วันที่ขาย']||b['วันที่ ZORT'])||a.ช่องทาง.localeCompare(b.ช่องทาง)||a.sku.localeCompare(b.sku);
 return {platformStock:summary,platformStockOrders:details.sort(sort),platformStockMonthly:platformStockMonthlyRows(details),platformStockExceptions:exceptions.sort(sort),platformStockGaps:gaps.sort((a,b)=>a.date.localeCompare(b.date)||a.channel.localeCompare(b.channel)||a.orderId.localeCompare(b.orderId))};
}

// Roll up the accepted order details so monthly and order-level totals use identical eligibility.
export function platformStockMonthlyRows(details){
 const groups=new Map();
 for(const r of details){
  const month=r['วันที่ขาย'].slice(0,7),key=JSON.stringify([month,r.ช่องทาง,r.sku]);
  const g=groups.get(key)??{month,channel:r.ช่องทาง,sku:r.sku,product:r.ชื่อสินค้า,quantity:0,pending:0,categories:[0,0,0],orders:new Set()};
  g.quantity+=r[SALES_QUANTITY_FIELD];g.pending+=Number.isSafeInteger(r[PENDING_ZORT_FIELD])?r[PENDING_ZORT_FIELD]:0;
  if(SALES_OUT_CATEGORY_FIELDS.every(f=>Number.isSafeInteger(r[f])&&r[f]>=0)&&SALES_OUT_CATEGORY_FIELDS.reduce((n,f)=>n+r[f],0)===r[SALES_QUANTITY_FIELD])SALES_OUT_CATEGORY_FIELDS.forEach((f,i)=>g.categories[i]+=r[f]);
  else g.categories[r['ประเภทสินค้า']==='ของขาย'?0:r['ประเภทสินค้า']==='ของแถม'?1:2]+=r[SALES_QUANTITY_FIELD];
  g.orders.add(r['เลขออเดอร์']);if(r.ชื่อสินค้า)g.product=r.ชื่อสินค้า;groups.set(key,g);
 }
 return [...groups.values()].sort((a,b)=>a.month.localeCompare(b.month)||a.channel.localeCompare(b.channel)||a.sku.localeCompare(b.sku)).map(g=>{
  if(!Number.isSafeInteger(g.quantity)||g.quantity<0)throw new Error('จำนวนสินค้า ZORT เกินขอบเขตที่รองรับ');
  return {เดือน:g.month,ช่องทาง:g.channel,sku:g.sku,ชื่อสินค้า:g.product,...Object.fromEntries(SALES_OUT_CATEGORY_FIELDS.map((f,i)=>[f,g.categories[i]])),[SALES_QUANTITY_FIELD]:g.quantity,[PENDING_ZORT_FIELD]:g.pending,'ออเดอร์ขายที่พบ SKU นี้':g.orders.size};
 });
}
