import * as XLSX from 'xlsx';
import {validDate,dayCount} from './workspace-presentation.mjs';

export const INSIGHTS_VERSION=3;
export const INSIGHTS_CHANNELS=['live','video','affiliate','card'];
export const INSIGHTS_LABELS={TikTok:{live:'LIVE ของร้าน',video:'วิดีโอของร้าน',affiliate:'Affiliate',card:'การ์ดสินค้าของร้าน'},Shopee:{live:'LIVE ของร้าน',video:'วิดีโอของร้าน',affiliate:'พาร์ทเนอร์',card:'หน้ารายละเอียดสินค้า'}};
const text=v=>String(v??'').normalize('NFKC').trim().replace(/\s+/g,' ');
const same=(a,b)=>text(a).toLowerCase()===text(b).toLowerCase();
const aliases={all:['ทั้งหมด','All'],live:['LIVE ของผู้ขาย','Seller LIVE'],video:['วิดีโอของผู้ขาย','Seller video'],affiliate:['แอฟฟิลิเอต','Affiliate'],card:['การ์ดสินค้าของผู้ขาย','Seller Product card']};
function number(v,field,{money=false,integer=false,required=false}={}){
 if(v===null||v===undefined||text(v)===''||text(v)==='-'){if(required)throw new Error('ไม่พบค่า '+field+' กรุณาตรวจไฟล์ต้นทาง');return null;}
 const raw=typeof v==='number'?String(v):text(v).replace(/^(?:฿|THB)\s*/i,'').replace(/,/g,'');
 if(!/^\d+(?:\.\d+)?$/.test(raw))throw new Error('ตัวเลขไม่ถูกต้อง: '+field);
 const n=Number(raw),value=money?Math.round(n*100):n;
 if(!Number.isFinite(n)||value>1e12||(integer&&!Number.isSafeInteger(value)))throw new Error('ตัวเลขเกินขอบเขตหรือจำนวนไม่เป็นจำนวนเต็ม: '+field);
 return value;
}
function rate(v){if(v===null||v===undefined||text(v)===''||text(v)==='-')return null;if(typeof v==='number'){if(v<0||!Number.isFinite(v))throw new Error('เปอร์เซ็นต์ไม่ถูกต้อง');return v;}return number(text(v).replace(/%$/,''),'เปอร์เซ็นต์')/100;}
function period(value){
 const m=text(value).match(/(\d{2})[/-](\d{2})[/-](\d{4}).*?(\d{2})[/-](\d{2})[/-](\d{4})/);
 if(!m)throw new Error('ไม่พบช่วงวันที่รายงานในเนื้อไฟล์');
 const from=`${m[3]}-${m[2]}-${m[1]}`,to=`${m[6]}-${m[5]}-${m[4]}`;
 if(!validDate(from)||!validDate(to)||from>to||dayCount(from,to)>366)throw new Error('ช่วงวันที่รายงานไม่ถูกต้องหรือเกิน 366 วัน');return {from,to};
}
const find=(headers,names)=>{const hits=headers.flatMap((v,i)=>names.some(n=>same(v,n))?[i]:[]);if(hits.length>1)throw new Error('หัวตารางซ้ำและกำกวม: '+names[0]);return hits[0]??-1;};
const sum=(rows,key)=>{if(!rows.length)return 0;if(rows.some(r=>r[key]===null||r[key]===undefined))return null;const n=rows.reduce((a,r)=>a+r[key],0);if(!Number.isFinite(n)||n>1e12)throw new Error('ผลรวมเกินขอบเขต');return n;};
const ratio=(a,b)=>a===null||b===null||b===0?null:a/b;
function cells(book){
 let total=0;
 return book.SheetNames.map(name=>{
  const sheet=book.Sheets[name];let r=0,c=0;
  for(const key of Object.keys(sheet)){if(key.startsWith('!'))continue;const cell=XLSX.utils.decode_cell(key);r=Math.max(r,cell.r);c=Math.max(c,cell.c);}
  if(r>10000||c>250)throw new Error('ตารางเกิน 10,000 แถวหรือ 251 คอลัมน์');
  total+=(r+1)*(c+1);if(total>500000)throw new Error('ไฟล์มีเซลล์เกินขอบเขตที่รองรับ');
  sheet['!ref']=XLSX.utils.encode_range({s:{r:0,c:0},e:{r,c}});
  return {name,rows:XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:null})};
 });
}
const channelRow=(platform,id,values)=>({id,label:INSIGHTS_LABELS[platform][id],...values});
function tiktok(table){
 const {rows,name}=table,h=rows.findIndex(r=>find(r,['รหัสสินค้า','Product ID'])>=0&&find(r,['ชื่อ','Product Name'])>=0);
 if(h<1)throw new Error('หัวตาราง TikTok ต้องมีชื่อกลุ่มและชื่อ metric สองแถว');
 const header=rows[h],groups=rows[h-1],idCol=find(header,['รหัสสินค้า','Product ID']),nameCol=find(header,['ชื่อ','Product Name']);
 const index=(group,names,required=true)=>{
  const hits=header.flatMap((v,i)=>aliases[group].some(g=>same(groups[i],g))&&names.some(n=>same(v,n))?[i]:[]);
  if(hits.length!==1){if(!hits.length&&!required)return -1;throw new Error('หัวตารางขาดหรือซ้ำ: '+group+' / '+names[0]);}return hits[0];
 };
 const field={gmvCents:['GMV'],orders:['คำสั่งซื้อ','Orders'],units:['สินค้าที่ขายได้','Items sold'],buyers:['ลูกค้าโดยประมาณ','Est. customers'],impressions:['ยอดการแสดงผลสินค้า','Product impressions'],clicks:['ยอดคลิกสินค้า','Product clicks']};
 const overall=Object.fromEntries(Object.entries(field).map(([k,a])=>[k,index('all',a)]));
 const channelCols=Object.fromEntries(INSIGHTS_CHANNELS.map(id=>[id,{gmvCents:index(id,['GMV ที่ได้','Attributed GMV']),orders:index(id,['คำสั่งซื้อที่ระบุแหล่งที่มา','Attributed orders']),buyers:index(id,['ลูกค้าโดยประมาณ','Est. customers'],false),impressions:index(id,['ยอดการแสดงผลสินค้า','Product impressions']),clicks:index(id,['ยอดคลิกสินค้า','Product clicks'])}]));
 const products=[],seen=new Set();
 for(let r=h+1;r<rows.length;r++){
  const row=rows[r];if(!text(row[idCol])&&!text(row[nameCol]))continue;
  if(typeof row[idCol]==='number'&&!Number.isSafeInteger(row[idCol]))throw new Error('Product ID สูญเสียความแม่นยำ ต้องส่งออกเป็นข้อความ');
  const productId=text(row[idCol]),product=text(row[nameCol]);if(!productId||!product)throw new Error('ชื่อหรือ Product ID หายที่แถว '+(r+1));if(seen.has(productId))throw new Error('Product ID ซ้ำ: '+productId);seen.add(productId);
  const get=(key,col)=>col<0?null:number(row[col],key,{money:key==='gmvCents',integer:key!=='gmvCents',required:col>=0});
  products.push({productId,product,sourceSheet:name,sourceRow:r+1,...Object.fromEntries(Object.entries(overall).map(([k,c])=>[k,get(k,c)])),channels:INSIGHTS_CHANNELS.map(id=>channelRow('TikTok',id,Object.fromEntries(Object.entries(channelCols[id]).map(([k,c])=>[k,get(k,c)]))))});
 }
 if(!products.length||products.length>2000)throw new Error('ไฟล์ต้องมีสินค้า 1–2,000 รายการ');
 return normalizeInsightsReport({version:INSIGHTS_VERSION,platform:'TikTok',...period(rows.slice(0,h).flat().filter(v=>text(v).match(/\d{2}[/-]\d{2}[/-]\d{4}/)).join(' ')),basis:'Product Analytics',products,trafficSources:[]});
}
const SHP_GROUPS={card:['หน้ารายละเอียดสินค้า'],live:['Live ของร้านค้า','LIVE ของร้านค้า'],video:['วิดีโอของร้านค้า'],affiliate:['พาร์ทเนอร์']};
function shopee(tables){
 const candidates=tables.filter(t=>find(t.rows[0]??[],['ยอดขายทั้งหมด (THB)'])>=0&&find(t.rows[0]??[],['# ของผู้ซื้อ'])>=0);
 const main=candidates.find(t=>same(t.name,'ชำระเงินแล้ว'))??candidates.find(t=>same(t.name,'ทั้งหมด'));
 if(!main)throw new Error('ไม่พบสรุปร้าน Shopee ชำระเงินแล้วหรือทั้งหมด');
 const basis=same(main.name,'ชำระเงินแล้ว')?'ชำระเงินแล้ว':'ทั้งหมด',h=main.rows[0],r=main.rows[1]??[];
 const get=(names,money=false)=>{const c=find(h,names);if(c<0)throw new Error('หัวตาราง Shopee ขาด: '+names[0]);return number(r[c],names[0],{money,required:true});};
 const scope=period(r[find(h,['วันที่'])]);
 const match=t=>same(t.rows[1]?.[find(t.rows[0]??[],['ประเภทคำสั่งซื้อ'])],basis);
 const traffic=tables.filter(t=>match(t)&&t.rows.slice(0,8).some(row=>same(row[0],'ที่มาของการเข้าชม')));
 if(traffic.length!==1)throw new Error('ไม่พบหรือมีหลายตารางแหล่งที่มา Shopee สำหรับ '+basis);
 const source=traffic[0],channels=[],trafficSources=[];
 function metrics(header,row,sourceRow){
  const value=(names,money=false,required=true)=>{const c=find(header,names);return c<0?(required?(()=>{throw new Error('หัวตารางแหล่งที่มาขาด: '+names[0]);})():null):number(row[c],names[0],{money,required});};
  const views=header.findIndex(v=>/^(ยอดการมองเห็นสินค้า|การเข้าชม Live|การเข้าชมวิดีโอ|การเข้าชมเนื้อหา)$/i.test(text(v)));
  if(views<0)throw new Error('ไม่พบคอลัมน์การเห็น/การชม');
  const conversion=find(header,['อัตราการซื้อสินค้า']),ctr=find(header,['อัตราการคลิก']);
  return {gmvCents:value(['ยอดขาย (THB)'],true),orders:value(['คำสั่งซื้อทั้งหมด','Orders']),buyers:value(['จำนวนผู้ซื้อ'],false,false),impressions:number(row[views],'การเห็น/การชม',{required:true}),clicks:value(['จำนวนคลิก']),ctr:ctr<0?null:rate(row[ctr]),conversion:conversion<0?null:rate(row[conversion]),ctrBasis:'อัตราการคลิกตามต้นทาง',conversionBasis:'อัตราการซื้อสินค้าตามต้นทาง',gmvBasis:'ยอดขาย (THB) / '+basis,reachBasis:text(header[views]),ordersBasis:'ออเดอร์ที่ให้เครดิตตามรายงาน',buyersBasis:'ผู้ซื้อที่รายงานในช่องทาง อาจซ้ำข้ามช่องทาง',sourceSheet:source.name,sourceRow};
 }
 for(let i=0;i<source.rows.length;i++){
  const header=source.rows[i];if(!same(header[0],'ที่มาของการเข้าชม'))continue;
  const parent=source.rows[i+1]??[],id=INSIGHTS_CHANNELS.find(k=>SHP_GROUPS[k].some(n=>same(parent[0],n)));
  if(!id)continue;if(channels.some(c=>c.id===id))throw new Error('ช่องทาง Shopee ซ้ำ');
  channels.push(channelRow('Shopee',id,metrics(header,parent,i+2)));
  for(let j=i+2;j<source.rows.length&&text(source.rows[j][0]);j++){
   const row=source.rows[j];if(same(row[0],'ที่มาของการเข้าชม')||find(row,['ยอดขาย (THB)'])>=0)break;
   trafficSources.push({id:id+'|'+text(row[0]),channel:id,source:text(row[0]),...metrics(header,row,j+1)});
  }
 }
 if(channels.length!==4)throw new Error('ช่องทาง Shopee ต้องครบหน้าสินค้า LIVE วิดีโอ และพาร์ทเนอร์');
 const products=[],seen=new Set();
 for(const table of tables.filter(t=>match(t)&&t.rows.slice(0,8).some(row=>same(row[0],'รหัสสินค้า')))){
  let group=null;
  for(let i=0;i<table.rows.length;i++){
   const row=table.rows[i];const id=INSIGHTS_CHANNELS.find(k=>SHP_GROUPS[k].some(n=>same(row[0],n)));if(id){group=id;continue;}
   if(!same(row[0],'รหัสสินค้า')||!group)continue;const header=row;
   const idc=find(header,['รหัสสินค้า']),pc=find(header,['ผลิตภัณฑ์']);if(pc<0)throw new Error('ไม่พบชื่อสินค้า Shopee');
   for(let j=i+1;j<table.rows.length&&text(table.rows[j][idc]);j++){
    const v=table.rows[j];if(SHP_GROUPS[group].some(n=>same(v[idc],n))||INSIGHTS_CHANNELS.some(k=>SHP_GROUPS[k].some(n=>same(v[idc],n))))break;
    if(typeof v[idc]==='number'&&!Number.isSafeInteger(v[idc]))throw new Error('Product ID สูญเสียความแม่นยำ');
    const productId=text(v[idc]),product=text(v[pc]),key=group+'|'+productId;if(seen.has(key))throw new Error('แถวสินค้า Shopee ซ้ำ');seen.add(key);
    const val=(names,money=false)=>{const c=find(header,names);if(c<0)throw new Error('หัวตารางสินค้าขาด: '+names[0]);return number(v[c],names[0],{money,required:true});};
    const gmvCents=val(['ยอดขาย (THB)'],true),metric={gmvCents,orders:val(['คำสั่งซื้อทั้งหมด']),buyers:val(['จำนวนผู้ซื้อ']),impressions:val(['ยอดการมองเห็นสินค้า','การเข้าชม Live','การเข้าชมวิดีโอ','การเข้าชมเนื้อหา']),clicks:val(['จำนวนคลิก']),reachBasis:text(header[find(header,['ยอดการมองเห็นสินค้า','การเข้าชม Live','การเข้าชมวิดีโอ','การเข้าชมเนื้อหา'])]),ordersBasis:'คำสั่งซื้อทั้งหมด / รายสินค้าและช่องทาง',buyersBasis:'จำนวนผู้ซื้อ / รายสินค้าและช่องทาง'};
    products.push({productId,product,...metric,units:val(['จำนวนสินค้าทั้งหมด']),sourceSheet:table.name,sourceRow:j+1,channels:[channelRow('Shopee',group,metric)]});
   }
  }
 }
 const warnings=['ยอดตามรายงานแพลตฟอร์ม แยกจากรายงานยอดขายเดิม ไม่ใช่ยอดเงินรับหรือกำไร','ออเดอร์รายช่องทางเป็นค่าการให้เครดิต อาจเป็นทศนิยม ผู้ซื้ออาจซ้ำข้ามช่องทาง','การเห็น/การชมเป็นฐานตามแต่ละช่องทาง ไม่ใช่จำนวนคนไม่ซ้ำและไม่ควรบวกเป็นผู้ชมร้าน','Shopee แสดง traffic จากแถวสรุปต้นทาง ซึ่งยังแยกของแถมออกจากตัวนับรวมไม่ได้'];
 if(basis==='ทั้งหมด')warnings.push('ไฟล์นี้ไม่มีชุดชำระเงินแล้ว จึงใช้ชุดทั้งหมดตามต้นทาง');
 const summary={gmvCents:get(['ยอดขายทั้งหมด (THB)'],true),orders:get(['คำสั่งซื้อทั้งหมด']),buyers:get(['# ของผู้ซื้อ']),visitors:get(['จำนวนผู้เยี่ยมชม']),clicks:get(['จำนวนคลิก']),impressions:null,cancelledOrders:get(['คำสั่งซื้อที่ยกเลิก']),cancelledCents:get(['ยอดขายที่ยกเลิก'],true)};
 if(sum(channels,'gmvCents')!==summary.gmvCents)warnings.push('ยอดรวมช่องทางไม่ตรงกับ GMV จึงไม่แสดงสัดส่วน contribution');
 if(sum(products,'gmvCents')!==summary.gmvCents)warnings.push('ตารางสินค้า Shopee ในไฟล์มีสินค้าเพียงบางส่วน ยอดรายสินค้ารวมไม่ครบยอดร้าน ห้ามใช้ตารางนี้แทนยอดรวมร้าน');
 return normalizeInsightsReport({version:INSIGHTS_VERSION,platform:'Shopee',...scope,basis,summary,ordersBasis:'ออเดอร์ร้านตามรายงาน '+basis,buyersBasis:'ผู้ซื้อร้านตามรายงาน ต่อช่วงไฟล์',channels,products,trafficSources,warnings});
}
// Recalculate retained raw product metrics on read; legacy summaries excluded name-labelled products.
export function normalizeInsightsReport(report){
 const products=report.products.map(({gift,...p})=>p),r={...report,version:INSIGHTS_VERSION,products};
 if(r.platform==='Shopee')return {...r,summary:{...r.summary,reportedBuyers:r.summary.buyers,paidOrders:null,zeroGmvOrders:null},reportedBuyersBasis:'จำนวนผู้ซื้อร้านตามไฟล์ ต่อช่วงรายงาน',channels:r.channels.map(c=>({...c,reportedBuyers:c.buyers,reportedBuyersBasis:c.buyersBasis,paidOrders:null,zeroGmvOrders:null})),warnings:[...new Set([...r.warnings,'ไฟล์สรุป Shopee ไม่มีจำนวนออเดอร์แยกมี GMV / GMV = 0 ระดับร้าน จึงไม่ประมาณจากรายการสินค้าที่แสดงเพียงบางส่วน'])]};
 const split=rows=>({orders:sum(rows,'orders'),paidOrders:sum(rows.filter(p=>p.gmvCents>0),'orders'),zeroGmvOrders:sum(rows.filter(p=>p.gmvCents===0),'orders')});
 const ordersBasis='ผลรวมออเดอร์รายสินค้า รวม GMV = 0 (อาจซ้ำ)',buyersBasis='ผู้ซื้อโดยประมาณในสินค้ามี GMV (อาจซ้ำ)';
 const summary={gmvCents:sum(products,'gmvCents'),...split(products),reportedBuyers:sum(products,'buyers'),buyers:sum(products.filter(p=>p.gmvCents>0),'buyers'),impressions:sum(products,'impressions'),clicks:sum(products,'clicks'),visitors:null};
 const channels=INSIGHTS_CHANNELS.map(id=>{const rows=products.map(p=>p.channels.find(c=>c.id===id));return channelRow('TikTok',id,{gmvCents:sum(rows,'gmvCents'),...split(rows),reportedBuyers:sum(rows,'buyers'),reportedBuyersBasis:'ผลรวมลูกค้าโดยประมาณรายสินค้าตามไฟล์',buyers:sum(rows.filter(c=>c.gmvCents>0),'buyers'),impressions:sum(rows,'impressions'),clicks:sum(rows,'clicks'),reachBasis:'ยอดการแสดงผลสินค้า',gmvBasis:'GMV ที่ได้ / กลุ่มตามต้นทาง',ordersBasis:'ผลรวมคำสั่งซื้อที่ระบุแหล่งที่มา รายสินค้า (อาจซ้ำ)',buyersBasis});});
 const warnings=['ออเดอร์ทั้งหมดเป็นผลรวมรายสินค้า ไม่ใช่จำนวนเลขออเดอร์ร้านที่ตัดซ้ำแล้ว','มี GMV / GMV = 0 แบ่งตามยอดรวมของสินค้าในช่วงไฟล์ (รายช่องทางใช้ยอดสินค้าของช่องทางนั้น) ไม่ใช่การตรวจยอดเงินทีละเลขออเดอร์','GMV = 0 ไม่ยืนยันว่าเป็นของแถม และชื่อสินค้าไม่มีผลต่อการนับ','การเห็น/คลิกรวมทุกรายการ รวม GMV = 0 ไม่มีการตัดจากชื่อสินค้า','ผู้ซื้อเป็นค่าประมาณในสินค้ามี GMV อาจซ้ำข้ามสินค้า','ไฟล์นี้ไม่มีผู้เข้าชมร้านไม่ซ้ำ ยอดการเห็นสินค้าเป็นจำนวนครั้ง'];
 if(sum(channels,'gmvCents')!==summary.gmvCents)warnings.push('ยอดรวมช่องทางไม่ตรงกับ GMV จึงไม่แสดงสัดส่วน contribution');
 return {...r,summary,channels,ordersBasis,buyersBasis,reportedBuyersBasis:'ผลรวมลูกค้าโดยประมาณรายสินค้าตามไฟล์ (อาจซ้ำ)',warnings:[...warnings,'4 กลุ่มใช้ตามหัวไฟล์: Affiliate รวมหลายรูปแบบเนื้อหา ส่วนอีก 3 กลุ่มเป็นรูปแบบเนื้อหาของผู้ขาย จึงไม่ใช่การแบ่งตามรูปแบบเนื้อหาอย่างเดียว','CTOR ต้นทางอ้างอิงคำสั่งซื้อ SKU ไม่ใช้คำสั่งซื้อที่ระบุแหล่งที่มา / คลิก แทน CTOR']};
}
export function validateInsightsFile(bytes,fileName){
 if(!/\.xlsx$/i.test(fileName))throw new Error('รองรับไฟล์ Analytics .xlsx ของ TikTok และ Shopee');
 if(!bytes.byteLength||bytes.byteLength>8*1024*1024)throw new Error('ไฟล์ต้องไม่เกิน 8 MB');
}
export function parseInsights(bytes,fileName,{allowUnrecognized=false}={}){
 validateInsightsFile(bytes,fileName);
 const book=XLSX.read(bytes,{type:'array',nodim:true,cellDates:false});
 if(allowUnrecognized){
  const recognized=book.SheetNames.some(name=>{
   const rows=XLSX.utils.sheet_to_json(book.Sheets[name],{header:1,range:{s:{r:0,c:0},e:{r:9,c:250}}});
   const has=(row,...names)=>row?.some(value=>names.some(name=>same(value,name)));
   const shop=has(rows[0],'ยอดขายทั้งหมด (THB)')&&has(rows[0],'# ของผู้ซื้อ');
   return shop||rows.some(row=>has(row,'Product ID','รหัสสินค้า')&&has(row,'Product Name','ชื่อ')&&has(row,'GMV'));
  });
  if(!recognized)return null;
 }
 const tables=cells(book);
 const tt=tables.filter(t=>t.rows.slice(0,10).some(r=>find(r,['Product ID','รหัสสินค้า'])>=0&&find(r,['Product Name','ชื่อ'])>=0));
 const sh=tables.some(t=>find(t.rows[0]??[],['ยอดขายทั้งหมด (THB)'])>=0&&find(t.rows[0]??[],['# ของผู้ซื้อ'])>=0);
 if(tt.length&&sh)throw new Error('ไฟล์มีสองแพลตฟอร์ม กรุณาแยกไฟล์ต้นทาง');
 if(tt.length>1)throw new Error('มีหลายตาราง TikTok กรุณาใช้ไฟล์ Product Analytics ต้นฉบับ');
 if(tt.length)return tiktok(tt[0]);if(sh)return shopee(tables);throw new Error('ไม่ใช่ไฟล์วิเคราะห์การตลาดที่รองรับ กรุณาใช้ Product Analytics TikTok หรือ Shop Stats Shopee');
}
// The store summary and the repeated daily table share the same columns.
const SHOPEE_DAILY_HEADERS={orders:'คำสั่งซื้อทั้งหมด',visitors:'จำนวนผู้เยี่ยมชม',clicks:'จำนวนคลิก'};
export function parseShopeeDaily(bytes,{basis,from,to}){
 if(!['ชำระเงินแล้ว','ทั้งหมด'].includes(basis)) return [];
 validateInsightsFile(bytes,'shopee.xlsx');
 const book=XLSX.read(bytes,{type:'array',sheets:[basis],sheetRows:384,nodim:true,cellDates:true});
 const sheet=book.Sheets[basis];
 if(!sheet) return [];
 const rows=XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:null});
 const daily=new Map();
 let columns;
 for(const row of rows){
  const dayCol=row.findIndex(value=>same(value,'วันที่'));
  if(dayCol>=0){
   const metrics=Object.entries(SHOPEE_DAILY_HEADERS).map(([key,header])=>[key,find(row,[header])]);
   columns=metrics.every(([,col])=>col>=0)?{dayCol,metrics}:null;
   continue;
  }
  if(!columns) continue;
  const cell=row[columns.dayCol];
  const dateParts=text(cell).match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  const date=cell instanceof Date?cell.toISOString().slice(0,10):dateParts?
   `${dateParts[3]}-${dateParts[2]}-${dateParts[1]}`:text(cell);
  if(!validDate(date)||date<from||date>to) continue;
  if(daily.has(date)) throw new Error('วันที่ซ้ำในข้อมูลรายวัน Shopee');
  daily.set(date,{date,...Object.fromEntries(columns.metrics.map(([key,col])=>[
   key,number(row[col],SHOPEE_DAILY_HEADERS[key],{integer:true})
  ]))});
 }
 return [...daily.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
export function insightsPeriod(url,latest){
 const platform=url.searchParams.get('platform')??'TikTok';if(!['TikTok','Shopee'].includes(platform))throw new Error('แพลตฟอร์มไม่ถูกต้อง');
 const from=url.searchParams.get('from')??latest?.fromDate??new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok'}).format(new Date()),to=url.searchParams.get('to')??latest?.toDate??from;
 if(!validDate(from)||!validDate(to)||from>to||dayCount(from,to)>366)throw new Error('เลือกช่วงวันที่ไม่เกิน 366 วัน');return {platform,from,to};
}
export function aggregateInsights(reports,p){
 reports=reports.map(normalizeInsightsReport);
 const summary={};for(const key of ['gmvCents','orders','paidOrders','zeroGmvOrders','buyers','reportedBuyers','visitors','impressions','clicks','cancelledOrders','cancelledCents'])summary[key]=reports.length?sum(reports.map(r=>r.summary),key):null;
 const channels=reports.length?INSIGHTS_CHANNELS.map(id=>{
  const rows=reports.map(r=>r.channels.find(c=>c.id===id)),c=rows[0];const vals={};for(const key of ['gmvCents','orders','paidOrders','zeroGmvOrders','buyers','reportedBuyers','impressions','clicks'])vals[key]=sum(rows,key);
  const native=reports.length===1&&p.platform==='Shopee',sameReach=rows.every(r=>same(r.reachBasis,c.reachBasis));if(!sameReach)vals.impressions=null;
  return {...c,...vals,reachBasis:sameReach?c.reachBasis:'ฐานต่างกันระหว่างไฟล์ จึงไม่รวมจำนวน',share:ratio(vals.gmvCents,summary.gmvCents),ctr:native?c.ctr:ratio(vals.clicks,vals.impressions),ctrBasis:native?'อัตราการคลิกตามต้นทาง':'คำนวณจากคลิกรวม / '+c.reachBasis+' รวม',conversion:native?c.conversion:null,conversionBasis:native?'อัตราการซื้อสินค้าตามต้นทาง':'ไม่มีอัตรารวมตามต้นทาง ไม่คำนวณแทนด้วยออเดอร์ / คลิก'};
 }):[];
 if(reports.some(r=>sum(r.channels,'gmvCents')!==r.summary.gmvCents))for(const c of channels)c.share=null;
 const products=new Map();
 for(const report of reports)for(const r of report.products){
  const channel=r.channels.length===1?r.channels[0].id:'all',key=JSON.stringify([r.productId,channel]);let acc=products.get(key);
  if(!acc){acc={key,productId:r.productId,product:r.product,channel,rows:[],channelRows:[]};products.set(key,acc);}acc.rows.push(r);acc.channelRows.push(...r.channels);
 }
 const details=[...products.values()].map(a=>({key:a.key,productId:a.productId,product:a.product,channel:a.channel,...Object.fromEntries(['gmvCents','units','impressions','clicks'].map(k=>[k,sum(a.rows,k)])),orders:sum(a.rows,'orders'),paidOrders:sum(a.rows.filter(r=>r.gmvCents>0),'orders'),zeroGmvOrders:sum(a.rows.filter(r=>r.gmvCents===0),'orders'),buyers:sum(a.rows,'buyers'),reportedBuyers:sum(a.rows,'buyers'),channels:INSIGHTS_CHANNELS.filter(id=>a.channelRows.some(r=>r.id===id)).map(id=>{const all=a.channelRows.filter(r=>r.id===id),paid=all.filter(c=>c.gmvCents>0),zero=all.filter(c=>c.gmvCents===0);return channelRow(p.platform,id,{reachBasis:all[0].reachBasis??(p.platform==='TikTok'?'ยอดการแสดงผลสินค้า':'ยอดการมองเห็นสินค้า'),ordersBasis:all[0].ordersBasis??'คำสั่งซื้อที่ระบุแหล่งที่มา / รายสินค้า',buyersBasis:all[0].buyersBasis??'ลูกค้าโดยประมาณ / รายสินค้า',reportedBuyersBasis:all[0].buyersBasis??'ลูกค้าโดยประมาณ / รายสินค้า',gmvBasis:p.platform==='TikTok'?'GMV ที่ได้ / รายสินค้าและกลุ่ม':'ยอดขาย (THB) / รายสินค้าและช่องทาง',gmvCents:sum(all,'gmvCents'),orders:sum(all,'orders'),paidOrders:sum(paid,'orders'),zeroGmvOrders:sum(zero,'orders'),buyers:sum(all,'buyers'),reportedBuyers:sum(all,'buyers'),impressions:sum(all,'impressions'),clicks:sum(all,'clicks')});})})).sort((a,b)=>b.gmvCents-a.gmvCents);
 const coveredDays=reports.reduce((n,r)=>n+dayCount(r.from,r.to),0),requestedDays=dayCount(p.from,p.to);
 const listedCents=reports.length?sum(details,'gmvCents'):null,productCoverage={listedCents,totalCents:summary.gmvCents,complete:listedCents===summary.gmvCents&&reports.length>0};
 const warnings=reports.flatMap(r=>r.warnings);
 if(channels.some(c=>c.reachBasis==='ฐานต่างกันระหว่างไฟล์ จึงไม่รวมจำนวน'))warnings.push('บางช่องทางใช้ฐานการเห็น/การชมต่างกันระหว่างไฟล์ จึงไม่บวกจำนวนหรือคำนวณ CTR ข้ามฐาน');
 if(p.platform==='Shopee'&&reports.length&&!productCoverage.complete)warnings.push('ตารางสินค้า Shopee ในไฟล์มีสินค้าเพียงบางส่วน ยอดรายสินค้ารวมไม่ครบยอดร้าน ห้ามใช้ตารางนี้แทนยอดรวมร้าน');
 if(p.platform==='Shopee'&&reports.length>1)warnings.push('หลายช่วงไฟล์: CTR คำนวณจากคลิกรวม / ฐานการเข้าชมรวม ส่วนอัตราซื้อรวมไม่ปรากฏในต้นทาง จึงไม่เฉลี่ยหรือใช้สูตรออเดอร์ / คลิกแทน');
 if(reports.some(r=>r.from!==r.to))warnings.push('ไฟล์นี้เป็นยอดรวมช่วงวันที่ ไม่ได้แบ่งยอดช่องทางและสินค้าเป็นรายวัน ต้องเลือกให้ครอบคลุมทั้งช่วงไฟล์');
 return {period:p,summary,channels,products:details,productCoverage,trafficSources:reports.flatMap(r=>r.trafficSources.map(s=>({...s,from:r.from,to:r.to}))),coverage:{coveredDays,requestedDays,missingDays:requestedDays-coveredDays,periods:reports.map(r=>({from:r.from,to:r.to,basis:r.basis}))},ordersBasis:reports[0]?.ordersBasis??'ยังไม่มีข้อมูล',reportedBuyersBasis:reports.length>1?(p.platform==='TikTok'?'ผลรวมลูกค้าโดยประมาณรายสินค้าและช่วงไฟล์ (อาจซ้ำ)':'ผลรวมผู้ซื้อแต่ละช่วงไฟล์ (อาจซ้ำ)'):reports[0]?.reportedBuyersBasis??'ยังไม่มีข้อมูล',buyersBasis:reports.length>1?(p.platform==='TikTok'?'ผู้ซื้อโดยประมาณในสินค้ามี GMV รวมตามช่วงไฟล์ (อาจซ้ำ)':'ผู้ซื้อรวมตามช่วงไฟล์ อาจซ้ำ'):reports[0]?.buyersBasis??'ยังไม่มีข้อมูล',warnings:[...new Set(warnings)]};
}
