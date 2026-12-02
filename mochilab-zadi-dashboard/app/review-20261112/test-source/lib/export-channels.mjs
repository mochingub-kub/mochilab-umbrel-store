import {CHANNELS} from './engine.mjs';

// Export facts use the same captured live/archive/frozen rows as the parent report.
// Do not repeat total rows alongside channel rows: Excel sums must remain additive.
export function channelBreakdown(rows,dates,selectedChannel,monthlyProducts=false){
 const selected=selectedChannel.split(',');
 const daily=new Map(),products=new Map(),monthly=new Map(),observed=new Set();
 for(const row of rows){
  if(row.kind!=='channel'&&row.kind!=='product')continue;
  const p=typeof row.payload==='string'?JSON.parse(row.payload):row.payload;
  if(selectedChannel!=='all'&&!selected.includes(p.channel))continue;
  observed.add(p.channel);
  const key=JSON.stringify(row.kind==='channel'?[p.date,p.channel]:[p.sku,p.channel]);
  const collection=row.kind==='channel'?daily:products;
  const value=collection.get(key)??(row.kind==='channel'?{date:p.date,channel:p.channel,salesCents:0,orders:0,units:0}:{sku:p.sku,product:p.product,channel:p.channel,salesCents:0,orders:0,units:0});
  for(const metric of ['salesCents','orders','units'])value[metric]+=p[metric];
  collection.set(key,value);
  if(monthlyProducts&&row.kind==='product'){
   const month=p.date.slice(0,7),monthlyKey=JSON.stringify([month,p.sku,p.channel]);
   const item=monthly.get(monthlyKey)??{month,sku:p.sku,product:p.product,channel:p.channel,salesCents:0,orders:0,units:0};
   for(const metric of ['salesCents','orders','units'])item[metric]+=p[metric];
   monthly.set(monthlyKey,item);
  }
 }
 const channels=selectedChannel==='all'?[...CHANNELS,...[...observed].filter(c=>!CHANNELS.includes(c)).sort()]:selected;
 return {
  dailyByChannel:dates.flatMap(date=>channels.map(channel=>daily.get(JSON.stringify([date,channel]))??{date,channel,salesCents:0,orders:0,units:0})),
  productsByChannel:[...products.values()].sort((a,b)=>b.salesCents-a.salesCents||a.sku.localeCompare(b.sku)||a.channel.localeCompare(b.channel)),
  ...(monthlyProducts?{productsByMonth:[...monthly.values()].sort((a,b)=>a.month.localeCompare(b.month)||b.salesCents-a.salesCents||a.sku.localeCompare(b.sku)||a.channel.localeCompare(b.channel))}:{}),
 };
}

export const DAILY_EXPORT_HEADERS=['วันที่','ช่องทาง','ยอดขาย','ออเดอร์','หน่วยขาย'];
export const PRODUCT_EXPORT_HEADERS=['sku','ช่องทาง','product','orders','units','sales'];
export const PRODUCT_MONTHLY_TAB='สินค้า(รายเดือน)';
export const PRODUCT_MONTHLY_EXPORT_HEADERS=['เดือน',...PRODUCT_EXPORT_HEADERS];
export const dailyExportRows=report=>report.dailyByChannel.map(r=>({วันที่:r.date,ช่องทาง:r.channel,ยอดขาย:r.salesCents/100,ออเดอร์:r.orders,หน่วยขาย:r.units}));
export const productExportRows=report=>report.productsByChannel.map(r=>({sku:r.sku,ช่องทาง:r.channel,product:r.product,orders:r.orders,units:r.units,sales:r.salesCents/100}));
export const monthlyProductExportRows=report=>report.productsByMonth.map(r=>({เดือน:r.month,sku:r.sku,ช่องทาง:r.channel,product:r.product,orders:r.orders,units:r.units,sales:r.salesCents/100}));
