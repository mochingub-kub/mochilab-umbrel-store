import {cents,dateKey,numeric,text} from '../review-20261112/test-source/lib/engine.mjs';

export class EveOverlapError extends Error {
  constructor(){super('ช่วงรายงาน EVE AND BOY ซ้อนกับไฟล์ที่นำเข้าแล้ว');}
}
export const EVE_CHANNEL='EVE AND BOY';
export const EVE_NOTE='ยอดหน้าร้าน EVE AND BOY (ราคาที่ลูกค้าจ่าย) · ประมาณการ';
// Product barcodes on EVE AND BOY sales reports, matched to catalog SKUs by product name (owner file, 2026-12-17).
// Links learned from imported EVE rows take priority. The cleansing gel barcode is the original gel SC0001 (owner, 2026-12-17).
export const EVE_BARCODES=Object.freeze({
  '8858992294882':'FR0001','8858992294851':'FR0002','8858992294875':'FR0003','8858992294844':'FR0004','8858992294868':'FR0005',
  '8859510309583':'MUC1001','8859510309835':'MUC1002','8859510309842':'MUC1003','8859510309859':'MUC1004',
  '8859310703239':'MUL1001','8859310703246':'MUL1002','8859310703253':'MUL1003','8859310703260':'MUL1004',
  '8859310703277':'MUL1005','8859310703284':'MUL1006','8859310703291':'MUL1007',
  '8859762805765':'MUP0001','8869301601819':'SC0002','8869301601826':'SC0003','8859301601797':'SC0004','8859301601803':'SC0001'});
const columns=['Trans Date','Brand Code','Store Code','PRODUCT_CODE','PRODUCT_NAME','PRODUCT_STATUS','RSP','QTY','NETSALES','UNIT_PRICE'];
export function parseEve(tables,lookup,skuByCode) {
  const table=tables.find(({name})=>name==='Sales Report')?.rows;
  if(!table||!/^Date:/.test(text(table[0]?.[0]))) return null;
  const range=/^Date:\s*(\d{4}-\d\d-\d\d) to (\d{4}-\d\d-\d\d)$/.exec(text(table[0][0]));
  const header=table.findIndex((row,i)=>i<8&&columns.every(field=>row.map(text).includes(field)));
  if(!range||dateKey(range[1])!==range[1]||dateKey(range[2])!==range[2]||range[1]>range[2]||
      text(table[1]?.[0])!=='Brand: ZADI&JO'||text(table[2]?.[0])!=='Store: All Stores'||header<0){
    throw new Error('หัวรายงาน EVE AND BOY ไม่ถูกต้อง ต้องใช้ ZADI&JO · All Stores');
  }
  const fields=table[header].map(text),orders=[],errors=[],seen=new Set();
  const rows=table.slice(header+1).filter(row=>row.some(text));
  if(rows.length>10000) throw new Error('รองรับไม่เกิน 10,000 แถวต่อไฟล์');
  for(const [index,row] of rows.entries()){
    try{
      const data=Object.fromEntries(fields.map((field,i)=>[field,row[i]]));
      const day=dateKey(data['Trans Date']),store=text(data['Store Code']),code=text(data.PRODUCT_CODE);
      const qty=numeric(data.QTY),net=cents(data.NETSALES),unit=cents(data.UNIT_PRICE),rsp=cents(data.RSP);
      const sku=skuByCode?.get(code), item=sku&&lookup?.(sku);
      if(!item) throw new Error('ไม่พบรหัสสินค้า EVE AND BOY ในทะเบียน: '+code);
      if(day<range[1]||day>range[2]||text(data['Brand Code'])!=='ZADI&JO'||!store||
        !text(data.QTY)||!text(data.NETSALES)||!text(data.UNIT_PRICE)||!text(data.RSP)||
        !Number.isSafeInteger(qty)||qty<=0||net<0||unit<0||rsp<0||net!==qty*unit){
        throw new Error('วันที่ ร้าน จำนวน หรือยอดสุทธิของ EVE AND BOY ไม่ถูกต้อง');
      }
      const id=JSON.stringify([day,store,code]);
      if(seen.has(id)) throw new Error('พบวันที่ ร้าน และรหัสสินค้า EVE AND BOY ซ้ำในไฟล์');
      seen.add(id);
      const lines=[{sku,product:item.name,qty,valueCents:net,unitPriceCents:unit,referencePriceCents:rsp,
        sourceRow:header+2+index,status:'Sell-out estimate'}];
      orders.push({source:'eve',channel:EVE_CHANNEL,orderId:id,date:day,reportFrom:range[1],reportTo:range[2],
        store,productCode:code,lines});
    }catch(error){errors.push({row:header+2+index,message:error.message});}
  }
  return {source:'eve',orders,rowCount:orders.length,orderCount:orders.length,from:range[1],to:range[2],
    skipped:0,errors:errors.slice(0,100),errorCount:errors.length,
    review:{cancelledOrders:0,returnReviewOrders:0,warnings:[{row:0,message:EVE_NOTE+' · ใช้ NETSALES'}]}};
}

export function eveFacts(records) {
  const byDay=new Map(),facts=[];
  for(const record of records){
    const {date,orderId}=record,{sku,product,qty,valueCents}=record.lines[0];
    const payload={date,channel:EVE_CHANNEL,sku,product,orders:0,units:qty,salesCents:valueCents};
    facts.push({kind:'estimate',date,channel:EVE_CHANNEL,key:orderId,payload});
    const day=byDay.get(date)??{salesCents:0,units:0,products:new Map()};
    day.salesCents+=valueCents;
    day.units+=qty;
    const item=day.products.get(sku)??{...payload,salesCents:0,units:0};
    item.salesCents+=valueCents;
    item.units+=qty;
    day.products.set(sku,item);
    byDay.set(date,day);
  }
  for(const [date,day] of byDay){
    facts.push({kind:'channel',date,channel:EVE_CHANNEL,key:EVE_CHANNEL,
      payload:{date,channel:EVE_CHANNEL,salesCents:day.salesCents,units:day.units,orders:0}});
    for(const [sku,payload] of day.products) facts.push({kind:'product',date,channel:EVE_CHANNEL,key:sku,payload});
  }
  return facts;
}
