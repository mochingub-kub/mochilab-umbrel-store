import * as XLSX from 'xlsx';
import { text,numeric,cents,dateKey,channelFor,statusFor,ZORT_CHANNELS } from './engine.mjs';

const columns={
 zort:['รายการ','วันที่ทำรายการ','รหัสสินค้า','จำนวน','ราคารวม','มูลค่า','สถานะรายการ','ช่องทางการขาย','ประเภท'],
 shopee:['หมายเลขคำสั่งซื้อ','สถานะการสั่งซื้อ','วันที่ทำการสั่งซื้อ','เลขอ้างอิง SKU (SKU Reference No.)','จำนวน','ราคาขายสุทธิ','จำนวนเงินทั้งหมด'],
 tiktok:['Order ID','Order Status','Seller SKU','Quantity','SKU Subtotal After Discount','SKU Platform Discount','Created Time'],
};
export function csvRows(input){
 const rows=[];let row=[],field='',quoted=false;
 for(let i=0;i<input.length;i++){const c=input[i];if(c==='"'){if(quoted&&input[i+1]==='"'){field+='"';i++;}else if(!field||quoted)quoted=!quoted;else field+=c;}else if(c===','&&!quoted){row.push(field);field='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&input[i+1]==='\n')i++;row.push(field);rows.push(row);row=[];field='';}else field+=c;}
 if(quoted)throw new Error('CSV มีเครื่องหมายคำพูดที่ปิดไม่ครบ');if(field||row.length){row.push(field);rows.push(row);}return rows;
}
export function normalizeRecords(records,source){
 const orders=new Map(),errors=[],seenRows=new Set(),repeatedOrders=new Map();let lineCount=0,skipped=0;
 records.forEach((r,i)=>{try{
  const z=source==='zort',s=source==='shopee';
  const id=r[z?'รายการ':s?'หมายเลขคำสั่งซื้อ':'Order ID'];const rawDate=r[z?'วันที่ทำรายการ':s?'วันที่ทำการสั่งซื้อ':'Created Time'];
  if(z&&!text(rawDate)&&/^(Exported by|Date Time)$/.test(text(r['ประเภท']))){skipped++;return;}
  if(!text(id)&&!text(rawDate)){skipped++;return;}
  const signature=JSON.stringify(Object.entries(r).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,text(v)]));
  // ZORT lists a second unit of the same SKU as a separate, identical row. Accept it here; the order-total check below rejects real double exports.
  const repeatedRow=seenRows.has(signature);if(repeatedRow&&!z)throw new Error('พบแถวรายละเอียดซ้ำ กรุณาตรวจไฟล์ต้นทาง');seenRows.add(signature);
  if(typeof id==='number'&&!Number.isSafeInteger(id))throw new Error('เลขออเดอร์ถูกแปลงเป็นตัวเลขจนสูญเสียความแม่นยำ ให้ส่งออกเป็นข้อความ');
  if(!text(id))throw new Error('ไม่มีเลขออเดอร์');
  const channel=z?channelFor(r['ช่องทางการขาย']):s?'Shopee':'TikTok';const qty=numeric(r[z?'จำนวน':s?'จำนวน':'Quantity']);const returned=z?0:numeric(r[s?'จำนวนที่ส่งคืน':'Sku Quantity of return']);
  if(!Number.isSafeInteger(qty)||qty<0||!Number.isSafeInteger(returned)||returned<0||returned>qty)throw new Error('จำนวนขายหรือจำนวนคืนไม่ถูกต้อง');
  const rawStatus=text(r[z?'สถานะรายการ':s?'สถานะการสั่งซื้อ':'Order Status']);
  const cancelled=!z&&statusFor(channel,rawStatus).cancelled===1;
  const returnStatus=s?text(r['สถานะการคืนเงินหรือคืนสินค้า']):text(r['Cancelation/Return Type']);
  const refundCents=z?0:Math.max(...['Order Refund Amount','Refund Amount'].map(k=>cents(r[k])));
  const hasReturnStatus=returnStatus&&!/^(?:-|ไม่มี|none|no refund|cancel|cancellation)$/i.test(returnStatus);
  // Cancellation wins over refund metadata. Other return signals remain pending;
  // quantities and money in exports do not prove the final return outcome.
  const returnReview=!z&&!cancelled&&!!(returned>0||refundCents>0||hasReturnStatus);
  for(const key of [z?'ราคารวม':s?'ราคาขายสุทธิ':'SKU Subtotal After Discount',...(!z&& !s?['SKU Platform Discount']:[])])if(!text(r[key])||text(r[key])==='-')throw new Error('ไม่มีมูลค่าในช่อง '+key+' ต้องระบุ 0 หากไม่มีมูลค่า');
  const line={sourceRow:i+1,kind:z?text(r['ประเภท']):'ขายออก',date:dateKey(rawDate),channel,orderId:text(id),status:text(r[z?'สถานะรายการ':s?'สถานะการสั่งซื้อ':'Order Status']),sku:text(r[z?'รหัสสินค้า':s?'เลขอ้างอิง SKU (SKU Reference No.)':'Seller SKU']),product:text(r[z?'ชื่อสินค้า':s?'ชื่อสินค้า':'Product Name'])+(text(r[s?'ชื่อตัวเลือก':'Variation'])?' · '+text(r[s?'ชื่อตัวเลือก':'Variation']):''),qty,returned,valueCents:cents(r[z?'ราคารวม':s?'ราคาขายสุทธิ':'SKU Subtotal After Discount']),orderValueCents:cents(r[z?'มูลค่า':s?'จำนวนเงินทั้งหมด':'Order Amount']),reference:z?text(r['อ้างอิง']):'',note:z?text(r['หมายเหตุ']):'',category:z?text(r['หมวดหมู่']):''};
  if(source==='tiktok')line.valueCents+=cents(r['SKU Platform Discount']);if(!Number.isSafeInteger(line.valueCents))throw new Error('มูลค่าเกินขอบเขตที่คำนวณได้');line.orderValuePresent=!!text(r[z?'มูลค่า':s?'จำนวนเงินทั้งหมด':'Order Amount'])&&text(r[z?'มูลค่า':s?'จำนวนเงินทั้งหมด':'Order Amount'])!=='-';
  if(!z){line.refundCents=refundCents;line.returnStatus=returnStatus;if(returnReview)line.returnReview=true;}
  if(source==='tiktok'){const via=text(r['Order Channel']),creator=text(r['Creator Handle']);if(via)line.orderChannel=via;if(creator)line.creator=creator;}
  if(z)line.sourceChannel=text(r['ช่องทางการขาย'])||channel;
  // ZORT keeps payment apart from the order status. Older exports have no such column.
  if(z&&text(r['สถานะการชำระเงิน']))line.paymentStatus=text(r['สถานะการชำระเงิน']);
  if(!line.sku&&qty>0)throw new Error('ไม่มีรหัส SKU');if(!line.status)throw new Error('ไม่มีสถานะออเดอร์');
  if(line.valueCents<0||line.orderValueCents<0)throw new Error('มูลค่าติดลบ ต้องตรวจข้อมูลต้นทาง');
  const key=source+'|'+channel+'|'+line.orderId;let order=orders.get(key);if(!order){order={source,channel,orderId:line.orderId,date:line.date,key,lines:[]};orders.set(key,order);}if(order.date!==line.date||order.lines.some(l=>l.status!==line.status))throw new Error('ออเดอร์เดียวกันมีวันที่หรือสถานะขัดแย้ง');order.lines.push(line);lineCount++;if(repeatedRow)repeatedOrders.set(key,i+1);
 }catch(e){errors.push({row:i+1,message:e.message});}});
 for(const order of orders.values())if(source==='zort'&&ZORT_CHANNELS.includes(order.channel)){
  const totals=[...new Set(order.lines.filter(l=>l.orderValuePresent).map(l=>l.orderValueCents))];
  if(totals.length>1||(!totals.length&&order.lines.some(l=>l.valueCents>0)))errors.push({row:order.lines[0].sourceRow,message:'ยอดรวมเอกสาร ZORT ขาดหรือขัดแย้ง: '+order.orderId});
  else for(const line of order.lines)line.orderValueCents=totals[0]??0;
 }
 for(const [key,row] of repeatedOrders){const order=orders.get(key);const present=order.lines.filter(l=>l.orderValuePresent);const sum=order.lines.reduce((n,l)=>n+l.valueCents,0);
  if(!present.length||sum>present[0].orderValueCents)errors.push({row,message:'พบแถวรายละเอียดซ้ำ และยอดรวมสินค้าเกินยอดเอกสาร กรุณาตรวจไฟล์ต้นทาง: '+order.orderId});}
 const review={cancelledOrders:0,returnReviewOrders:0,warnings:[]};
 for(const order of orders.values()){
  if(source!=='zort'&&statusFor(order.channel,order.lines[0].status).cancelled===1)review.cancelledOrders++;
  if(order.lines.some(l=>l.returnReview)){
   order.returnReview={state:'pending',refundCents:Math.max(...order.lines.map(l=>l.refundCents??0)),returned:order.lines.reduce((n,l)=>n+l.returned,0)};
   review.returnReviewOrders++;
   if(review.warnings.length<100)review.warnings.push({orderId:order.orderId,row:order.lines[0].sourceRow,message:'รอตรวจผลคืนสินค้า/คืนเงิน · ยังไม่หักยอดขายหรือจำนวนขาย'});
  }
 }
 const dates=[...orders.values()].map(o=>o.date).sort();
 return {source,orders:[...orders.values()],rowCount:lineCount,orderCount:orders.size,from:dates[0]??'',to:dates.at(-1)??'',skipped,review,errors:errors.slice(0,100),errorCount:errors.length};
}
export function validateSourceFile(bytes,name){
 if(bytes.byteLength>8*1024*1024)throw new Error('ไฟล์ใหญ่เกิน 8 MB กรุณาแยกช่วงวันที่');
 if(!/\.(csv|xlsx)$/i.test(name))throw new Error('รองรับไฟล์ .csv และ .xlsx เท่านั้น');
}
export function parseFile(bytes,name){
 validateSourceFile(bytes,name);
 let tables=[],date1904=false;
 if(/\.csv$/i.test(name))tables=[csvRows(new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/^﻿/,''))];
 else if(/\.xlsx$/i.test(name)){
  const book=XLSX.read(bytes,{type:'array',cellDates:false,nodim:true});date1904=!!book.Workbook?.WBProps?.date1904;
  tables=book.SheetNames.map(n=>{const sheet=book.Sheets[n];let maxR=0,maxC=0;for(const k of Object.keys(sheet)){if(k[0]==='!')continue;const c=XLSX.utils.decode_cell(k);maxR=Math.max(maxR,c.r);maxC=Math.max(maxC,c.c);}if(maxR>20000||maxC>200)throw new Error('ไฟล์มีขนาดตารางเกินขอบเขตที่รองรับ');sheet['!ref']=XLSX.utils.encode_range({s:{r:0,c:0},e:{r:maxR,c:maxC}});return XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:true});});
 }else throw new Error('รองรับไฟล์ .csv และ .xlsx เท่านั้น');
 const recognized=[];for(const table of tables)for(let h=0;h<Math.min(table.length,8);h++){
  const headers=table[h].map(text);const source=Object.keys(columns).find(s=>columns[s].every(c=>headers.includes(c)));if(!source)continue;
  const data=table.slice(h+1).filter(r=>r.some(v=>text(v)));if(data.length>10000)throw new Error('รองรับไม่เกิน 10,000 แถวต่อไฟล์ กรุณาแยกช่วงวันที่');
  const records=data.map(r=>Object.fromEntries(headers.map((key,j)=>{let value=r[j]??'';if(date1904&&typeof value==='number'&&['วันที่ทำรายการ','วันที่ทำการสั่งซื้อ','Created Time'].includes(key))value+=1462;return [key,value];})));const parsed=normalizeRecords(records,source);parsed.headerRow=h+1;recognized.push(parsed);break;
 }
 if(recognized.length>1)throw new Error('พบตารางคำสั่งซื้อหลายชีต กรุณาแยกไฟล์ละหนึ่งตารางเพื่อป้องกันข้อมูลตกหล่น');if(recognized.length)return recognized[0];
 throw new Error('ไม่พบหัวตาราง Shopee, TikTok หรือ ZORT ที่ตรงกับไฟล์ตัวอย่าง กรุณาใช้รายงานคำสั่งซื้อรูปแบบเดิม');
}
