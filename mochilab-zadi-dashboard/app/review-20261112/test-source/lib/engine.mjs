import defaults from './rules.json' with { type: 'json' };
import {masterComponents,masterItem,skuClassification} from './sku-master.mjs';
import {CHANNELS,ZORT_CHANNELS} from './channels.mjs';
import {ZORT_QUANTITY_KIND} from './zort-quantities.mjs';
export {CHANNELS,ZORT_CHANNELS} from './channels.mjs';

export const DEFAULT_RULES = defaults;
export function text(value) { return value == null ? '' : String(value).trim(); }
export function numeric(value) {
  if (value == null || text(value) === '' || text(value) === '-') return 0;
  const n = typeof value === 'number' ? value : Number(text(value).replace(/[฿,\s]/g, ''));
  if (!Number.isFinite(n)) throw new Error('ค่าตัวเลขไม่ถูกต้อง');
  return n;
}
export function cents(value) { const n=Math.round(numeric(value)*100);if(!Number.isSafeInteger(n))throw new Error('มูลค่าเกินขอบเขตที่คำนวณได้อย่างแม่นยำ');return n; }
export function dateKey(value, source) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'number') return new Date(Math.floor(value - 25569) * 86400000).toISOString().slice(0, 10);
  const v = text(value); let y, m, d;
  const iso = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const slash = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (iso) [,y,m,d] = iso;
  else if (slash) { [,d,m,y] = slash; if (source === 'iso') [d,m] = [m,d]; }
  else throw new Error('รูปแบบวันที่ไม่ถูกต้อง');
  const n = new Date(Date.UTC(Number(y), Number(m)-1, Number(d)));
  if (n.getUTCFullYear() !== Number(y) || n.getUTCMonth()+1 !== Number(m) || n.getUTCDate() !== Number(d)) throw new Error('วันที่ไม่ถูกต้อง');
  return n.toISOString().slice(0, 10);
}
export function channelFor(value) {
  const v = text(value).toLowerCase();
  if (v==='eve and boy') return 'EVE AND BOY';
  if (v.includes('shopee')) return 'Shopee';
  if (v.includes('tiktok') || v.includes('tik tok')) return 'TikTok';
  if (v.includes('facebook')) return 'Facebook';
  if (v.includes('lazada')) return 'Lazada';
  if (v.replace(/\s+/g, '') === 'thaimart') return 'Thaimart';
  // ZORT names the channel 'LINE OA <shop>' or 'LINE'. Words such as 'online' must not match.
  if (/^line(?:\s|$)/.test(v)) return 'LINE';
  return 'Other';
}
// ZORT payment status (owner, 2026-12-15): a ZORT-channel order is a sale only when fully paid.
// The order status (for example "รอโอน" = waiting to leave the warehouse) says nothing about payment.
export const ZORT_PAID_STATUSES = ['ชำระครบ','ชำระเกิน'];
export function zortPayment(order) {
  if (order.source !== 'zort' || !ZORT_CHANNELS.includes(order.channel)) return null;
  const values = [...new Set(order.lines.map(l => l.paymentStatus).filter(Boolean))];
  if (!values.length) return null; // Older export without the payment column: keep the status rule.
  return {paid: values.every(v => ZORT_PAID_STATUSES.includes(v)), value: values.join(', ')};
}
export function orderFlags(order, rules = defaults) {
  const flags = statusFor(order.channel, order.lines[0]?.status, rules), payment = zortPayment(order);
  if (!payment || payment.paid || flags.sales !== 1) return flags;
  return {...flags, group: 'Pending Payment', sales: 0, stock: 0, paymentHold: payment.value};
}
export function statusFor(channel, value, rules = defaults) {
  let status = text(value);
  if (channel === 'Shopee' && status.startsWith('ผู้ซื้อได้รับสินค้าแล้ว')) status = 'ผู้ซื้อได้รับสินค้าแล้ว';
  const known = rules.statuses.find(r => r.channel === channel && r.status === status);
  if (known) return { ...known, known: true };
  if(channel==='TikTok'){
    const english={completed:['Completed',1,1],shipped:['Sales Active',1,1],delivered:['Sales Active',1,1],'to ship':['Sales Active',1,0],'awaiting shipment':['Sales Active',1,0],unpaid:['Pending Payment',0,0]};
    const match=Object.hasOwn(english,status.toLowerCase())?english[status.toLowerCase()]:null;
    if(match)return {group:match[0],gross:1,sales:match[1],cancelled:0,stock:match[2],known:true};
  }
  if (/ยกเลิก|cancel/i.test(status)) return { group:'Cancelled',gross:1,sales:0,cancelled:1,stock:0,known:true };
  if (/ยังไม่ชำระ|unpaid|รอชำระ/.test(status)) return { group:'Pending Payment',gross:1,sales:0,cancelled:0,stock:0,known:true };
  if (/^(รอส่ง|ที่จะจัดส่ง|ที่ต้องจัดส่ง|รอเข้ารับ|กำลังดำเนินการ|ขายแล้ว-รอจัดส่ง)$/.test(status)) return { group:'Sales Active',gross:1,sales:1,cancelled:0,stock:0,known:true };
  if (/^(จัดส่งแล้ว|จัดส่งสำเร็จแล้ว|กำลังจัดส่ง|การจัดส่ง|ผู้ซื้อได้รับสินค้าแล้ว)$/.test(status)) return { group:'Sales Active',gross:1,sales:1,cancelled:0,stock:1,known:true };
  return { group:'Unknown',gross:1,sales:0,cancelled:0,stock:0,known:false };
}
const correctionPattern = /ส่งผิด|ปรับ.*สต็อก|แก้ไข.*สต็อก|ตัดสินค้าโอนออก|ทำของหาย|สินค้าหาย|สูญหาย|คืน.*เงิน|correction|refund|cn\s/i;
const creditNotePattern = /^\s*(?:CN(?=\s|[-_:/#]|\d|$)|credit[\s-]*note\b|ใบลดหนี้)/i;
export function isCreditNote(order){return order.source==='zort'&&(creditNotePattern.test(text(order.orderId))||order.lines.some(line=>[line.kind,line.reference,line.note].some(value=>creditNotePattern.test(text(value)))));}
// Confirmed full lost-shipment reversals are explicit business rules, never inferred from CN text alone.
export function validateSalesReversals(rules){
  const list=rules.salesReversals??[];
  if(!Array.isArray(list)||list.length>200)throw new Error('รายการปรับยอดขายไม่ถูกต้อง');
  const originals=new Set(),notes=new Set();
  for(const r of list){
    if(!r||r.source!=='zort'||r.channel!=='Lazada'||r.reason!=='lost-shipment'||
      ['orderId','creditNoteId'].some(k=>typeof r[k]!=='string'||!r[k].trim()||r[k]!==r[k].trim()||r[k].length>150)||r.orderId===r.creditNoteId||
      ['orderDate','creditNoteDate'].some(k=>typeof r[k]!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r[k])||dateKey(r[k])!==r[k])||r.orderDate>r.creditNoteDate)
      throw new Error('ข้อมูลเชื่อม CN สินค้าสูญหายไม่ถูกต้อง');
    const key=JSON.stringify([r.source,r.channel,r.orderId]),cnKey=JSON.stringify([r.source,r.channel,r.creditNoteId]);
    if(originals.has(key)||notes.has(cnKey)||notes.has(key)||originals.has(cnKey))throw new Error('รายการปรับยอดขายหรือ CN ซ้ำ');
    originals.add(key);notes.add(cnKey);
  }
  return list;
}
function confirmedReversalLinks(records,rules){
  const sales=new Map(),notes=new Map();
  for(const r of validateSalesReversals(rules)){
    const matches=id=>records.filter(o=>o.source===r.source&&o.channel===r.channel&&o.orderId===id);
    const original=matches(r.orderId),cn=matches(r.creditNoteId);
    if(original.length!==1||cn.length!==1)throw new Error('ไม่พบเอกสารต้นฉบับและ CN ที่เชื่อมกันครบหนึ่งคู่ กรุณาตรวจรายการปรับยอดขาย');
    const sale=original[0],note=cn[0],first=sale.lines[0],cnFirst=note.lines[0];
    const quantity=order=>{
      const quantities=new Map();
      for(const l of order.lines){
        if(l.kind!=='ขายออก'||!l.sku||!Number.isSafeInteger(l.qty)||l.qty<=0||l.returned!==0)throw new Error('การปรับยอดสินค้าสูญหายต้องเป็นทั้งออเดอร์ที่ยังไม่มีรายการคืน');
        quantities.set(l.sku,(quantities.get(l.sku)??0)+l.qty);
      }
      return [...quantities].sort(([a],[b])=>a.localeCompare(b));
    };
    const saleFlags=first?statusFor(sale.channel,first.status,rules):{};
    if(!first||!cnFirst||(!saleFlags.sales&&!saleFlags.cancelled)||!sale.lines.some(l=>l.valueCents>0)||sale.lines.some(l=>l.date!==r.orderDate||l.orderValueCents!==first.orderValueCents)||note.lines.some(l=>l.date!==r.creditNoteDate)||isCreditNote(sale)||!isCreditNote(note)||cnFirst.status!=='สำเร็จ'||!Number.isSafeInteger(first.orderValueCents)||first.orderValueCents<=0||note.lines.some(l=>l.valueCents!==0||l.orderValueCents!==0)||JSON.stringify(quantity(sale))!==JSON.stringify(quantity(note)))
      throw new Error('CN สินค้าสูญหายไม่ตรงวันที่ จำนวน หรือมูลค่าที่รองรับ กรุณาตรวจเอกสารก่อนคำนวณ');
    sales.set(sale,{...r,originalSalesCents:first.orderValueCents});notes.set(note,{...r,originalSalesCents:first.orderValueCents});
  }
  return {sales,notes};
}
const giftPattern = /ของแถม|ของเถม|แถม|โปรโมชั่น|โปรโม|gift|promo/i;
export function marketplaceZeroValue(order,rules){
  if(!rules.marketplaceZeroValueTypes||!['shopee','tiktok'].includes(order.source)||!order.lines.length) return null;
  const zero=order.lines.filter(line=>line.valueCents===0&&line.qty>0);
  if(!zero.length) return null;
  if(order.lines.every(line=>line.valueCents===0)) return {orderType:'affiliate_sample',freeGiftLines:0};
  if(order.lines.some(line=>line.valueCents>0)) return {orderType:'has_free_gift',freeGiftLines:zero.length};
  return null;
}
function splitComponents(line, rules, findItem) {
  const components=masterComponents(line.sku,line.channel,rules,findItem);
  if(components?.length)return components;
  return [{component:line.sku,multiplier:1,type:'Mapping Missing'}];
}
// Pending return requests keep original units until a confirmed adjustment exists.
function netQuantity(line){return line.qty-(line.returnReview?0:line.returned);}
function allocate(total, weights) {
  const sum=weights.reduce((a,b)=>a+b,0);if(!sum)return weights.map(()=>0);
  const fractions=weights.map((w,i)=>{const exact=total*w/sum;return {i,value:Math.floor(exact),fraction:exact-Math.floor(exact)};});
  let remaining=total-fractions.reduce((n,r)=>n+r.value,0);
  for(const r of [...fractions].sort((a,b)=>b.fraction-a.fraction||a.i-b.i)){if(remaining--<=0)break;r.value++;}
  return fractions.map(r=>r.value);
}
export function calculate(records, rules = defaults, findItem = masterItem) {
  const rows = []; const issues = []; const orders = []; const stock = new Map(); const dailyProducts = new Map(); const dailyChannels = new Map(); const pairs = new Map();
  const reversals=confirmedReversalLinks(records,rules);
  const zort = records.filter(o=>o.source==='zort');
  const market = records.filter(o=>o.source!=='zort');
  const marketKeys = new Set(market.map(o=>o.channel+'|'+o.orderId));
  const marketByKey=new Map(market.map(o=>[JSON.stringify([o.channel,o.orderId]),o]));
  const quantityFacts=new Map();
  for(const order of zort)for(const line of order.lines){
    if(line.kind!=='ขายออก'||line.status!=='สำเร็จ'||!line.sku||line.qty<=0)continue;
    const matched=marketByKey.get(JSON.stringify([line.channel,line.orderId]));
    const commercial=matched?statusFor(matched.channel,matched.lines[0]?.status,rules).sales===1&&matched.lines.some(l=>l.valueCents>0&&netQuantity(l)>0):ZORT_CHANNELS.includes(line.channel)&&orderFlags(order,rules).sales===1;
    const notes=line.reference+' '+line.note;
    const giftType=rules.mappings.find(m=>m.active&&m.channel===line.channel&&m.parent===line.sku)?.type;
    const classification=reversals.notes.has(order)?'suppressed':reversals.sales.has(order)||isCreditNote(order)?'adjustment':
      matched&&!commercial?'excluded':line.valueCents>0?(commercial?'sold':'unclassified'):
      giftType==='Stock Adjustment'||correctionPattern.test(notes)?'adjustment':/^FG/i.test(line.sku)||/Gift/.test(giftType??'')||giftPattern.test(line.category+' '+notes)?'gift':'unclassified';
    const sourceChannel=line.channel==='Other'?(line.sourceChannel||line.channel):line.channel,orderKey=JSON.stringify([order.source,line.channel,sourceChannel,line.orderId]);
    const key=JSON.stringify([orderKey,line.date,line.sku,classification]);
    // Match order identity, never the marketplace parent/bundle SKU. Retain dispatch dates.
    const directSale=ZORT_CHANNELS.includes(line.channel)&&!isCreditNote(order)&&order.lines.some(l=>l.valueCents>0&&l.qty>0);
    const salesOrder=matched??order,saleLines=salesOrder.lines.filter(l=>(matched||l.kind==='ขายออก')&&l.valueCents>0&&netQuantity(l)>0);
    const salesEligible=commercial&&saleLines.length>0&&!reversals.sales.has(order)&&!isCreditNote(order);
    const orderMatch=!isCreditNote(order)&&(matched||directSale)?{channel:line.channel,orderId:line.orderId,basis:matched?'marketplace-raw':'zort-document',orderDate:salesOrder.date,salesEligible,salesUnits:salesEligible?saleLines.reduce((n,l)=>n+netQuantity(l),0):0,salesSku:[...new Set(saleLines.map(l=>l.sku))].join(', ')}:null;
    const fact=quantityFacts.get(key)??{date:line.date,channel:line.channel,sourceChannel,orderId:line.orderId,orderKey,sku:line.sku,product:line.product,classification,quantity:0,source:'ZORT',orderMatch};
    fact.quantity+=line.qty;quantityFacts.set(key,fact);
  }
  for(const [key,payload]of quantityFacts)rows.push({kind:ZORT_QUANTITY_KIND,date:payload.date,channel:payload.channel,key,payload});
  const actual = new Map(); const actualLines=new Map(); const zortExists = new Set();
  for (const order of zort) for (const line of order.lines) {
    if (line.kind !== 'ขายออก' || line.status !== 'สำเร็จ' || !line.sku) continue;
    const key = line.channel+'|'+line.orderId;
    zortExists.add(key);
    actual.set(key+'|'+line.sku,(actual.get(key+'|'+line.sku)??0)+line.qty);actualLines.set(key+'|'+line.sku,line);
  }
  const issueKeys=new Set();
  const addIssue = (date,channel,key,message,code) => { const unique=code+'|'+channel+'|'+key;if(issueKeys.has(unique))return;issueKeys.add(unique);issues.push({kind:'issue',date,channel,key:unique,payload:{code,message,key}}); };
  function stockLine(line, component, qty, flags, source, classification) {
    const key = line.channel+'|'+line.orderId+'|'+component.component;
    let entry = stock.get(key);
    if (!entry) { entry={date:line.date,channel:line.channel,orderId:line.orderId,sku:component.component,product:line.product,sold:0,gift:0,adjustment:0,unclassified:0,pending:0,expected:0,actual:0,review:0,source}; stock.set(key,entry); }
    if (classification==='sold') entry.sold+=qty;
    else if (classification==='gift') entry.gift+=qty;
    else if (classification==='adjustment') entry.adjustment+=qty;
    else { entry.unclassified+=qty; entry.review++; }
    if (source==='MARKETPLACE_RAW') { if (flags.stock) entry.expected+=qty; else entry.pending+=qty; }
    return entry;
  }
  for (const order of [...market,...zort.filter(o=>ZORT_CHANNELS.includes(o.channel))]) {
    const first=order.lines[0]; if (!first) continue;
    const flags=orderFlags(order,rules);
    if(flags.paymentHold)addIssue(first.date,order.channel,order.orderId,'ยังไม่ชำระครบใน ZORT ('+flags.paymentHold+') · ยังไม่นับยอดขาย','ZORT_PAYMENT_PENDING');
    if (!flags.known && order.channel!=='Other') addIssue(first.date,order.channel,order.orderId,'ไม่รู้จักสถานะ: '+first.status,'UNKNOWN_STATUS');
    if(order.returnReview&&!flags.cancelled)addIssue(first.date,order.channel,order.orderId,'รอตรวจผลคืนสินค้า/คืนเงิน · ยอดคืนที่แจ้ง '+(order.returnReview.refundCents/100).toFixed(2)+' บาท · ยังไม่หักยอดขายหรือจำนวนขาย','PENDING_RETURN_REVIEW');
    const zeroType=marketplaceZeroValue(order,rules);
    const isZort=order.source==='zort',creditNote=isCreditNote(order),reversal=reversals.sales.get(order),linkedNote=reversals.notes.get(order);
    const lines=order.lines.filter(l=>!isZort||l.kind==='ขายออก');
    for(const line of lines)if(!findItem(line.sku))addIssue(line.date,line.channel,line.orderId+'|'+line.sku,'ไม่พบ SKU ในทะเบียนสินค้า: '+line.sku+' · รอยืนยันประเภทและส่วนประกอบ','SKU_MASTER_MISSING');
    const paid=lines.filter(l=>l.valueCents>0&&netQuantity(l)>0);
    const eligible=flags.sales===1&&paid.length>0&&!creditNote&&!reversal;
    // ZORT channels (Facebook and others) carry gifts as zero-value lines in paid sale documents.
    // Count them like marketplace gift lines. Stock classification keeps its own rules.
    const zortGifts=isZort&&ZORT_CHANNELS.includes(order.channel)&&!zeroType&&rules.marketplaceZeroValueTypes&&eligible?lines.filter(l=>l.valueCents===0&&l.qty>0).length:0;
    const sales=eligible ? isZort ? first.orderValueCents : paid.reduce((a,l)=>a+l.valueCents,0) : 0;
    const allocations=allocate(sales,paid.map(l=>l.valueCents));
    const units=eligible ? paid.reduce((a,l)=>a+netQuantity(l),0) : 0;
    const productEntries=new Map();
    for(let i=0;i<paid.length;i++) {
      const l=paid[i]; if(!eligible)continue;
      const entry=productEntries.get(l.sku)??{sku:l.sku,product:l.product,...skuClassification(l.sku,findItem),units:0,salesCents:0};
      entry.units+=netQuantity(l);entry.salesCents+=allocations[i];productEntries.set(l.sku,entry);
    }
    const result={...zeroType,...(zortGifts?{orderType:'has_free_gift',freeGiftLines:zortGifts}:{}),orderId:order.orderId,date:first.date,channel:order.channel,status:first.status,canonical:reversal?'Lost Shipment':creditNote?'Credit Note':flags.group,...(creditNote?{documentType:'credit-note'}:{}),...(reversal?{salesReversal:{reason:reversal.reason,originalSalesCents:reversal.originalSalesCents,creditNoteId:reversal.creditNoteId,date:reversal.creditNoteDate,compensationCents:null}}:{}),...(linkedNote?{linkedOrderId:linkedNote.orderId,linkedOriginalSalesCents:linkedNote.originalSalesCents,stockMovementSuppressed:true}:{}),salesEligible:eligible,reported:flags.sales===1&&!creditNote&&!reversal,grossEligible:flags.gross===1&&!creditNote,cancelled:flags.cancelled===1||!!reversal,stockEligible:flags.stock===1,salesCents:sales,units,skuCount:productEntries.size,composition:reversal?[...new Set(lines.map(l=>l.sku))].join(', '):[...productEntries.keys()].join(', '),...(order.returnReview&&!flags.cancelled?{returnReview:order.returnReview}:{}),detailCoverage:'raw',detailLines:lines.map(l=>({sku:l.sku,product:l.product,...skuClassification(l.sku,findItem),qty:l.qty,returned:l.returned,refundCents:l.refundCents??0,returnStatus:l.returnStatus??'',returnReview:!!l.returnReview,valueCents:l.valueCents,...(zeroType?.orderType==='has_free_gift'&&l.valueCents===0&&l.qty>0?{lineType:'free_gift'}:{})}))};
    orders.push(result);
    rows.push({kind:'order',date:first.date,channel:order.channel,key:order.channel+'|'+order.orderId,payload:result});
    if(eligible) {
      const ck=first.date+'|'+order.channel;const c=dailyChannels.get(ck)??{date:first.date,channel:order.channel,salesCents:0,orders:0,units:0};c.salesCents+=sales;c.orders++;c.units+=units;dailyChannels.set(ck,c);
      for(const p of productEntries.values()){const pk=ck+'|'+p.sku;const d=dailyProducts.get(pk)??{date:first.date,channel:order.channel,sku:p.sku,product:p.product,orders:0,units:0,salesCents:0};d.orders++;d.units+=p.units;d.salesCents+=p.salesCents;dailyProducts.set(pk,d);}
      for(const a of productEntries.values())for(const b of productEntries.values()){if(a.sku===b.sku)continue;const pk=ck+'|'+a.sku+'|'+b.sku;const p=pairs.get(pk)??{date:first.date,channel:order.channel,primary:a.sku,secondary:b.sku,orders:0,units:0,salesCents:0};p.orders++;p.units+=b.units;p.salesCents+=b.salesCents;pairs.set(pk,p);}
    }
    for(const line of lines) {
      // The linked CN documents the same lost goods; it is not a second dispatch or a stock return.
      if(linkedNote)continue;
      const net=netQuantity(line);
      if(net<0){addIssue(line.date,line.channel,line.orderId,'จำนวนคืนมากกว่าจำนวนขาย','INVALID_RETURN');continue;}
      if((!flags.sales&&!reversal)||!net)continue;
      const components=isZort ? [{component:line.sku,multiplier:1,type:rules.mappings.find(m=>m.active&&m.channel===line.channel&&m.parent===line.sku)?.type??'Direct SKU'}] : splitComponents(line,rules,findItem);
      for(const component of components){
        let classification=reversal||creditNote?'adjustment':line.valueCents>0?'sold':zeroType?'gift':/Gift/.test(component.type)?'gift':component.type==='Stock Adjustment'||correctionPattern.test(line.reference+' '+line.note)?'adjustment':/^FG/i.test(line.sku)||giftPattern.test(line.category+' '+line.note)?'gift':'unclassified';
        if(component.type==='Mapping Missing'){classification='unclassified';addIssue(line.date,line.channel,line.orderId+'|'+line.sku,'ยังไม่มี Mapping สำหรับ '+line.sku,'MAPPING_MISSING');}
        if(classification==='unclassified')addIssue(line.date,line.channel,line.orderId+'|'+line.sku,'รายการมูลค่า 0 ที่ยังไม่จัดประเภท: '+line.sku,'ZERO_VALUE_UNCLASSIFIED');
        stockLine(line,component,net*component.multiplier,flags,isZort?'ZORT_DIRECT':'MARKETPLACE_RAW',classification);
      }
    }
  }
  for(const order of zort)for(const line of order.lines){
    if(line.kind!=='ขายออก'||line.status!=='สำเร็จ'||ZORT_CHANNELS.includes(line.channel)||marketKeys.has(line.channel+'|'+line.orderId))continue;
    const notes=line.reference+' '+line.note;
    const classification=line.channel==='EVE AND BOY'?'MANUAL CORRECTION':correctionPattern.test(notes)?'MANUAL CORRECTION':line.valueCents===0&&giftPattern.test(notes+' '+line.category)?'MANUAL GIFT':'REVIEW REQUIRED';
    const manual={date:line.date,channel:line.channel,orderId:line.orderId,sku:line.sku,product:line.product,units:line.qty,classification,reference:line.reference};
    rows.push({kind:'manual',date:line.date,channel:line.channel,key:line.sourceRow+'|'+line.orderId+'|'+line.sku,payload:manual});
    if(classification==='REVIEW REQUIRED')addIssue(line.date,line.channel,line.orderId+'|'+line.sku,'เอกสาร ZORT ที่ไม่มีออเดอร์ตรงกัน ต้องตรวจประเภท','MANUAL_REVIEW');
    else stockLine(line,{component:line.sku,multiplier:1},line.qty,{stock:1},'ZORT_MANUAL',classification==='MANUAL GIFT'?'gift':'adjustment');
  }
  for(const [key,qty] of actual){const line=actualLines.get(key);if(!marketKeys.has(line.channel+'|'+line.orderId)||stock.has(key))continue;
    stock.set(key,{date:market.find(o=>o.channel===line.channel&&o.orderId===line.orderId)?.date??line.date,channel:line.channel,orderId:line.orderId,sku:line.sku,product:line.product,sold:0,gift:0,adjustment:0,unclassified:0,pending:0,expected:0,actual:qty,review:0,source:'MARKETPLACE_RAW'});
    addIssue(line.date,line.channel,line.orderId+'|'+line.sku,'ZORT ตัดสินค้า '+line.sku+' แต่ไม่มีรายการที่ควรตัดใน Marketplace','STOCK_UNEXPECTED');
  }
  const regularNames=new Map();for(const order of zort)for(const line of order.lines)if(line.sku&&!/^BD|^GWP/.test(line.sku))regularNames.set(line.sku,line.product);
  for(const [key,s]of stock){
    if(s.source==='MARKETPLACE_RAW'){s.actual=actual.get(key)??0;s.exists=zortExists.has(s.channel+'|'+s.orderId);s.variance=s.actual-s.expected;}
    else {s.actual=0;s.expected=0;s.variance=0;s.exists=true;}
    s.physical=s.sold+s.gift+s.adjustment+s.unclassified;
    s.product=regularNames.get(s.sku)??s.product;
    s.status=s.review?'CHECK':s.source==='MARKETPLACE_RAW'&&s.variance!==0?'CHECK':s.pending?'PENDING':s.source==='MARKETPLACE_RAW'?'MATCH':'ZORT SOURCE';
    rows.push({kind:'stock',date:s.date,channel:s.channel,key,payload:s});
  }
  for(const [key,payload]of dailyChannels)rows.push({kind:'channel',date:payload.date,channel:payload.channel,key,payload});
  for(const [key,payload]of dailyProducts)rows.push({kind:'product',date:payload.date,channel:payload.channel,key,payload});
  for(const [key,payload]of pairs)rows.push({kind:'pair',date:payload.date,channel:payload.channel,key,payload});
  rows.push(...issues);
  for(const row of rows)for(const [key,value] of Object.entries(row.payload))if(typeof value==='number'&&!Number.isSafeInteger(value))throw new Error('ยอดหรือจำนวนเกินขอบเขตที่คำนวณได้: '+key);
  const summary={salesCents:[...dailyChannels.values()].reduce((a,r)=>a+r.salesCents,0),orders:orders.filter(o=>o.salesEligible).length,units:orders.reduce((a,o)=>a+o.units,0),issues:issues.length,from:rows.map(r=>r.date).sort()[0]??'',to:rows.map(r=>r.date).sort().at(-1)??'',records:records.length};
  return {rows,summary};
}

export function aggregate(rows) {
  const channels=new Map(), products=new Map(), days=new Map(), stock=new Map(), pairs=new Map();const orders=[],issues=[],manual=[];
  let salesCents=0,orderCount=0,units=0;
  for(const r of rows){const p=typeof r.payload==='string'?JSON.parse(r.payload):r.payload;
    if(r.kind==='channel'){salesCents+=p.salesCents;orderCount+=p.orders;units+=p.units;const c=channels.get(p.channel)??{channel:p.channel,salesCents:0,orders:0,units:0};for(const k of ['salesCents','orders','units'])c[k]+=p[k];channels.set(p.channel,c);const d=days.get(p.date)??{date:p.date,salesCents:0,orders:0,units:0};for(const k of ['salesCents','orders','units'])d[k]+=p[k];d[p.channel]=(d[p.channel]??0)+p.salesCents;days.set(p.date,d);}
    if(r.kind==='product'){const item=products.get(p.sku)??{sku:p.sku,product:p.product,...skuClassification(p.sku),salesCents:0,orders:0,units:0,channels:{}};for(const k of ['salesCents','orders','units'])item[k]+=p[k];item.channels[p.channel]=(item.channels[p.channel]??0)+p.salesCents;products.set(p.sku,item);}
    if(r.kind==='order')orders.push(p);
    if(r.kind==='issue')issues.push({...p,date:r.date,channel:r.channel});
    if(r.kind==='manual')manual.push(p);
    if(r.kind==='pair'){const key=p.primary+'|'+p.secondary;const x=pairs.get(key)??{primary:p.primary,secondary:p.secondary,orders:0,units:0,salesCents:0};for(const k of ['orders','units','salesCents'])x[k]+=p[k];pairs.set(key,x);}
    if(r.kind==='stock'){const s=stock.get(p.sku)??{sku:p.sku,product:p.product,sold:0,gift:0,adjustment:0,unclassified:0,physical:0,pending:0,expected:0,actual:0,variance:0,review:0,rawOrders:0,matchedOrders:0,missingOrders:0,short:0,excess:0};for(const k of ['sold','gift','adjustment','unclassified','physical','pending','expected','actual','variance','review'])s[k]+=p[k]??0;if(p.source==='MARKETPLACE_RAW'){s.rawOrders++;if(p.exists)s.matchedOrders++;else s.missingOrders++;s.short+=Math.max(0,-p.variance);s.excess+=Math.max(0,p.variance);}stock.set(p.sku,s);}
  }
  for(const s of stock.values())s.status=s.review||s.short||s.excess?'CHECK':s.pending?'PENDING':s.rawOrders?'MATCH':'ZORT SOURCE';
  const commercial=orders.filter(o=>o.salesEligible),values=commercial.map(o=>o.salesCents).sort((a,b)=>a-b),middle=Math.floor(values.length/2),medianCents=values.length?(values.length%2?values[middle]:Math.round((values[middle-1]+values[middle])/2)):0;
  const baskets=[{label:'ต่ำกว่า ฿350',min:0,max:35000},{label:'฿350–699',min:35000,max:70000},{label:'฿700–999',min:70000,max:100000},{label:'฿1,000 ขึ้นไป',min:100000,max:Infinity}].map(b=>{const matches=commercial.filter(o=>o.salesCents>=b.min&&o.salesCents<b.max),value=matches.reduce((n,o)=>n+o.salesCents,0);return {label:b.label,orders:matches.length,salesCents:value,orderShare:orderCount?matches.length/orderCount:0,salesShare:salesCents?value/salesCents:0};});
  const monthly=new Map();for(const d of days.values()){const month=d.date.slice(0,7),m=monthly.get(month)??{month,salesCents:0,orders:0,units:0};for(const k of ['salesCents','orders','units'])m[k]+=d[k];for(const c of CHANNELS)m[c]=(m[c]??0)+(d[c]??0);monthly.set(month,m);}
  const channelRows=[...channels.values()].map(c=>({...c,aovCents:c.orders?Math.round(c.salesCents/c.orders):0,unitsPerOrder:c.orders?c.units/c.orders:0,contribution:salesCents?c.salesCents/salesCents:0})).sort((a,b)=>b.salesCents-a.salesCents),reportedOrders=orders.filter(o=>o.reported??true).length;
  return {summary:{salesCents,orders:orderCount,units,aovCents:orderCount?Math.round(salesCents/orderCount):0,medianCents,unitsPerOrder:orderCount?units/orderCount:0,reportedOrders,giftOnlyOrders:Math.max(0,reportedOrders-commercial.length),cancelled:orders.filter(o=>o.cancelled).length,grossOrders:orders.filter(o=>o.grossEligible??true).length,issues:issues.length},qa:{orderSalesDifferenceCents:commercial.reduce((n,o)=>n+o.salesCents,0)-salesCents,orderCountDifference:commercial.length-orderCount,orderUnitsDifference:commercial.reduce((n,o)=>n+o.units,0)-units,productSalesDifferenceCents:[...products.values()].reduce((n,p)=>n+p.salesCents,0)-salesCents,productUnitsDifference:[...products.values()].reduce((n,p)=>n+p.units,0)-units,basketSalesDifferenceCents:baskets.reduce((n,b)=>n+b.salesCents,0)-salesCents},baskets,monthly:[...monthly.values()].sort((a,b)=>a.month.localeCompare(b.month)),channels:channelRows,products:[...products.values()].sort((a,b)=>b.salesCents-a.salesCents),daily:[...days.values()].sort((a,b)=>a.date.localeCompare(b.date)),stock:[...stock.values()].sort((a,b)=>b.physical-a.physical),orders:orders.sort((a,b)=>b.date.localeCompare(a.date)||b.salesCents-a.salesCents),issues,manual,pairs:[...pairs.values()].sort((a,b)=>b.orders-a.orders)};
}
