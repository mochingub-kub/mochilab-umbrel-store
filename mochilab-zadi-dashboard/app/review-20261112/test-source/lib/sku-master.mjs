import catalog from './sku-master.json' with {type:'json'};
export const SKU_MASTER=catalog;
const index=new Map(catalog.items.map(item=>[item.sku,item]));
export const masterItem=sku=>index.get(String(sku??'').trim())??null;
// Owner/channel overrides remain authoritative; a disabled override must not be re-enabled by fallback.
export function masterComponents(sku,channel,rules,findItem=masterItem){
 const overrides=(rules.mappings??[]).filter(m=>m.channel===channel&&m.parent===sku);
 if(overrides.length)return overrides.filter(m=>m.active);
 const item=findItem(sku);if(!item)return null;
 if(item.components.length)return item.components.map(c=>({component:c.sku,multiplier:c.quantity,type:item.type==='Gift'?'Gift Alias':'Bundle Component'}));
 return [{component:item.sku,multiplier:1,type:item.type==='Gift'?'Gift SKU':'Direct SKU'}];
}
export function skuClassification(sku,findItem=masterItem){const item=findItem(sku);return {skuType:item?.type??'Unverified',skuVerification:item?.verification??'missing'};}
export function catalogAudit(observed=[],rules={mappings:[]}){
 const seen=new Map();for(const row of observed){const sku=String(row.sku??'').trim();if(!sku)continue;let entry=seen.get(sku);if(!entry){entry={sku,name:row.product??'',channels:new Set(),lines:0};seen.set(sku,entry);}if(row.channel)entry.channels.add(row.channel);entry.lines++;}
 const missing=[...seen.values()].filter(r=>!index.has(r.sku)).map(r=>({...r,channels:[...r.channels].sort().join(', '),reason:'ไม่พบรหัสในไฟล์ชุดสินค้า · ต้องใช้ทะเบียนสินค้าปกติหรือหลักฐาน Mapping'})).sort((a,b)=>a.sku.localeCompare(b.sku));
 const groups=new Map();for(const m of rules.mappings??[]){const key=m.channel+'|'+m.parent;let g=groups.get(key);if(!g){g={channel:m.channel,sku:m.parent,rows:[]};groups.set(key,g);}g.rows.push(m);}
 const conflicts=[];for(const group of groups.values()){
  const item=masterItem(group.sku);if(!item?.components.length)continue;
  const signature=values=>JSON.stringify(values.map(x=>[x.sku,x.quantity]).sort(([a],[b])=>a.localeCompare(b)));
  const active=group.rows.filter(m=>m.active),actual=active.map(m=>({sku:m.component,quantity:m.multiplier}));
  if(signature(item.components)!==signature(actual))conflicts.push({channel:group.channel,sku:group.sku,master:item.components.map(c=>c.sku+' × '+c.quantity).join(' + '),override:active.map(m=>m.component+' × '+m.multiplier).join(' + ')||'ปิดใช้งาน',reason:'กติกาเฉพาะช่องทางต่างจากไฟล์ · คงกติกาเดิมไว้จนตรวจยืนยัน'});
 }
 return {items:catalog.items.map(item=>({...item,unitQuantity:item.unitQuantity??(item.components.length?item.components.reduce((n,c)=>n+c.quantity,0):1),composition:item.components.map(c=>c.sku+' × '+c.quantity).join(' + '),channels:seen.has(item.sku)?[...seen.get(item.sku).channels].sort().join(', '):'',observed:seen.has(item.sku)})),missing,conflicts,summary:{bundles:catalog.items.filter(i=>i.type==='Bundle').length,singles:catalog.items.filter(i=>i.type==='Single').length,gifts:catalog.items.filter(i=>i.type==='Gift').length,testers:catalog.items.filter(i=>i.type==='Tester').length,ownerConfirmed:catalog.items.filter(i=>i.verification==='owner-confirmed').length,componentOnly:catalog.items.filter(i=>i.verification==='component-only').length,missing:missing.length,conflicts:conflicts.length,observed:seen.size},source:{file:catalog.sourceFile,hash:catalog.sourceHash,date:catalog.sourceDate,rows:catalog.sourceRows,version:catalog.version,ownerConfirmedDate:catalog.ownerConfirmedDate}};
}
