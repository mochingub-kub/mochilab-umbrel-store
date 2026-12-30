import {allRows,readSync} from './read-query.mjs';

export function bundleClassification(bundle,findItem) {
  const parts=bundle.components.map(row=>({item:findItem(row.sku),quantity:row.quantity}));
  const groups=new Set(parts.map(row=>row.item?.category??null));
  const mixedCategory=groups.size>1;
  const paid=parts.filter(row=>row.item?.category&&row.item.category!=='free_gift'&&row.item.referencePriceCents>0)
    .map(row=>({item:row.item,value:row.item.referencePriceCents*row.quantity}))
    .sort((a,b)=>b.value-a.value);
  const main=paid[0];
  // A part without a category can be the main part, so the bundle has no category until the owner chooses one.
  const category=parts.some(row=>!row.item?.category)?null:mixedCategory?(main?.item.category??null):parts[0]?.item?.category??null;
  const mainComponentSku=mixedCategory?(main?.item.sku??null):null;
  const tied=paid.some(row=>row.value===main?.value&&row.item.category!==main.item.category);
  const confidence=parts.some(row=>row.item?.confidence==='guess'||!row.item?.category)||(mixedCategory&&tied)?'guess':'sure';
  return {category,mixedCategory,mainComponentSku,confidence};
}

export function categorizedCatalog(db,rules) {
  return readSync(db,catalogReads(rules));
}

export function* catalogReads(rules) {
  const overrides=rules.skuCategories??{};
  const catalog=new Map((yield allRows('SELECT sku,payload FROM sku_catalog')).map(row=>{
    const item=JSON.parse(row.payload);
    return [row.sku,item];
  }));
  return applyCategories(catalog,overrides);
}

// The category choices of the owner win. A bundle follows the categories of its parts.
export function applyCategories(catalog,overrides) {
  for(const [sku,item] of catalog) if(item.type!=='Bundle'&&Object.hasOwn(overrides,sku)) item.category=overrides[sku];
  for(const [sku,item] of catalog){
    if(item.type!=='Bundle') continue;
    Object.assign(item,bundleClassification(item,part=>catalog.get(part)));
    if(Object.hasOwn(overrides,sku)) item.category=overrides[sku];
  }
  return catalog;
}
