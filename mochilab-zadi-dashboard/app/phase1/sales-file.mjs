import {parseEve} from './eve.mjs';
import * as XLSX from 'xlsx';
import { csvRows,normalizeRecords,parseFile,validateSourceFile } from '../review-20261112/test-source/lib/importer.mjs';
import { cents,channelFor,text,ZORT_CHANNELS,isCreditNote } from '../review-20261112/test-source/lib/engine.mjs';

function checkDimensions(rows,columns) {
  if (rows>20000||columns>200) throw new Error('ตารางต้องมีไม่เกิน 20,000 แถวและ 200 คอลัมน์');
}
const shippingColumn='ค่าส่ง (ที่เรียกเก็บจากลูกค้า)';
export const salesHeaders={
    zort:['รายการ','วันที่ทำรายการ','รหัสสินค้า','จำนวน','ราคารวม','มูลค่า','สถานะรายการ','ช่องทางการขาย','ประเภท'],
    shopee:['หมายเลขคำสั่งซื้อ','วันที่ทำการสั่งซื้อ','สถานะการสั่งซื้อ','เลขอ้างอิง SKU (SKU Reference No.)','จำนวน','ราคาขายสุทธิ','จำนวนเงินทั้งหมด'],
    tiktok:['Order ID','Created Time','Order Status','Seller SKU','Quantity','SKU Subtotal After Discount','SKU Platform Discount']
  };
const dateHeaders=new Set(Object.values(salesHeaders).map(headers=>headers[1]));
export const optionalSalesHeaders={
  tiktok:['Product Name','Variation','Sku Quantity of return','Cancelation/Return Type','Order Refund Amount','Refund Amount','Order Amount'],
  shopee:['ชื่อสินค้า','ชื่อตัวเลือก','จำนวนที่ส่งคืน','สถานะการคืนเงินหรือคืนสินค้า','Order Refund Amount','Refund Amount'],
  zort:['ชื่อสินค้า','หมวดหมู่','อ้างอิง','หมายเหตุ',shippingColumn]
};

function parseAliased(tables,date1904,aliases,channelAliases) {
  const mapChannel=value=>channelAliases.get(text(value).toLowerCase())??value;
  const recognized=[];
  for (const table of tables) {
    for (let index=0;index<Math.min(table.length,8);index++) {
      const original=table[index].map(text);
      const direct=Object.keys(salesHeaders).find(source=>salesHeaders[source].every(key=>original.includes(key)));
      const matches=[];
      for (const source of direct?[direct]:Object.keys(salesHeaders)) {
        const mapping=new Map(aliases.filter(alias=>alias.source===source).map(alias=>[alias.alias,alias.field]));
        const fields=original.map(key=>original.includes(mapping.get(key))?key:mapping.get(key)??key);
        if (salesHeaders[source].every(key=>fields.includes(key))) matches.push({source,fields});
      }
      if (!matches.length) continue;
      if (matches.length!==1) throw new Error('หัวคอลัมน์ตรงกับรูปแบบไฟล์มากกว่าหนึ่งแบบ');
      const {source,fields}=matches[0];
      if(fields.some((name,column)=>name!==original[column]&&fields.indexOf(name)!==fields.lastIndexOf(name))){
        throw new Error('พบหัวคอลัมน์ซ้ำหลังจับคู่');
      }
      const data=table.slice(index+1).filter(row=>row.some(value=>text(value)));
      if (data.length>10000) throw new Error('รองรับไม่เกิน 10,000 แถวต่อไฟล์ กรุณาแยกช่วงวันที่');
      const records=data.map(row=>Object.fromEntries(fields.map((key,column)=>{
        const raw=row[column]??'';
        const value=source==='zort'&&key==='ช่องทางการขาย'?mapChannel(raw):raw;
        return [key,date1904&&typeof value==='number'&&dateHeaders.has(key)?value+1462:value];
      })));
      const parsed=normalizeRecords(records,source);
      if(source==='zort'){
        const channelIndex=fields.indexOf('ช่องทางการขาย');
        for(const order of parsed.orders) for(const line of order.lines){
          line.sourceChannel=text(data[line.sourceRow-1][channelIndex])||line.channel;
        }
      }
      parsed.headerRow=index+1;
      table[index]=fields;
      recognized.push(parsed);
      break;
    }
  }
  if (recognized.length>1) throw new Error('พบตารางคำสั่งซื้อหลายชีต กรุณาแยกไฟล์ละหนึ่งตาราง');
  return recognized[0];
}

export function parseSalesFile(bytes,filename,aliases=[],sourceChannels=[],findItem,eveCodes) {
  validateSourceFile(bytes,filename);
  let tables,sheetNames,date1904=false;
  if (/\.csv$/i.test(filename)) {
    const table=csvRows(new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/^\uFEFF/,''));
    checkDimensions(table.length,table.reduce((max,row)=>Math.max(max,row.length),0));
    tables=[table];
  } else {
    const book=XLSX.read(new Uint8Array(bytes),{type:'array',nodim:true});
    sheetNames=book.SheetNames;
    date1904=!!book.Workbook?.WBProps?.date1904;
    tables=book.SheetNames.map(name=>{
      const sheet=book.Sheets[name];
      let height=0,width=0;
      for (const cell of Object.keys(sheet)) {
        if (cell.startsWith('!')) continue;
        const {r,c}=XLSX.utils.decode_cell(cell);
        height=Math.max(height,r+1);
        width=Math.max(width,c+1);
      }
      checkDimensions(height,width);
      const range=XLSX.utils.encode_range({s:{r:0,c:0},e:{r:Math.max(0,height-1),c:Math.max(0,width-1)}});
      return XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',range});
    });
  }
  if(sheetNames){
    const eve=parseEve(tables.map((rows,i)=>({name:sheetNames[i],rows})),findItem,eveCodes);
    if(eve) return eve;
  }
  const channelAliases=new Map(sourceChannels.map(({alias,channel})=>[alias.toLowerCase(),channel]));
  const parsed=((aliases.length||channelAliases.size)?parseAliased(tables,date1904,aliases,channelAliases):null)
    ??parseFile(new Uint8Array(bytes),filename);
  const headers=salesHeaders;
  const rowIndex=parsed.headerRow-1;
  parsed.skippedRows=[];
  for (const table of tables) {
    const header=table[rowIndex]?.map(text);
    if (!headers[parsed.source].every(name=>header?.includes(name))) continue;
    const id=header.indexOf(headers[parsed.source][0]), date=header.indexOf(headers[parsed.source][1]);
    const kind=header.indexOf('ประเภท');
    for (const [i,row] of table.slice(rowIndex+1).filter(line=>line.some(value=>text(value))).entries()) {
      const footer=parsed.source==='zort'&&!text(row[date])&&/^(Exported by|Date Time)$/.test(text(row[kind]));
      if (footer||(!text(row[id])&&!text(row[date]))) parsed.skippedRows.push({row:i+1,message:footer?'ข้ามข้อมูลท้ายไฟล์':'ไม่มีเลขออเดอร์และวันที่'});
      if (parsed.skippedRows.length===100) break;
    }
    break;
  }
  if (parsed.source!=='zort'||parsed.errorCount) return parsed;
  const rows=rowIndex;
  const normalized=new Map(parsed.orders.map(order=>[order.key,order]));
  const fees=new Map();
  for (const table of tables) {
    const header=table[rows]?.map(text);
    if (!headers.zort.every(name=>header?.includes(name))) continue;
    const ship=header.indexOf(shippingColumn), id=header.indexOf('รายการ'), channel=header.indexOf('ช่องทางการขาย');
    if (ship<0) continue;
    for (const row of table.slice(rows+1)) {
      const key='zort|'+channelFor(channelAliases.get(text(row[channel]).toLowerCase())??row[channel])+'|'+text(row[id]);
      if (!normalized.has(key)) continue;
      if (!fees.has(key)) fees.set(key,new Set());
      const raw=text(row[ship]);
      if (!raw||raw==='-') continue;
      let value;
      try { value=cents(raw); } catch { value=null; }
      fees.get(key).add(value);
    }
  }
  for (const [key,values] of fees) {
    const [amount=0]=values;
    normalized.get(key).customerShippingCents=values.size<=1&&amount!==null&&amount>=0?amount:null;
  }
  return parsed;
}

export function applyShippingBasis(orders,rules) {
  if ((rules.zortSalesBasis??'legacy-document')==='legacy-document') return orders;
  return orders.map(order=>{
    if (order.source!=='zort'||!ZORT_CHANNELS.includes(order.channel)||isCreditNote(order)||
        !order.lines.some(line=>line.kind==='ขายออก'&&line.qty>0&&line.valueCents>0)) return order;
    const charge=order.customerShippingCents;
    if (!Number.isSafeInteger(charge)||charge<0||order.lines.some(line=>line.orderValueCents<charge)) {
      throw new Error('ตรวจค่าส่งในไฟล์ ZORT ไม่ได้ กรุณานำเข้าต้นฉบับที่มีคอลัมน์ค่าส่งของลูกค้าและตรวจยอดเอกสาร');
    }
    return {...order,lines:order.lines.map(line=>({...line,orderValueCents:line.orderValueCents-charge}))};
  });
}

export class ReversalUploadError extends Error {}
export function explainReversalError(orders,rules,error) {
  const linked=rules.salesReversals??[];
  for (const r of linked) {
    const find=id=>orders.find(o=>o.source===r.source&&o.channel===r.channel&&o.orderId===id);
    const sale=find(r.orderId), note=find(r.creditNoteId);
    const missing=[];
    if (!sale||sale.date!==r.orderDate) missing.push(`เอกสารขาย ${r.orderId} วันที่ ${r.orderDate}`);
    if (!note||note.date!==r.creditNoteDate) missing.push(`ใบลดหนี้ ${r.creditNoteId} วันที่ ${r.creditNoteDate}`);
    if (missing.length) return new ReversalUploadError(
      `รายการปรับยอดสินค้าสูญหาย ${r.channel} ${r.orderId} / ${r.creditNoteId} ขาด ${missing.join(' และ ')} กรุณาตรวจวันที่ใน ZORT และอัปโหลดไฟล์ที่มีเอกสารคู่ครบ ยอดขายเดิมยังแสดงอยู่`,{cause:error});
  }
  return error;
}
