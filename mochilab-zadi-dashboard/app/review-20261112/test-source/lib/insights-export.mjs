import * as XLSX from 'xlsx';
import {INSIGHTS_LABELS,aggregateInsights} from './insights-engine.mjs';

export function insightsWorkbook(r){
 const tiktok=r.period.platform==='TikTok',value=n=>n===null||n===undefined?'':n,money=n=>n===null||n===undefined?'':n/100;
 const buyerLabel=tiktok?'ลูกค้าโดยประมาณตามไฟล์':'ผู้ซื้อตามไฟล์',channelGmv=tiktok?'GMV ที่ได้ตามไฟล์':'ยอดช่องทางตามไฟล์',channelOrders=tiktok?'ออเดอร์ที่ระบุแหล่งที่มา':'ออเดอร์ที่ให้เครดิต';
 const metrics=(x,channel=false)=>({[channel?channelGmv:'ยอดตามแพลตฟอร์ม']:money(x.gmvCents),[channel?channelOrders:'ออเดอร์ทั้งหมด']:value(x.orders),'ออเดอร์ในสินค้ามี GMV':value(x.paidOrders),'ออเดอร์ในสินค้า GMV = 0':value(x.zeroGmvOrders),[buyerLabel]:value(x.reportedBuyers===undefined?x.buyers:x.reportedBuyers),'การเห็น/การชม':value(x.impressions),คลิก:value(x.clicks)});
 const bases=x=>({'ฐานการเห็น/การชม':x.reachBasis,'ฐานออเดอร์':x.ordersBasis,'ฐานยอดช่องทาง':x.gmvBasis,'ฐานผู้ซื้อ/ลูกค้า':x.reportedBuyersBasis??x.buyersBasis});
 const rates=x=>({CTR:value(x.ctr),'ฐาน CTR':x.ctrBasis,'อัตราซื้อจากต้นทาง':value(x.conversion),'ฐานอัตราซื้อ':x.conversionBasis});
 const label=id=>id==='all'?'ทุกช่องทาง':INSIGHTS_LABELS[r.period.platform][id];
 const groups=new Map();
 for(const source of r.sourceReports??[]){
  const key=source.from.slice(0,7)===source.to.slice(0,7)?source.from.slice(0,7):source.from+'/'+source.to;
  if(!groups.has(key))groups.set(key,[]);groups.get(key).push(source);
 }
 const monthly=[...groups.values()].map(reports=>aggregateInsights(reports,{platform:r.period.platform,from:reports.map(s=>s.from).sort()[0],to:reports.map(s=>s.to).sort().at(-1)}));
 const monthFields=p=>({เดือน:p.period.from.slice(0,7)===p.period.to.slice(0,7)?p.period.from.slice(0,7):'รวมหลายเดือน (ไม่แจกยอด)',จาก:p.period.from,ถึง:p.period.to});
 const tabs={
  คำอธิบาย:[
   {หัวข้อ:'ขอบเขต',รายละเอียด:r.period.from+' ถึง '+r.period.to+' / '+r.period.platform},
   {หัวข้อ:'ยอดตามแพลตฟอร์ม',รายละเอียด:'GMV ตามรายงานแพลตฟอร์ม ไม่เปลี่ยนยอดขายเดิม ไม่ใช่ยอดรับเงินหรือกำไร'},
   {หัวข้อ:'ความครบของตารางสินค้า',รายละเอียด:r.productCoverage.complete?'ยอดสินค้าที่แสดงรวมตรงกับยอดร้าน (ออเดอร์/ผู้ซื้อยังอาจซ้ำ)':'ตารางสินค้าเป็นบางส่วนของยอดร้าน: '+(r.productCoverage.listedCents===null?'ยังไม่มีข้อมูล':r.productCoverage.listedCents/100+' จาก '+r.productCoverage.totalCents/100+' บาท')},
   {หัวข้อ:'ออเดอร์',รายละเอียด:r.ordersBasis},
   {หัวข้อ:'การแยกออเดอร์',รายละเอียด:tiktok?'ผลรวมรายสินค้า: มี GMV + GMV = 0 = ออเดอร์ทั้งหมด อาจซ้ำข้ามสินค้า และ GMV = 0 ไม่ยืนยันว่าเป็นของแถม':'ยอดร้าน/ช่องทางตามต้นทาง ยังไม่มีข้อมูลแยกออเดอร์มี GMV / GMV = 0; รายสินค้าเป็นเฉพาะแถวที่ต้นทางแสดง'},
   {หัวข้อ:buyerLabel,รายละเอียด:r.reportedBuyersBasis},
   ...(tiktok?[{หัวข้อ:'ลูกค้าในสินค้ามี GMV (กลุ่มย่อย)',รายละเอียด:r.buyersBasis+' เป็นกลุ่มย่อยของลูกค้าตามไฟล์ ห้ามบวกเข้ายอดลูกค้าทั้งหมด'}]:[]),
   {หัวข้อ:'การให้เครดิตช่องทาง',รายละเอียด:tiktok?'GMV ที่ได้ + คำสั่งซื้อที่ระบุแหล่งที่มา ตามกลุ่มหัวไฟล์ Affiliate รวมหลายรูปแบบเนื้อหา ไม่ใช่แถว GMV ตรงหรือจำนวนสินค้าที่ขายได้':'ยอดขาย (THB) + คำสั่งซื้อทั้งหมด ตามชุดสถานะต้นทาง เก็บทศนิยมการให้เครดิต และไม่บวกแหล่งย่อยหรือ Ads ซ้ำ'},
   {หัวข้อ:'ฐานการเห็น',รายละเอียด:tiktok?'ทุกกลุ่มใช้ยอดการแสดงผลสินค้า ไม่ใช่ยอดชมวิดีโอ/LIVE':'หน้าสินค้าใช้ยอดการมองเห็นสินค้า LIVE/วิดีโอ/พาร์ทเนอร์ใช้การเข้าชมตามเนื้อหา จึงไม่จัดอันดับข้ามฐานนี้'},
   {หัวข้อ:'อัตราการซื้อ',รายละเอียด:'TikTok CTOR ต้นทางใช้คำสั่งซื้อ SKU ไม่คำนวณจากออเดอร์ที่ระบุแหล่งที่มา / คลิก; Shopee เก็บอัตราซื้อจากไฟล์เมื่อเลือกช่วงเดียว รวมหลายช่วงไม่เฉลี่ยเปอร์เซ็นต์หรือสร้างอัตรารวมแทน'},
   {หัวข้อ:'สินค้า / สินค้ารายช่องทาง',รายละเอียด:'สินค้าเป็นตารางเดียวกับหน้าเว็บ สินค้ารายช่องทางเป็นรายละเอียดเมื่อกดสินค้า ห้ามบวกยอดสองชีตซ้ำ ออเดอร์/ผู้ซื้ออาจซ้ำข้ามสินค้าและช่องทาง'},
   {หัวข้อ:'Product ID / หน่วย',รายละเอียด:'Product ID เป็นรหัสรายการบนแพลตฟอร์ม ไม่ใช่ SKU สต็อก หน่วยตามแพลตฟอร์มไม่ใช่จำนวนตัดจริง ZORT และต้นทางไม่มีหน่วยแยกช่องทาง TikTok'},
   {หัวข้อ:'แหล่งเข้าชม',รายละเอียด:'รายละเอียดภายในช่องทาง ห้ามบวกเข้ากับยอดช่องทางอีกครั้ง ฐานการเห็น/การชมและอัตราใช้ตามแถวต้นทาง'},
   {หัวข้อ:'รายเดือน',รายละเอียด:'ภาพรวมรายเดือน ช่องทางรายเดือน และสินค้ารายเดือน รวมเฉพาะไฟล์ที่อยู่ในเดือนเดียวกัน คงวันที่จริงและตัวเลขต้นทาง ไม่มีการเฉลี่ยยอดไฟล์รวมข้ามเดือน ผู้ซื้ออาจซ้ำข้ามช่วงไฟล์; ชีตยอดรวมกับรายเดือนเป็นข้อมูลเดียวกัน ห้ามบวกซ้ำ'},
   ...(tiktok?[{หัวข้อ:'แหล่งเข้าชม TikTok',รายละเอียด:'Product Analytics ไม่มีแหล่งย่อยแบบค้นหา/แนะนำ จึงเว้นชีตแหล่งเข้าชมไว้ ใช้ช่องทางรายเดือนเพื่อเทียบ LIVE วิดีโอ Affiliate และการ์ดสินค้าแต่ละเดือน'}]:[]),
   {หัวข้อ:'ค่าว่าง / ศูนย์',รายละเอียด:'ค่าว่างคือไม่มีข้อมูลหรือใช้ไม่ได้ ศูนย์คือต้นทางรายงานศูนย์ ไม่ตีความ GMV = 0 ว่าเป็นของแถม'},
   {หัวข้อ:'ครอบคลุม',รายละเอียด:r.coverage.coveredDays+' / '+r.coverage.requestedDays+' วัน ขาด '+r.coverage.missingDays+' วัน; ยอดช่วงไฟล์ไม่ใช่ยอดรายวัน'},
   ...r.warnings.map(รายละเอียด=>({หัวข้อ:'หมายเหตุ',รายละเอียด}))
  ],
  ภาพรวม:[{จาก:r.period.from,ถึง:r.period.to,แพลตฟอร์ม:r.period.platform,...metrics(r.summary),'ผู้เยี่ยมชมร้าน':value(r.summary.visitors),...(tiktok?{'ลูกค้าในสินค้ามี GMV (กลุ่มย่อย)':value(r.summary.buyers)}:{'ออเดอร์ยกเลิกตามไฟล์':value(r.summary.cancelledOrders),'ยอดยกเลิกตามไฟล์':money(r.summary.cancelledCents)}),'วันที่มีข้อมูล':r.coverage.coveredDays,'วันที่เลือก':r.coverage.requestedDays,'วันที่ไม่มีข้อมูล':r.coverage.missingDays,'GMV สินค้าที่แสดง':money(r.productCoverage.listedCents),'GMV รวมร้าน':money(r.productCoverage.totalCents),'ความครบของสินค้า':!r.coverage.coveredDays?'ยังไม่มีข้อมูล':r.productCoverage.complete?'ยอดสินค้าที่แสดงตรงยอดร้าน':'สินค้าเพียงบางส่วน','ฐานออเดอร์':r.ordersBasis,'ฐานผู้ซื้อ/ลูกค้า':r.reportedBuyersBasis,'ชุดรายงาน':[...new Set(r.coverage.periods.map(p=>p.basis))].join(', ')}],
  ภาพรวมรายเดือน:monthly.map(p=>({...monthFields(p),แพลตฟอร์ม:r.period.platform,...metrics(p.summary),'ผู้เยี่ยมชมร้าน':value(p.summary.visitors),...(tiktok?{'ลูกค้าในสินค้ามี GMV (กลุ่มย่อย)':value(p.summary.buyers)}:{'ออเดอร์ยกเลิกตามไฟล์':value(p.summary.cancelledOrders),'ยอดยกเลิกตามไฟล์':money(p.summary.cancelledCents)}),'วันที่มีข้อมูล':p.coverage.coveredDays,'วันที่ช่วงรายงาน':p.coverage.requestedDays,'จำนวนไฟล์':p.coverage.periods.length,'GMV สินค้าที่แสดง':money(p.productCoverage.listedCents),'GMV รวมร้าน':money(p.productCoverage.totalCents),'ความครบของสินค้า':p.productCoverage.complete?'ยอดสินค้าที่แสดงตรงยอดร้าน':'สินค้าเพียงบางส่วน','ฐานออเดอร์':p.ordersBasis,'ฐานผู้ซื้อ/ลูกค้า':p.reportedBuyersBasis})),
  ช่องทาง:r.channels.map(x=>({ช่องทาง:x.label,...metrics(x,true),สัดส่วนยอดขาย:value(x.share),...rates(x),...bases(x)})),
  ช่องทางรายเดือน:monthly.flatMap(p=>p.channels.map(x=>({...monthFields(p),ช่องทาง:x.label,...metrics(x,true),สัดส่วนยอดขาย:value(x.share),...rates(x),...bases(x)}))),
  สินค้า:r.products.map(x=>({ProductID:x.productId,สินค้า:x.product,'กลุ่ม GMV':x.gmvCents>0?'มี GMV':'GMV = 0 (ไม่ยืนยันประเภทสินค้า)',ช่องทาง:label(x.channel),...metrics(x),'หน่วยตามแพลตฟอร์ม':value(x.units)})),
  สินค้ารายเดือน:monthly.flatMap(p=>p.products.map(x=>({...monthFields(p),ProductID:x.productId,สินค้า:x.product,ช่องทาง:label(x.channel),...metrics(x),'หน่วยตามแพลตฟอร์ม':value(x.units)}))),
  สินค้ารายช่องทาง:r.products.flatMap(p=>p.channels.map(x=>({ProductID:p.productId,สินค้า:p.product,ช่องทาง:label(x.id),...metrics(x,true),...bases(x)}))),
  แหล่งเข้าชม:r.trafficSources.map(x=>({จาก:x.from,ถึง:x.to,ช่องทาง:label(x.channel),แหล่งที่มา:x.source,...metrics(x,true),ชีตต้นทาง:x.sourceSheet,แถวต้นทาง:x.sourceRow,...bases(x),...rates(x)})),
  ไฟล์ต้นทาง:r.sources.map(x=>({ไฟล์:x.fileName,จาก:x.from,ถึง:x.to,ชุดรายงาน:x.basis,บันทึกเมื่อ:x.created}))
 };
 const headers={ช่องทาง:['ช่องทาง',...Object.keys(metrics({},true)),'สัดส่วนยอดขาย',...Object.keys(rates({})),...Object.keys(bases({}))],สินค้า:['ProductID','สินค้า','กลุ่ม GMV','ช่องทาง',...Object.keys(metrics({})),'หน่วยตามแพลตฟอร์ม'],สินค้ารายช่องทาง:['ProductID','สินค้า','ช่องทาง',...Object.keys(metrics({},true)),...Object.keys(bases({}))],แหล่งเข้าชม:['จาก','ถึง','ช่องทาง','แหล่งที่มา',...Object.keys(metrics({},true)),'ชีตต้นทาง','แถวต้นทาง',...Object.keys(bases({})),...Object.keys(rates({}))],ไฟล์ต้นทาง:['ไฟล์','จาก','ถึง','ชุดรายงาน','บันทึกเมื่อ']};
 headers.ภาพรวมรายเดือน=['เดือน','จาก','ถึง','แพลตฟอร์ม',...Object.keys(metrics({})),'ผู้เยี่ยมชมร้าน',...(tiktok?['ลูกค้าในสินค้ามี GMV (กลุ่มย่อย)']:['ออเดอร์ยกเลิกตามไฟล์','ยอดยกเลิกตามไฟล์']),'วันที่มีข้อมูล','วันที่ช่วงรายงาน','จำนวนไฟล์','GMV สินค้าที่แสดง','GMV รวมร้าน','ความครบของสินค้า','ฐานออเดอร์','ฐานผู้ซื้อ/ลูกค้า'];
 headers.ช่องทางรายเดือน=['เดือน','จาก','ถึง',...headers.ช่องทาง];
 headers.สินค้ารายเดือน=['เดือน','จาก','ถึง',...headers.สินค้า.filter(h=>h!=='กลุ่ม GMV')];
 const book=XLSX.utils.book_new();
 for(const [name,rows]of Object.entries(tabs)){
  const header=headers[name]??Object.keys(rows[0]??{}),s=XLSX.utils.json_to_sheet(rows,{header});
  s['!autofilter']={ref:s['!ref']};s['!cols']=header.map(h=>({wch:['สินค้า','รายละเอียด'].includes(h)?60:['ProductID','ไฟล์'].includes(h)?28:Math.max(18,Math.min(36,h.length+2))}));
  XLSX.utils.book_append_sheet(book,s,name);
 }
 const moneyFields=['ยอดตามแพลตฟอร์ม',channelGmv,'ยอดยกเลิกตามไฟล์','GMV สินค้าที่แสดง','GMV รวมร้าน'];
 for(const name of book.SheetNames){
  const s=book.Sheets[name],range=XLSX.utils.decode_range(s['!ref']);
  for(let c=0;c<=range.e.c;c++){
   const field=s[XLSX.utils.encode_cell({r:0,c})]?.v;
   for(let row=1;row<=range.e.r;row++){
    const cell=s[XLSX.utils.encode_cell({r:row,c})];
    if(cell?.t==='n')cell.z=['สัดส่วนยอดขาย','CTR','อัตราซื้อจากต้นทาง'].includes(field)?'0.00%':moneyFields.includes(field)?'#,##0.00':Number.isInteger(cell.v)?'#,##0':'#,##0.00';
   }
  }
 }
 return book;
}
