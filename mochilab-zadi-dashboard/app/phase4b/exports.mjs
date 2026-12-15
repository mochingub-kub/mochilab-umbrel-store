import * as XLSX from 'xlsx';
import {insightsWorkbook} from '../review-20261112/test-source/lib/insights-export.mjs';
import {aggregate,CHANNELS} from '../review-20261112/test-source/lib/engine.mjs';
import {channelBreakdown} from '../review-20261112/test-source/lib/export-channels.mjs';
import {MINI_REPORT_HEADERS} from '../review-20261112/test-source/lib/export-workbook.mjs';
import {PLATFORM_STOCK_DETAIL_HEADERS,PLATFORM_STOCK_MONTHLY_HEADERS,PLATFORM_STOCK_EXCEPTION_HEADERS,SALES_OUT_GAP_CODE,platformStockExport} from '../review-20261112/test-source/lib/zort-quantities.mjs';
import {lengthOf,rangeSummary} from '../phase1/report.mjs';
import {includesChannel} from '../phase1/channel-scope.mjs';
import {channelsReport,salesPeriod} from '../phase4/sales.mjs';
import {bad,orders} from './orders.mjs';

const baht=c=>c/100;
export const thaiDate=date=>{
  const [year,month,day]=date.split('-');
  return day+'/'+month+'/'+(Number(year)+543);
};
const orderHeaders=['เลขออเดอร์','วันที่','ช่องทาง','สถานะต้นทาง','สถานะคำนวณ','ประเภทเอกสาร','นับยอดขาย','ยอดขาย','หน่วยขาย','SKU'];
const salesHeaders=['ยอดขาย','ออเดอร์','หน่วยขาย'];
const values=({salesCents,orders,units})=>[baht(salesCents),orders,units];
const orderRows=rows=>rows.map(o=>[o.orderId,thaiDate(o.date),o.channel,o.status,o.canonical,
  o.documentType==='credit-note'?'ใบลดหนี้':'ออเดอร์',o.salesEligible?'ใช่':'ไม่',baht(o.salesCents),o.units,o.composition]);
function add(book,name,headers,rows,{mini=false}={}) {
  const sheet=XLSX.utils.aoa_to_sheet([headers,...rows]);
  sheet['!cols']=headers.map(key=>({wch:Math.max(15,Math.min(32,key.length+7))}));
  sheet['!autofilter']={ref:sheet['!ref']};
  for(const [index,header] of headers.entries()){
    const format=header.startsWith('สัดส่วน')?'0%':
      header==='AOU'?'0.00':
      /ยอดขาย|^AOV$|^sales$|^มูลค่า|^เฉลี่ยต่อ|^มัธยฐาน$|^ยอดที่หัก$/.test(header)||
        [...CHANNELS,'EVE AND BOY','Other'].includes(header)?(mini?'#,##0':'#,##0.00'):
      /^(?:จำนวนขาย|หน่วยขาย|units|orders|ออเดอร์|รายการรอตรวจ|sold|gift|adjustment|unclassified|physical|pending|expected|actual|variance|review|rawOrders|matchedOrders|missingOrders|short|excess)$/.test(header)?'#,##0':null;
    if(!format||rows.length===0) continue;
    for(let row=1;row<=rows.length;row++){
      const cell=sheet[XLSX.utils.encode_cell({r:row,c:index})];
      if(cell?.t==='n') cell.z=format;
    }
  }
  XLSX.utils.book_append_sheet(book,sheet,name);
}
export function ordersWorkbook(db,url) {
  const r=orders(db,url,{full:true});
  const book=XLSX.utils.book_new();
  add(book,'ออเดอร์',orderHeaders,orderRows(r.orders));
  add(book,'ยอดรวม',['จาก','ถึง','ช่องทาง','เลขออเดอร์ที่ค้นหา','SKU ที่ค้นหา','สถานะที่ค้นหา','รายการตรวจสอบ',...salesHeaders],
    [[thaiDate(r.period.from),thaiDate(r.period.to),r.period.channel,r.terms.order,r.terms.sku,r.terms.status,({returns:'คืนสินค้ารอตรวจ',sku:'ไม่พบ SKU',zort:'ไม่พบใน ZORT'})[r.terms.check]??'',baht(r.salesCents),r.total,r.units]]);
  return book;
}
const salesOrderFields=['orderId','date','channel','ประเภทเอกสาร','status','สถานะคืนสินค้า','ยอดคืนที่ต้นทางแจ้ง',
  'สถานะคำนวณ','เหตุผลปรับยอด','ออเดอร์ที่เชื่อม','ยอดขายเดิมที่เชื่อม','CNที่เชื่อม','วันที่ปรับยอด',
  'ยอดขายก่อนปรับ','ยอดที่หัก','สถานะเงินชดเชย','salesEligible','sales','units','composition','source','detailCoverage'];
const salesOrderRecord=o=>({
  orderId:o.orderId,date:o.date,channel:o.channel,ประเภทเอกสาร:o.documentType==='credit-note'?'CN / ปรับสต็อก':'ออเดอร์',
  status:o.status,สถานะคืนสินค้า:o.returnReview?'รอตรวจ · ยังไม่หักยอด':'',ยอดคืนที่ต้นทางแจ้ง:baht(o.returnReview?.refundCents??0),
  สถานะคำนวณ:o.salesReversal?'สินค้าสูญหาย / หักยอดแล้ว':o.documentType==='credit-note'?'CN / ไม่นับยอด':o.canonical,
  เหตุผลปรับยอด:o.salesReversal?'สินค้าสูญหาย':o.linkedOrderId?'CN เชื่อมออเดอร์เดิม':'',
  ออเดอร์ที่เชื่อม:o.linkedOrderId??'',ยอดขายเดิมที่เชื่อม:baht(o.linkedOriginalSalesCents??0),
  CNที่เชื่อม:o.salesReversal?.creditNoteId??'',วันที่ปรับยอด:o.salesReversal?.date??'',
  ยอดขายก่อนปรับ:baht(o.salesReversal?.originalSalesCents??o.salesCents),ยอดที่หัก:baht(o.salesReversal?.originalSalesCents??0),
  สถานะเงินชดเชย:o.salesReversal?'ยังไม่มีข้อมูลยอดจริง':'',salesEligible:o.salesEligible,
  sales:baht(o.salesCents),units:o.units,composition:o.composition,source:o.provenance??'Raw file',detailCoverage:o.detailCoverage
});
export function salesWorkbook(store,url) {
  const {db}=store;
  const mode=url.searchParams.get('version')??'full';
  if(!['full','mini'].includes(mode)) throw bad('เลือกรูปแบบ Excel แบบเต็มหรือแบบย่อ');
  const period=salesPeriod(db,url),{from,to,channel}=period;
  const {summary,qa}=rangeSummary(db,from,to,channel);
  const by=channelsReport(db,period);
  const facts=store.facts(from,to).filter(row=>includesChannel(channel,row.channel));
  const dates=Array.from({length:lengthOf(from,to)},(_,i)=>new Date(Date.parse(from)+i*86400000).toISOString().slice(0,10));
  const breakdown=channelBreakdown(facts,dates,channel,true);
  const book=XLSX.utils.book_new(),mini=mode==='mini';
  const sheet=(name,heads,rows)=>add(book,name,heads,rows,{mini});
  const objectSheet=(name,heads,rows)=>sheet(name,heads,rows.map(row=>heads.map(key=>row[key]??'')));
  const {rules,revision}=store.currentRules();
  if(!mini) sheet('คำอธิบาย',['หัวข้อ','รายละเอียด'],[
    ['นิยามยอดขาย','ราคาที่ลูกค้าจ่ายรวม VAT หลังส่วนลดร้าน รวมส่วนลดที่แพลตฟอร์มชดเชย ไม่หักค่าธรรมเนียม'],
    ['ยอดเอกสาร ZORT','ใช้เกณฑ์ยอดเอกสารเดิม'],
    ['EVE AND BOY','ประมาณการยอดหน้าร้านตามราคาที่ลูกค้าจ่าย'],
    ['ช่วงเดือน','เดือนปฏิทิน ตามวันที่ที่เลือก'],
    ['เลขรุ่นกติกา',revision]
  ]);
  sheet('ยอดรวม',[...MINI_REPORT_HEADERS.ยอดรวม,...(mini?[]:['มัธยฐาน','เฉลี่ยต่อวัน','รายการรอตรวจ'])],[
    [from,to,channel,...values(summary),baht(summary.aovCents),
      ...(mini?[]:[baht(summary.medianCents),baht(Math.round(summary.salesCents/dates.length)),summary.issues])]]);
  sheet('ช่องทาง',MINI_REPORT_HEADERS.ช่องทาง,by.channels.filter(row=>row.salesCents||row.orders||row.units).map(row=>
    [row.channel,row.orders,row.units,baht(row.salesCents),row.aovCents===null?'':baht(row.aovCents),row.unitsPerOrder??'',row.contribution]));
  const monthlyChannels=channel.includes(',')?by.channels.map(row=>row.channel):[...CHANNELS,...by.channels.filter(row=>!CHANNELS.includes(row.channel)&&(row.salesCents||row.units||row.orders)).map(row=>row.channel)];
  sheet('รายเดือน',['เดือน',...salesHeaders,...monthlyChannels],
    by.monthly.map(row=>[row.date,...values(row),...monthlyChannels.map(channel=>baht(row.channels[channel]??0))]));
  sheet('รายวัน',MINI_REPORT_HEADERS.รายวัน,breakdown.dailyByChannel.map(row=>[row.date,row.channel,...values(row)]));
  sheet('ตะกร้าซื้อ',MINI_REPORT_HEADERS.ตะกร้าซื้อ,by.baskets.map(row=>[row.label,row.orders,baht(row.salesCents),row.orderShare,row.salesShare]));
  if(!mini) objectSheet('ตรวจยอด',Object.keys(qa),[qa]);
  const productValues=row=>[row.sku,row.channel,row.product,row.orders,row.units,baht(row.salesCents)];
  const monthlyProducts=()=>sheet('สินค้า(รายเดือน)',MINI_REPORT_HEADERS['สินค้า(รายเดือน)'],
    breakdown.productsByMonth.map(row=>[row.month,...productValues(row)]));
  sheet('สินค้า',MINI_REPORT_HEADERS.สินค้า,breakdown.productsByChannel.map(productValues));
  if(mini) monthlyProducts();
  const orderFacts=facts.filter(row=>row.kind==='order').map(row=>salesOrderRecord(row.payload))
    .sort((a,b)=>b.date.localeCompare(a.date)||a.channel.localeCompare(b.channel)||a.orderId.localeCompare(b.orderId));
  objectSheet('ออเดอร์',mini?MINI_REPORT_HEADERS.ออเดอร์:salesOrderFields,orderFacts);
  const zort=platformStockExport(facts,{pendingAfter:store.cutoff()??''});
  objectSheet('สรุปสินค้าขายออกรายเดือน',PLATFORM_STOCK_MONTHLY_HEADERS,zort.platformStockMonthly);
  if(!mini){
    objectSheet('รายละเอียดสินค้าขายออก',PLATFORM_STOCK_DETAIL_HEADERS,zort.platformStockOrders);
    objectSheet('ZORTนอกยอดแพลตฟอร์ม',PLATFORM_STOCK_EXCEPTION_HEADERS,zort.platformStockExceptions);
    const {stock,issues,manual,pairs}=aggregate(facts);
    objectSheet('สต็อก',['sku','product','sold','gift','adjustment','unclassified','physical','pending',
      'expected','actual','variance','review','rawOrders','matchedOrders','missingOrders','short','excess','status'],stock);
    // Reconcile pieces with sales: every counted order must appear in the sales-out sheets.
    const gapMessages={'no-lines':'ออเดอร์นับยอดขายแต่ไม่มีรายการสินค้าให้นับชิ้น','zort-unmatched':'ออเดอร์นับยอดขาย แต่เอกสาร ZORT ยังจับคู่ไม่ได้ · นับชิ้นจากออเดอร์ขายชั่วคราว'};
    const gaps=zort.platformStockGaps.map(g=>({code:SALES_OUT_GAP_CODE,message:gapMessages[g.reason],key:g.channel+'|'+g.orderId,date:g.date,channel:g.channel}));
    objectSheet('รายการตรวจสอบ',['code','message','key','date','channel'],[...issues,...gaps]);
    objectSheet('รายการZORT',['date','channel','orderId','sku','product','units','classification','reference'],manual);
    objectSheet('สินค้าซื้อร่วม',['primary','secondary','orders','units','sales'],pairs.map(row=>({...row,sales:baht(row.salesCents)})));
    objectSheet('Mapping',['channel','parent','component','multiplier','type','active'],rules.mappings);
    objectSheet('สถานะ',['channel','status','group','gross','sales','cancelled','stock'],rules.statuses);
    objectSheet('การปรับยอดขาย',['source','channel','orderId','orderDate','creditNoteId','creditNoteDate','reason'],rules.salesReversals??[]);
    const jobs=db.prepare("SELECT 1 FROM sqlite_master WHERE name='upload_jobs'").get();
    const imports=db.prepare(jobs?`SELECT b.filename AS file_name,b.source,
      json_extract(j.summary,'$.from') AS date_from,json_extract(j.summary,'$.to') AS date_to,j.status,j.created
      FROM import_batches b LEFT JOIN upload_jobs j ON j.batch=b.id ORDER BY b.id DESC`:
      'SELECT filename AS file_name,source FROM import_batches ORDER BY id DESC').all();
    objectSheet('ประวัตินำเข้า',['file_name','source','date_from','date_to','status','created'],imports);
    monthlyProducts();
  }
  return {book,filename:`sales-${mode==='mini'?'mini-':''}${from}-${to}.xlsx`};
}
export const marketingWorkbook=(marketing,url)=>insightsWorkbook(marketing.report(url,{includeSourceReports:true}));
export function sendWorkbook(res,book,filename){
  const bytes=XLSX.write(book,{bookType:'xlsx',type:'buffer',compression:true});
  res.writeHead(200,{
    'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition':`attachment; filename="${filename}"`,'Content-Length':bytes.length,
    'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'
  });
  return res.end(bytes);
}
