import {dailySales,moveDay as offset,salesCoverage} from '../phase1/daily-coverage.mjs';
import { EVE_CHANNEL,EVE_NOTE } from '../phase1/eve.mjs';
import { categories as categoryKeys } from '../polish/categories.mjs';
import { categorizedCatalog } from '../phase1/catalog-view.mjs';
import { comparableSales,lengthOf,rangeSummary,trendBreakdown,zeroValueCounts } from '../phase1/report.mjs';
import {channelWhere,parseChannel,selectedChannels} from '../phase1/channel-scope.mjs';
const iso=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&d>='1900-01-01'&&
  Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export function salesPeriod(db,url) {
  const max=db.prepare('SELECT MAX(day) AS last FROM sales_day_channel').get().last??new Date().toISOString().slice(0,10);
  const to=url.searchParams.get('to')??max,from=url.searchParams.get('from')??(iso(to)?to.slice(0,7)+'-01':'');
  const channel=parseChannel(url.searchParams.get('channel'));
  if (!iso(from)||!iso(to)||from>to||lengthOf(from,to)>366||!channel) {
    const error=new Error('เลือกช่วงวันที่ที่ถูกต้อง ไม่เกิน 366 วัน และเลือกช่องทางจากรายการ'); error.status=400; throw error;
  }
  return {from,to,channel};
}
export function precedingPeriod(period){
  const {from,to}=period;
  return {...period,from:offset(from,-lengthOf(from,to)),to:offset(from,-1)};
}
function salesTrend(db,period,includeChannels=false){
  const previous=precedingPeriod(period);
  const {from,to,channel}=period,scope=channelWhere(channel);
  const rows=db.prepare(`SELECT day,channel,sales,orders,units FROM sales_day_channel
    WHERE day BETWEEN ? AND ? ${scope.sql}`).all(previous.from,to,...scope.args);
  const coverage=salesCoverage(db,previous.from,to,channel,rows);
  const grouped=new Map();
  for(const row of rows){
    if(!grouped.has(row.day)) grouped.set(row.day,[]);
    grouped.get(row.day).push(row);
  }
  const compared=Array.from({length:lengthOf(from,to)},(_,i)=>{
    const date=offset(from,i),priorDate=offset(previous.from,i);
    const current=grouped.get(date)??[];
    const prior=dailySales(grouped.get(priorDate),coverage.get(priorDate));
    const result={date,...dailySales(current,coverage.get(date)),
      previousSalesCents:prior.salesCents,previousOrders:prior.orders};
    if(includeChannels) Object.assign(result,{units:current.reduce((sum,row)=>sum+row.units,0),
      channels:Object.fromEntries(current.map(row=>[row.channel,row.sales])),
      byChannel:trendBreakdown(current,coverage.get(date))});
    return result;
  });
  if(compared.length<=63) return {unit:'day',rows:compared};
  const months=new Map();
  for(const day of compared){
    const date=day.date.slice(0,7);
    const month=months.get(date)??{date,salesCents:0,previousSalesCents:0,orders:0,previousOrders:0,byChannel:{}};
    for(const key of ['salesCents','previousSalesCents','orders','previousOrders']) month[key]+=day[key]??0;
    for(const [channel,entry] of Object.entries(day.byChannel??{})){
      const total=month.byChannel[channel]??={salesCents:0,orders:0};
      total.salesCents+=entry.salesCents;
      total.orders+=entry.orders;
    }
    months.set(date,month);
  }
  return {unit:'month',rows:[...months.values()]};
}

// Category of each SKU: the current catalog when it is set, else owner overrides, the stored catalog, then ZORT line categories in [from,to].
export function skuCategories(db,from,to,channel) {
  const catalog=db.prepare('SELECT payload FROM sku_catalog WHERE sku=?');
  const rules=JSON.parse(db.prepare('SELECT payload FROM rules JOIN rules_history USING(revision)').get().payload);
  const overrides=rules.skuCategories??{};
  const currentCatalog=rules.skuCatalogSource?categorizedCatalog(db,rules):null;
  const scope=channelWhere(channel,'o.channel');
  const categories=new Map(db.prepare(`SELECT json_extract(l.payload,'$.sku') AS sku,
    MIN(json_extract(l.payload,'$.category')) AS first,MAX(json_extract(l.payload,'$.category')) AS last
    FROM source_orders o JOIN source_lines l ON o.id=l.order_id WHERE o.day BETWEEN ? AND ?
    ${scope.sql} AND COALESCE(json_extract(l.payload,'$.category'),'')<>''
    GROUP BY sku`).all(from,to,...scope.args).map(row=>[row.sku,row.first===row.last?row.first:null]));
  const item=sku=>currentCatalog?currentCatalog.get(sku):JSON.parse(catalog.get(sku)?.payload??'null');
  const category=sku=>{
    const entry=item(sku);
    return currentCatalog?(entry?.category??null):Object.hasOwn(overrides,sku)?overrides[sku]:entry?.category??categories.get(sku)??null;
  };
  return {item,category,currentCatalog};
}

export function productsReport(db,period) {
  const {from,to,channel}=period;
  const {from:previousFrom,to:previousTo}=precedingPeriod(period);
  const previous={from:previousFrom,to:previousTo};
  const current=rangeSummary(db,from,to,channel);
  const old=rangeSummary(db,previous.from,previous.to,channel);
  const currentSku=new Map(current.products.map(p=>[p.sku,p]));
  const oldSku=new Map(old.products.map(p=>[p.sku,p]));
  const {item:catalogItem,category:categoryOf,currentCatalog}=skuCategories(db,previous.from,to,channel);
  const products=[...new Set([...currentSku.keys(),...oldSku.keys()])].map(sku=>{
    const now=currentSku.get(sku),before=oldSku.get(sku);
    const item=catalogItem(sku);
    return {sku,product:now?.product||before?.product||item?.name||sku,category:categoryOf(sku),
      ...(currentCatalog?{mixedCategory:!!item?.mixedCategory}:{}),
      type:item?.type??'Unverified',units:now?.units??0,salesCents:now?.salesCents??0,
      previousUnits:before?.units??0,previousSalesCents:before?.salesCents??0};
  });
  const emptyCategory=category=>({category,salesCents:0,units:0,previousSalesCents:0,previousUnits:0});
  const grouping=new Map(currentCatalog?Object.keys(categoryKeys).map(category=>[category,emptyCategory(category)]):[]);
  for(const row of products){
    const entry=grouping.get(row.category)??emptyCategory(row.category);
    for(const field of ['salesCents','units','previousSalesCents','previousUnits']) entry[field]+=row[field];
    grouping.set(row.category,entry);
  }
  const categoryRollups=[...grouping.values()].sort((a,b)=>b.salesCents-a.salesCents||(a.category??'').localeCompare(b.category??''));
  const trend=salesTrend(db,period);
  return {period,previous,comparable:comparableSales(db,period,previous),summary:{...current.summary,skus:current.products.length},
    comparison:{...old.summary,skus:old.products.length},products,categoryRollups,trend};
}
export function channelsReport(db,period) {
  const {from,to,channel}=period;
  const {summary,baskets}=rangeSummary(db,from,to,channel);
  const names=selectedChannels(channel);
  const scope=channelWhere(channel);
  const reports=names.map(name=>{
    const c=rangeSummary(db,from,to,name).summary;
    const estimate=name===EVE_CHANNEL&&(c.salesCents!==0||c.units!==0);
    return {channel:name,salesCents:c.salesCents,orders:c.orders,units:c.units,aovCents:estimate?null:c.aovCents,medianCents:estimate?null:c.medianCents,
      unitsPerOrder:estimate?null:c.unitsPerOrder,...(estimate?{note:EVE_NOTE}:{}),contribution:summary.salesCents?c.salesCents/summary.salesCents:0};
  });
  const rows=db.prepare(`SELECT day,channel,sales,orders,units FROM sales_day_channel WHERE day BETWEEN ? AND ?
    ${scope.sql}`).all(from,to,...scope.args);
  const span=lengthOf(from,to);
  const months=new Map();
  const record=date=>({date,salesCents:0,orders:0,units:0,channels:{}});
  for (let i=0;i<span;i++) {
    const date=offset(from,i),month=date.slice(0,7);
    if (!months.has(month)) months.set(month,record(month));
  }
  for (const row of rows) {
    const total=months.get(row.day.slice(0,7));
    total.salesCents+=row.sales; total.orders+=row.orders; total.units+=row.units;
    total.channels[row.channel]=(total.channels[row.channel]??0)+row.sales;
  }
  const monthly=[...months.values()];
  const previous=precedingPeriod(period);
  const comparison=rangeSummary(db,previous.from,previous.to,channel).summary;
  const trend=salesTrend(db,period,true);
  return {period,previous,comparable:comparableSales(db,period,previous),summary,comparison,channels:reports,baskets,monthly,trend,zeroValue:zeroValueCounts(db,from,to,channel)};
}
