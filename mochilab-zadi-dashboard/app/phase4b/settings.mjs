import {categories,isCategory} from '../polish/categories.mjs';
import {categorizedCatalog} from '../phase1/catalog-view.mjs';
import {salesHeaders,optionalSalesHeaders} from '../phase1/sales-file.mjs';
import {CHANNELS} from '../review-20261112/test-source/lib/engine.mjs';
import {bad} from './orders.mjs';
import {missingSkus} from './catalog-upload.mjs';

export function settings(store) {
  const {rules,revision}=store.currentRules();
  const evidence=new Map(store.db.prepare(`SELECT json_extract(payload,'$.sku') AS sku,
    MIN(json_extract(payload,'$.category')) AS first,MAX(json_extract(payload,'$.category')) AS last
    FROM source_lines WHERE COALESCE(json_extract(payload,'$.category'),'')<>'' GROUP BY sku`)
    .all().map(row=>[row.sku,row.first===row.last?row.first:null]));
  const observed=new Set(store.db.prepare('SELECT DISTINCT sku FROM sales_day_channel_sku').all().map(row=>row.sku));
  const currentCatalog=rules.skuCatalogSource?categorizedCatalog(store.db,rules):null;
  const catalog=store.db.prepare('SELECT sku,payload FROM sku_catalog ORDER BY sku').all().map(row=>{
    const {name,type,...item}=currentCatalog?.get(row.sku)??JSON.parse(row.payload);
    return {sku:row.sku,name,type,observed:observed.has(row.sku),category:currentCatalog?(item.category??null):Object.hasOwn(rules.skuCategories??{},row.sku)?rules.skuCategories[row.sku]:item.category??evidence.get(row.sku)??null,
      ...(currentCatalog?{mixedCategory:!!item.mixedCategory}:{} )};
  });
  const fieldOptions=Object.fromEntries(Object.entries(salesHeaders).map(([source,headers])=>[source,[...headers,...optionalSalesHeaders[source]]]));
  return {revision,catalog,missingSkus:missingSkus(store.db),...(currentCatalog?{categoryOptions:categories}:{}),statuses:rules.statuses,mappings:rules.mappings,fields:rules.fieldAliases??[],channels:rules.sourceChannels??[],fieldOptions};
}
const short=(value,max=150)=>typeof value==='string'&&value.trim()&&value.trim().length<=max;
function fields(entries) {
  if(!Array.isArray(entries)||entries.length>100) throw bad('เพิ่มการจับคู่หัวคอลัมน์ได้ไม่เกิน 100 รายการ');
  const seen=new Set();
  return entries.map(({source,alias,field})=>{
    if(!Object.hasOwn(salesHeaders,source)||!short(alias)||![...salesHeaders[source],...optionalSalesHeaders[source]].includes(field))
      throw bad('เลือกรูปแบบไฟล์และหัวคอลัมน์ปลายทางที่ถูกต้อง');
    const sourceFields=[...salesHeaders[source],...optionalSalesHeaders[source]];
    const trimmed=alias.trim(),key=JSON.stringify([source,trimmed]);
    if(seen.has(key)||sourceFields.includes(trimmed)) throw bad('หัวคอลัมน์ต้นทางซ้ำหรือเป็นชื่อมาตรฐานอยู่แล้ว');
    seen.add(key);
    return {source,alias:trimmed,field};
  });
}
function sourceChannels(entries){
  if(entries.length>100) throw bad('เพิ่มการจับคู่ช่องทางได้ไม่เกิน 100 รายการ');
  const seen=new Set([...CHANNELS,'EVE AND BOY','Other'].map(channel=>channel.toLowerCase()));
  return entries.map(({alias,channel})=>{
    if(!short(alias)||![...CHANNELS,'EVE AND BOY','Other'].includes(channel)) throw bad('กรอกชื่อช่องทางต้นทางและเลือกช่องทางปลายทาง');
    const normalized=alias.trim().toLowerCase();
    if(seen.has(normalized)) throw bad('ชื่อช่องทางซ้ำหรือเป็นชื่อมาตรฐานอยู่แล้ว');
    seen.add(normalized);
    return {alias:alias.trim(),channel};
  });
}
export function saveSettings(store,kind,payload) {
  if(!payload||!Number.isSafeInteger(payload.revision)) throw bad('ไม่พบรุ่นการตั้งค่าที่แก้ไข');
  const {rules,revision}=store.currentRules();
  if(payload.revision!==revision) throw bad('มีการเปลี่ยนการตั้งค่า กรุณาโหลดข้อมูลล่าสุดแล้วลองอีกครั้ง',409);
  if(!Array.isArray(payload.entries)||payload.entries.some(entry=>!entry||typeof entry!=='object'||Array.isArray(entry)))
    throw bad('รายการการตั้งค่าไม่ถูกต้อง');
  const options={expectedRevision:revision};
  let next={...rules};
  if(kind==='sku'){
    const categories=Object.create(null);
    const known=store.db.prepare('SELECT 1 FROM sku_catalog WHERE sku=?');
    if(payload.entries.length>100) throw bad('รายการ SKU มากเกินกำหนด');
    for(const {sku,category} of payload.entries){
      if(!short(sku)||!known.get(sku)||Object.hasOwn(categories,sku)||!(category===null||(rules.skuCatalogSource?isCategory(category):short(category,100)))) throw bad('SKU หรือหมวดหมู่ไม่ถูกต้อง');
      categories[sku]=category?.trim()??null;
    }
    next.skuCategories={...rules.skuCategories,...categories};
  } else if(kind==='fields') next.fieldAliases=fields(payload.entries);
  else if(kind==='channels') next.sourceChannels=sourceChannels(payload.entries);
  else if(kind==='mappings'||kind==='statuses') next[kind]=payload.entries;
  else throw bad('ไม่พบรายการตั้งค่า',404);
  try { store.changeRules(next,options); }
  catch(error) {
    if(error.code?.startsWith('ERR_SQLITE')) throw error;
    throw bad(error.message,error.status??400);
  }
  return settings(store);
}
