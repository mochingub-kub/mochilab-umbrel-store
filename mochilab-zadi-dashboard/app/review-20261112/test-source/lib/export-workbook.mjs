import * as XLSX from 'xlsx';
import {CHANNELS} from './channels.mjs';
import {DAILY_EXPORT_HEADERS,PRODUCT_EXPORT_HEADERS,PRODUCT_MONTHLY_TAB,PRODUCT_MONTHLY_EXPORT_HEADERS} from './export-channels.mjs';
import {PLATFORM_STOCK_DETAIL_HEADERS,PLATFORM_STOCK_MONTHLY_HEADERS,PLATFORM_STOCK_EXCEPTION_HEADERS,SALES_QUANTITY_FIELD,SALES_OUT_CATEGORY_FIELDS} from './zort-quantities.mjs';

export const SALES_OUT_MONTHLY_TAB='สรุปสินค้าขายออกรายเดือน';
export const SALES_OUT_DETAIL_TAB='รายละเอียดสินค้าขายออก';

// The owner's executive template: exact sheet order and column selection.
export const MINI_REPORT_HEADERS = {
 ยอดรวม:['จาก','ถึง','ช่องทาง','ยอดขาย','ออเดอร์','จำนวนขาย','เฉลี่ยต่อออเดอร์'],
 ช่องทาง:['ช่องทาง','ออเดอร์','หน่วยขาย','ยอดขาย','AOV','AOU','สัดส่วนยอดขาย'],
 รายเดือน:['เดือน','ยอดขาย','ออเดอร์','หน่วยขาย',...CHANNELS],
 รายวัน:DAILY_EXPORT_HEADERS,
 ตะกร้าซื้อ:['ช่วงมูลค่า','ออเดอร์','ยอดขาย','สัดส่วนออเดอร์','สัดส่วนยอดขาย'],
 สินค้า:PRODUCT_EXPORT_HEADERS,
 [PRODUCT_MONTHLY_TAB]:PRODUCT_MONTHLY_EXPORT_HEADERS,
 ออเดอร์:['orderId','date','channel','ประเภทเอกสาร','status','เหตุผลปรับยอด','ออเดอร์ที่เชื่อม','ยอดขายเดิมที่เชื่อม','CNที่เชื่อม','วันที่ปรับยอด','ยอดขายก่อนปรับ','ยอดที่หัก','สถานะเงินชดเชย','sales','units','composition'],
 [SALES_OUT_MONTHLY_TAB]:PLATFORM_STOCK_MONTHLY_HEADERS,
};
const fullHeaders={รายวัน:DAILY_EXPORT_HEADERS,สินค้า:PRODUCT_EXPORT_HEADERS,[SALES_OUT_MONTHLY_TAB]:PLATFORM_STOCK_MONTHLY_HEADERS,[SALES_OUT_DETAIL_TAB]:PLATFORM_STOCK_DETAIL_HEADERS,ZORTนอกยอดแพลตฟอร์ม:PLATFORM_STOCK_EXCEPTION_HEADERS};
const percentages=new Set(['สัดส่วนยอดขาย','สัดส่วนออเดอร์']);
const money=new Set(['ยอดขาย','AOV','เฉลี่ยต่อออเดอร์','มัธยฐาน','เฉลี่ยต่อวัน','sales','ยอดขายเดิมที่เชื่อม','ยอดขายก่อนปรับ','ยอดที่หัก',...CHANNELS]);
const counts=new Set(['ออเดอร์','หน่วยขาย','จำนวนขาย','orders','units','รายการรอตรวจ','หน่วยขายทั้งออเดอร์','ออเดอร์ขายที่พบ SKU นี้',SALES_QUANTITY_FIELD,...SALES_OUT_CATEGORY_FIELDS,'จำนวนตามเอกสาร ZORT (ชิ้น)']);

export function exportWorkbook(tabs,{mini=false}={}){
 const book=XLSX.utils.book_new();
 const entries=mini?Object.entries(MINI_REPORT_HEADERS).map(([name,header])=>[name,(tabs[name]??[]).map(r=>Object.fromEntries(header.map(h=>[h,r[h]??''])))]):Object.entries(tabs);
 for(const [name,rows]of entries){
  const header=(mini?MINI_REPORT_HEADERS[name]:fullHeaders[name])??Object.keys(rows[0]??{});
  const sheet=XLSX.utils.json_to_sheet(rows,{header});
  if(sheet['!ref']){
   // Keep values numeric, order IDs as text, and all available rows filterable.
   sheet['!autofilter']={ref:sheet['!ref']};
   sheet['!cols']=header.map(h=>({wch:['product','ชื่อสินค้า','composition','SKU ที่ขายทั้งออเดอร์'].includes(h)?55:['status','หมายเหตุ','หลักฐานจับคู่'].includes(h)?40:['orderId','เลขออเดอร์','ออเดอร์ที่เชื่อม','CNที่เชื่อม'].includes(h)?24:Math.max(18,Math.min(h.length+2,32))}));
   const range=XLSX.utils.decode_range(sheet['!ref']);
   for(let c=0;c<header.length;c++)for(let r=1;r<=range.e.r;r++){
    const cell=sheet[XLSX.utils.encode_cell({r,c})],field=header[c];
    if(!cell||cell.t!=='n')continue;
    if(percentages.has(field))cell.z='0%';
    else if(field==='AOU')cell.z='0.00';
    else if(money.has(field))cell.z=mini?'#,##0':'#,##0.00';
    else if(counts.has(field))cell.z='#,##0';
   }
  }
  XLSX.utils.book_append_sheet(book,sheet,name);
 }
 return book;
}
