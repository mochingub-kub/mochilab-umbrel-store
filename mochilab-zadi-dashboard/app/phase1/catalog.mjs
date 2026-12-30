import {bundleClassification} from './catalog-view.mjs';
import * as XLSX from 'xlsx';

const singleFields=['รหัสสินค้า','ชื่อสินค้า','ราคาขาย','ราคาซื้อ'];
const bundleFields=['รหัสสินค้าเป็นชุด','ชื่อสินค้าเป็นชุด','รหัสสินค้าย่อย','จำนวนสินค้าย่อย/ชุด','ราคาขายสินค้าเป็นชุด'];
const clean=value=>String(value??'').trim();
const invalid=message=>Object.assign(new Error(message),{status:400});
const page={'สินค้า':'หน้าสินค้า','สินค้าเป็นชุด':'หน้าสินค้าเป็นชุด'};

function records(bytes,sheetName,fields) {
  const workbook=XLSX.read(new Uint8Array(bytes),{type:'array',nodim:true});
  const sheet=workbook.Sheets[sheetName];
  if(!sheet) throw invalid('ไม่พบแผ่นงาน '+sheetName+' ในไฟล์ ZORT');
  const rows=XLSX.utils.sheet_to_json(sheet,{header:1,defval:''});
  const header=rows.findIndex(row=>fields.every(field=>row.includes(field)));
  if(header<0||header>7) throw invalid('หัวตารางในไฟล์ '+sheetName+' ไม่ตรงกับไฟล์ ZORT ที่รู้จัก');
  const columns=fields.map(field=>rows[header].indexOf(field));
  const lineItems=rows.slice(header+1).filter(row=>{
    if(!row.some(clean)) return false;
    if(/^\d+$/.test(clean(row[0]))) return true;
    if(!clean(row[0])&&['Exported by','Date Time'].includes(clean(row[1]))) return false;
    throw invalid('พบแถวที่อ่านไม่ได้ในไฟล์ '+sheetName);
  });
  if(!lineItems.length) throw invalid('ไฟล์ '+sheetName+' ไม่มีรายการ');
  return lineItems.map(row=>columns.map(index=>row[index]));
}
function price(value) {
  const text=clean(value);
  const number=Number(text.replace(/,/g,''));
  const cents=Math.round(number*100);
  if(!text||!Number.isSafeInteger(cents)||cents<0) throw invalid('ราคาในไฟล์ ZORT ไม่ถูกต้อง: '+(text||'ว่าง'));
  return cents;
}
function category(name,retail,prior) {
  if (prior?.confidence==='sure') return [prior.category,'sure'];
  if(retail===0||/ของ[แเ]ถม|\b(?:gift|tester|sample)\b/i.test(name)) return ['free_gift','sure'];
  if(/น้ำหอม|\b(?:perfume|edp|edt)\b/i.test(name)) return ['perfume','sure'];
  if(/ลิป|คุชชั่น|\b(?:lipstick|lip tint|cushion)\b/i.test(name)) return ['makeup','sure'];
  if(/ไพร์เมอร์|\bprimer\b/i.test(name)) return ['makeup',/spf|brighten/i.test(name)?'guess':'sure'];
  if(/เซรั่ม|ครีม|กันแดด|เคลนซิ่ง|\b(?:serum|cream|sunscreen|cleanser|cleansing)\b/i.test(name)) return ['skincare','sure'];
  // The owner chooses the category in the settings. A guess here would put sales in a wrong group.
  return [prior?.category??null,'guess'];
}
// Tell the two ZORT exports apart by the sheet name. The owner can pick them in either order.
export function sortZortFiles(files) {
  const found={};
  for(const bytes of files){
    let names=[];
    try { if(bytes[0]===0x50&&bytes[1]===0x4b) names=XLSX.read(new Uint8Array(bytes),{type:'array',bookSheets:true}).SheetNames; }
    catch { names=[]; }
    const kind=names.includes('สินค้าเป็นชุด')?'bundles':names.includes('สินค้า')?'singles':null;
    if(!kind) throw invalid('ไฟล์นี้ไม่ใช่ไฟล์สินค้าจาก ZORT กรุณาใช้ภาษาไทยใน ZORT แล้วกด Export to Excel ในหน้าสินค้าและหน้าสินค้าเป็นชุด');
    if(found[kind]) throw invalid('เลือกไฟล์ชนิดเดียวกันซ้ำ ต้องมีไฟล์สินค้า 1 ไฟล์ และไฟล์สินค้าเป็นชุด 1 ไฟล์');
    found[kind]=bytes;
  }
  if(!found.singles||!found.bundles) throw invalid('เลือกให้ครบ 2 ไฟล์ ยังขาดไฟล์จาก'+page[found.singles?'สินค้าเป็นชุด':'สินค้า']+'ของ ZORT');
  return found;
}
export function readZortCatalog(singleFile,bundleFile,lookup){
  const singles=new Map();
  for(const [rawSku,rawName,sell,buy] of records(singleFile,'สินค้า',singleFields)){
    const sku=clean(rawSku),name=clean(rawName);
    if(!sku||!name||singles.has(sku)) throw invalid('รหัสสินค้าว่างหรือซ้ำในไฟล์สินค้า: '+(sku||name));
    const referencePriceCents=price(sell),purchasePriceCents=price(buy);
    const [group,confidence]=category(name,referencePriceCents,lookup?.(sku));
    const type=group==='free_gift'?(/tester|sample/i.test(name)?'Tester':'Gift'):'Single';
    singles.set(sku,{sku,name,type,referencePriceCents,purchasePriceCents,category:group,confidence,
      verification:'verified',evidence:'zort-product-export',components:[]});
  }
  const bundles=new Map();
  for(const [rawSku,rawName,rawPart,rawQuantity,sell] of records(bundleFile,'สินค้าเป็นชุด',bundleFields)){
    const sku=clean(rawSku),name=clean(rawName),part=clean(rawPart),quantity=Number(rawQuantity);
    if(!sku||!name||singles.has(sku)||!singles.has(part)||!Number.isSafeInteger(quantity)||quantity<1) {
      throw invalid('ข้อมูลชุดสินค้าไม่ถูกต้อง หรือไม่พบสินค้าย่อยในไฟล์สินค้า: '+sku+' / '+part);
    }
    const referencePriceCents=price(sell);
    const bundle=bundles.get(sku)??{sku,name,type:'Bundle',verification:'verified',evidence:'zort-bundle-export',
      referencePriceCents,components:[]};
    if(bundle.name!==name||bundle.referencePriceCents!==referencePriceCents||bundle.components.some(row=>row.sku===part)){
      throw invalid('แถวชุดสินค้าซ้ำหรือขัดกัน: '+sku+' / '+part);
    }
    bundle.components.push({sku:part,quantity});
    bundles.set(sku,bundle);
  }
  for(const bundle of bundles.values()) Object.assign(bundle,bundleClassification(bundle,sku=>singles.get(sku)));
  return {singles:[...singles.values()],bundles:[...bundles.values()]};
}
