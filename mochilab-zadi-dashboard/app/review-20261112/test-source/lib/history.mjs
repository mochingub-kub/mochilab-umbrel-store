import {aggregate,dateKey,CHANNELS} from './engine.mjs';
import {ZORT_QUANTITY_KIND,ZORT_QUANTITY_CLASSES,validOrderMatch} from './zort-quantities.mjs';

// The archive is a set of verified facts, not a substitute for missing raw files.
export function validateHistory(input){
 const allowed=new Set(['channel','product','order','stock','manual','pair',ZORT_QUANTITY_KIND]);
 if(input?.version!==1||!Array.isArray(input.rows)||!input.rows.length||input.rows.length>30000)throw new Error('ไฟล์ประวัติไม่ถูกต้อง');
 const {from,to,closedThrough}=input;if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||dateKey(from)!==from||dateKey(to)!==to||from>to||closedThrough!==to)throw new Error('ช่วงประวัติไม่ถูกต้อง');
 const keys=new Set();
 for(const row of input.rows){
  if(!allowed.has(row.kind)||typeof row.key!=='string'||!row.key||typeof row.channel!=='string'||![...CHANNELS,'Other','All'].includes(row.channel)||typeof row.date!=='string'||dateKey(row.date)!==row.date||row.date<from||row.date>to||!row.payload||typeof row.payload!=='object')throw new Error('พบรายการประวัติไม่ถูกต้อง');
  const key=row.kind+'|'+row.key;if(keys.has(key))throw new Error('พบคีย์ซ้ำในประวัติ: '+key);keys.add(key);
  if(row.payload.date!==row.date||row.payload.channel!==row.channel)throw new Error('วันที่หรือช่องทางขัดแย้งในประวัติ');
  if(row.kind===ZORT_QUANTITY_KIND&&(!ZORT_QUANTITY_CLASSES.includes(row.payload.classification)||!Number.isSafeInteger(row.payload.quantity)||row.payload.quantity<=0||['sku','orderId','orderKey','sourceChannel'].some(k=>typeof row.payload[k]!=='string'||!row.payload[k].trim())||row.payload.source!=='ZORT'))throw new Error('จำนวนสินค้า ZORT ในประวัติไม่ถูกต้อง');
  if(row.kind===ZORT_QUANTITY_KIND&&row.payload.orderMatch!=null&&(!validOrderMatch(row.payload)||dateKey(row.payload.orderMatch.orderDate)!==row.payload.orderMatch.orderDate))throw new Error('หลักฐานจับคู่ออเดอร์ ZORT ไม่ถูกต้อง');
  if(row.kind===ZORT_QUANTITY_KIND&&row.payload.orderMatch?.salesEligible!=null){const m=row.payload.orderMatch;if(typeof m.salesEligible!=='boolean'||!Number.isSafeInteger(m.salesUnits)||m.salesUnits<0||(m.salesEligible&&m.salesUnits===0)||typeof m.salesSku!=='string'||(m.salesEligible&&!m.salesSku.trim()))throw new Error('หลักฐานออเดอร์ขาย ZORT ไม่ถูกต้อง');}
  for(const field of ['salesCents','orders','units','sold','gift','adjustment','unclassified','physical','pending','expected','actual','review'])if(row.payload[field]!=null&&(!Number.isSafeInteger(row.payload[field])||row.payload[field]<0))throw new Error('พบยอดหรือจำนวนประวัติไม่ถูกต้อง');
 }
 const report=aggregate(input.rows);
 if(Object.values(report.qa).some(n=>n!==0))throw new Error('ยอดออเดอร์ สินค้า หรือตะกร้าไม่ตรงกับยอดช่องทาง');
 for(const month of report.monthly){const detail=aggregate(input.rows.filter(r=>r.date.startsWith(month.month)));if(Object.values(detail.qa).some(n=>n!==0))throw new Error('ยอดรายเดือนไม่ตรงกัน: '+month.month);for(const channel of detail.channels){const check=aggregate(input.rows.filter(r=>r.date.startsWith(month.month)&&r.channel===channel.channel));if(Object.values(check.qa).some(n=>n!==0))throw new Error('ยอดรายช่องทางไม่ตรงกัน: '+month.month+' '+channel.channel);}}
 const groups=new Map();for(const row of input.rows){if(!['channel','product','order'].includes(row.kind))continue;const k=row.date+'|'+row.channel;const group=groups.get(k)??[];group.push(row);groups.set(k,group);}for(const [key,rows]of groups){if(Object.values(aggregate(rows).qa).some(n=>n!==0))throw new Error('ยอดรายวันและช่องทางไม่ตรงกัน: '+key);}
 const {rows,...metadata}=input;
 return {rows,metadata:{...metadata,name:String(input.name??'ประวัติจากชีต').slice(0,200),summary:report.summary,monthly:report.monthly,verifiedAt:new Date().toISOString()}};
}
