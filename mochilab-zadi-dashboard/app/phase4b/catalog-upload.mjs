import {isDeepStrictEqual} from 'node:util';
import {readZortCatalog,sortZortFiles} from '../phase1/catalog.mjs';
import {applyCategories} from '../phase1/catalog-view.mjs';
import {settings} from './settings.mjs';
import {bad} from './orders.mjs';

const maximum=2*1024*1024;
export const catalogBodyLimit=6*1024*1024;

// SKUs in live orders that the catalog does not have. The report rebuild writes one issue for each order and SKU.
export function missingSkus(db) {
  const found=new Map();
  for(const {day,key} of db.prepare(`SELECT day,json_extract(payload,'$.key') AS key FROM report_facts
      WHERE origin='live' AND kind='issue' AND json_extract(payload,'$.code')='SKU_MASTER_MISSING' ORDER BY day`).all()){
    const sku=key.slice(key.indexOf('|')+1);
    const row=found.get(sku)??{sku,product:'',orders:0,first:day,last:day};
    row.orders++;
    row.last=day;
    found.set(sku,row);
  }
  if(found.size) for(const {sku,product} of db.prepare(`SELECT json_extract(payload,'$.sku') AS sku,MAX(json_extract(payload,'$.product')) AS product
      FROM source_lines WHERE json_extract(payload,'$.sku') IN (SELECT value FROM json_each(?)) GROUP BY 1`).all(JSON.stringify([...found.keys()]))) {
    found.get(sku).product=product??'';
  }
  return [...found.values()].sort((a,b)=>b.orders-a.orders||a.sku.localeCompare(b.sku));
}

const parts=item=>[...item.components].map(({sku,quantity})=>({sku,quantity})).sort((a,b)=>a.sku.localeCompare(b.sku));
const compared={name:item=>item.name,type:item=>item.type,price:item=>item.referencePriceCents,
  cost:item=>item.purchasePriceCents??null,category:item=>item.category??null,components:parts};

function compare(store,singles,bundles) {
  const rows=readZortCatalog(singles,bundles,store.catalogLookup());
  const entries=[...rows.singles,...rows.bundles],skus=new Set(entries.map(row=>row.sku));
  const overrides=store.currentRules().rules.skuCategories??{};
  const prior=new Map(store.db.prepare('SELECT sku,payload FROM sku_catalog').all().map(row=>[row.sku,JSON.parse(row.payload)]));
  const view=rows=>applyCategories(new Map(rows.map(item=>[item.sku,structuredClone(item)])),overrides);
  const before=view([...prior.values()]),after=view([...prior.values(),...entries]);
  const added=[],changed=[],uncategorized=[];
  for(const item of entries){
    const old=before.get(item.sku),next=after.get(item.sku),category=next.category??null;
    // A bundle gets its category when its parts have one, so ask only for the parts.
    if(!category&&!item.components.some(part=>!after.get(part.sku)?.category)) uncategorized.push(item.sku);
    if(!old){added.push({sku:item.sku,name:item.name,bundle:item.type==='Bundle',category,components:parts(item)});continue;}
    const fields=Object.keys(compared).filter(field=>!isDeepStrictEqual(compared[field](old),compared[field](next)));
    if(fields.length) changed.push({sku:item.sku,name:item.name,fields});
  }
  const missing=missingSkus(store.db);
  return {added,changed,uncategorized,unchanged:entries.length-added.length-changed.length,
    kept:[...prior.keys()].filter(sku=>!skus.has(sku)),
    resolved:missing.filter(row=>skus.has(row.sku)),stillMissing:missing.filter(row=>!skus.has(row.sku))};
}

export function uploadCatalog(store,payload) {
  if(!payload||typeof payload!=='object'||!Number.isSafeInteger(payload.revision)) throw bad('ไม่พบรุ่นการตั้งค่าที่แก้ไข');
  if(!Array.isArray(payload.files)||payload.files.some(file=>typeof file!=='string')||!payload.files.length||payload.files.length>2) {
    throw bad('เลือกไฟล์สินค้าและไฟล์สินค้าเป็นชุดจาก ZORT รวม 2 ไฟล์');
  }
  const files=payload.files.map(file=>Buffer.from(file,'base64'));
  if(files.some(file=>file.byteLength>maximum)) throw bad('ไฟล์สินค้าใหญ่เกิน 2 MB',413);
  const {singles,bundles}=sortZortFiles(files);
  if(payload.revision!==store.currentRules().revision) throw bad('มีการเปลี่ยนการตั้งค่า กรุณาโหลดข้อมูลล่าสุดแล้วลองอีกครั้ง',409);
  const preview=compare(store,singles,bundles);
  if(payload.apply!==true) return {preview};
  const {duplicate}=store.importSkuCatalog(singles,bundles,{expectedRevision:payload.revision});
  return {preview,applied:!duplicate,settings:settings(store)};
}
