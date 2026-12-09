import {dailySales,moveDay as previousDay,salesCoverageReads} from './daily-coverage.mjs';
import {allRows,firstRow,readSync} from './read-query.mjs';
import { EVE_CHANNEL,EVE_NOTE } from './eve.mjs';
import {channelWhere,includesChannel} from './channel-scope.mjs';
import { catalogReads } from './catalog-view.mjs';
import {fullCalendarMonth} from '../polish/dates.mjs';
const basketLabels = ['ต่ำกว่า ฿350','฿350–699','฿700–999','฿1,000 ขึ้นไป'];
export const trendBreakdown=(rows,covered)=>Object.fromEntries([
  ...[...(covered??[])].map(channel=>[channel,{salesCents:0,orders:channel===EVE_CHANNEL?null:0}]),
  ...rows.map(row=>[row.channel,{salesCents:row.sales,orders:row.channel===EVE_CHANNEL?null:row.orders}])
]);
export const lengthOf = (from,to) => (Date.parse(to)-Date.parse(from))/86400000+1;
const sum = (rows,key)=>rows.reduce((total,row)=>total+row[key],0);
const ratio = (top,bottom)=>bottom?top/bottom:0;
const counts = rows=>({salesCents:sum(rows,'sales'),orders:sum(rows,'orders'),units:sum(rows,'units'),
  aovCents:Math.round(ratio(sum(rows.filter(row=>row.channel!==EVE_CHANNEL),'sales'),sum(rows,'orders')))});

function daily(from,to,channel) {
  const scope=channelWhere(channel);
  return allRows(`SELECT * FROM sales_day_channel WHERE day BETWEEN ? AND ?
    ${scope.sql}`,from,to,...scope.args);
}

export function salesTotals(db,from,to) {
  const query=daily(from,to,'all');
  const {salesCents,orders,units}=counts(db.prepare(query.sql).all(...query.args));
  return {product_sales_thb:salesCents/100,orders,units};
}

function products(from,to,channel) {
  const scope=channelWhere(channel);
  return allRows(`SELECT day,channel,sku,product,sales,orders,units FROM sales_day_channel_sku
    WHERE day BETWEEN ? AND ? ${scope.sql} ORDER BY day,channel,sku`,from,to,...scope.args);
}

function by(rows,key) {
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row[key])) map.set(row[key],[]);
    map.get(row[key]).push(row);
  }
  return map;
}

function channelSummary(rows,sales) {
  return [...by(rows.filter(row=>row.orders||row.sales||row.units),'channel')].map(([channel,items])=>({
    channel,...counts(items),unitsPerOrder:ratio(sum(items,'units'),sum(items,'orders')),
    ...(channel===EVE_CHANNEL?{note:EVE_NOTE}:{}),
    contribution:ratio(sum(items,'sales'),sales)
  })).sort((a,b)=>b.salesCents-a.salesCents);
}

function productSummary(rows) {
  return [...by(rows,'sku')].map(([sku,items])=>({
    sku,product:items[0].product,salesCents:sum(items,'sales'),units:sum(items,'units'),orders:sum(items,'orders')
  })).sort((a,b)=>b.salesCents-a.salesCents||a.sku.localeCompare(b.sku));
}

export function rangeSummary(db,from,to,channel) {
  return readSync(db,rangeReads(from,to,channel));
}

export function* rangeReads(from,to,channel) {
  const scope=channelWhere(channel);
  const rows = yield daily(from,to,channel);
  const values = yield allRows(`SELECT value,SUM(orders) AS orders FROM order_value_day WHERE day BETWEEN ? AND ?
    ${scope.sql} GROUP BY value ORDER BY value`,from,to,...scope.args);
  const n = sum(values,'orders');
  function valueAt(rank) {
    for (const row of values) {
      if (rank < row.orders) return row.value;
      rank -= row.orders;
    }
    return 0;
  }
  const medianCents = n?Math.round((valueAt(Math.floor((n-1)/2))+valueAt(Math.floor(n/2)))/2):0;
  const totals = counts(rows);
  const zero=yield* zeroValueReads(from,to,channel);
  const samples=sum(zero,'samples');
  const hist = rows.map(row=>JSON.parse(row.baskets));
  const baskets = basketLabels.map((label,index)=>{
    const orders = hist.reduce((n,row)=>n+row[index][0],0);
    const salesCents = hist.reduce((n,row)=>n+row[index][1],0);
    return {label,orders,salesCents,orderShare:ratio(orders,totals.orders),salesShare:ratio(salesCents,totals.salesCents)};
  });
  const qa = {orderSalesDifferenceCents:0,orderCountDifference:0,orderUnitsDifference:0,
    productSalesDifferenceCents:0,productUnitsDifference:0,basketSalesDifferenceCents:0};
  for (const row of rows) for (const [field,value] of Object.entries(JSON.parse(row.qa))) qa[field]+=value;
  return {summary:{...totals,medianCents,unitsPerOrder:ratio(sum(rows.filter(row=>row.channel!==EVE_CHANNEL),'units'),totals.orders),
    reportedOrders:sum(rows,'reported'),giftOnlyOrders:Math.max(0,sum(rows,'reported')-sum(rows,'commercial')-samples),
    ...(zero.length?{affiliateSampleOrders:samples,freeGiftLines:sum(zero,'freeGiftLines')}:{}),
    cancelled:sum(rows,'cancelled'),grossOrders:sum(rows,'gross'),issues:sum(rows,'issues')},qa,baskets,
    channels:channelSummary(rows,totals.salesCents),products:productSummary(yield products(from,to,channel))};
}

export function zeroValueCounts(db,from,to,channel) {
  return readSync(db,zeroValueReads(from,to,channel));
}

function* zeroValueReads(from,to,channel) {
  const scope=channelWhere(channel);
  return yield allRows(`SELECT channel,
    SUM(json_extract(payload,'$.orderType')='affiliate_sample') AS samples,
    SUM(COALESCE(json_extract(payload,'$.freeGiftLines'),0)) AS freeGiftLines
    FROM report_facts WHERE kind='order' AND day BETWEEN ? AND ?
    ${scope.sql} AND json_extract(payload,'$.reported')=1
    AND json_extract(payload,'$.orderType') IS NOT NULL GROUP BY channel`,from,to,...scope.args);
}

export function comparableSales(db,period,previous,rows) {
  return readSync(db,comparableReads(period,previous,rows));
}

function* comparableReads(period,previous,rows) {
  rows ??= yield daily(previous.from,period.to,period.channel);
  // Order evidence counts even when all orders were cancelled. Stock-only facts do not.
  const scope=channelWhere(period.channel);
  const evidence=yield allRows(`SELECT DISTINCT channel,day>=? AS current FROM report_facts
    WHERE kind='order' AND day BETWEEN ? AND ? ${scope.sql}`,period.from,previous.from,period.to,...scope.args);
  const covered=[new Set(),new Set()];
  for(const row of evidence) covered[row.current].add(row.channel);
  if(includesChannel(period.channel,EVE_CHANNEL)){
    // The All Stores sell-out report explicitly covers its date range, including quiet days.
    const estimate=(to,from)=>firstRow(`SELECT 1 FROM source_orders WHERE source='eve'
      AND json_extract(metadata,'$.reportFrom')<=? AND json_extract(metadata,'$.reportTo')>=? LIMIT 1`,to,from);
    if(yield estimate(previous.to,previous.from)) covered[0].add(EVE_CHANNEL);
    if(yield estimate(period.to,period.from)) covered[1].add(EVE_CHANNEL);
  }
  const [before,now]=covered;
  const shared=new Set([...now].filter(channel=>before.has(channel)));
  const excluded=[...new Set([...before,...now])].filter(channel=>!shared.has(channel)).sort();
  function totals(current) {
    if(!shared.size) return null;
    const comparable=rows.filter(row=>(row.day>=period.from)===current&&shared.has(row.channel));
    return {salesCents:sum(comparable,'sales'),units:sum(comparable,'units')};
  }
  return {current:totals(true),previous:totals(false),excluded};
}

export function overview(db,from,to,channel,comparison='previous', observe=()=>{}) {
  return readSync(db,overviewReads(from,to,channel,comparison,observe));
}

export function* overviewReads(from,to,channel,comparison='previous',observe=()=>{}) {
  const days = lengthOf(from,to);
  const last=previousDay(from,-1), sameDaysStart=previousDay(from,-days);
  const calendarMonth=fullCalendarMonth({from,to});
  const first=calendarMonth?last.slice(0,7)+'-01':sameDaysStart;
  // One statement per table covers both periods; each uses its day-leading primary key.
  const scanStart=comparison==='previous'?(first<sameDaysStart?first:sameDaysStart):from;
  const dayRows = yield daily(scanStart,to,channel);
  const skuRows = yield products(scanStart,to,channel);
  const rules = yield firstRow('SELECT revision,payload FROM rules JOIN rules_history USING(revision)');
  const catalogRules=JSON.parse(rules.payload);
  const catalog=catalogRules.skuCatalogSource?(yield* catalogReads(catalogRules)):null;
  observe({days:dayRows.length,products:skuRows.length,rules:1});
  const current = dayRows.filter(row=>row.day>=from);
  const prior = comparison==='previous'?dayRows.filter(row=>row.day>=first&&row.day<from):[];
  const currentProducts = productSummary(skuRows.filter(row=>row.day>=from));
  const priorProducts = new Map(productSummary(comparison==='previous'?skuRows.filter(row=>row.day>=first&&row.day<from):[])
    .map(item=>[item.sku,item.salesCents]));
  const totals = counts(current), previous = counts(prior);
  const currentDays = by(current,'day'), previousDays = by(prior,'day');
  const covered=yield* salesCoverageReads(scanStart,to,channel,dayRows);
  const channels = channelSummary(current,totals.salesCents);
  // Keep the attention rule on its original same-length window.
  const attentionRows=comparison==='previous'?dayRows.filter(row=>row.day>=sameDaysStart&&row.day<from):[];
  const priorChannels=new Map(channelSummary(attentionRows,sum(attentionRows,'sales')).map(item=>[item.channel,item.salesCents]));
  const salesByChannel = new Map(channels.map(item=>[item.channel,item.salesCents]));
  const channelDrops = [...priorChannels].flatMap(([name,before])=>{
    const now = salesByChannel.get(name) ?? 0;
    const change = before?(now-before)/before:0;
    return change < -0.20?[{channel:name,change}]:[];
  }).sort((a,b)=>a.change-b.change);
  const period={from,to,channel};
  const previousPeriod=comparison==='previous'?{from:first,to:last,calendarMonth}:null;
  return {period,previousPeriod,hasSalesRows:current.length>0,hasPreviousSalesRows:prior.length>0,
    comparable:previousPeriod?(yield* comparableReads(period,previousPeriod,dayRows.filter(row=>row.day>=first))):null,
    unitsPerOrder:totals.orders?ratio(sum(current.filter(row=>row.channel!==EVE_CHANNEL),'units'),totals.orders):null,
    previousUnitsPerOrder:previous.orders?ratio(sum(prior.filter(row=>row.channel!==EVE_CHANNEL),'units'),previous.orders):null,
    rulesRevision:rules.revision,kpis:{current:totals,previous:comparison==='previous'?previous:null},target:null,
    daily:Array.from({length:days},(_,i)=>{
      const date = previousDay(from,i), priorDate = previousDay(first,i);
      const today=currentDays.get(date)??[], before=previousDays.get(priorDate)??[];
      const compared=dailySales(before,previousPeriod&&priorDate<=last?covered.get(priorDate):null);
      return {date,...dailySales(today,covered.get(date)),byChannel:trendBreakdown(today,covered.get(date)),
        previousSalesCents:compared.salesCents,previousOrders:compared.orders};
    }),attention:{pendingReturns:sum(current,'returns'),unknownSkuIssues:sum(current,'unknown_sku'),
      missingZortMatches:sum(current,'missing_zort'),channelDropThreshold:0.20,channelDrops},
    topProducts:currentProducts.slice(0,5).map(item=>{
      const entry=catalog?.get(item.sku);
      return {...item,...(entry?{category:entry.category,mixedCategory:!!entry.mixedCategory}:{}),
        previousSalesCents:comparison==='previous'?(priorProducts.get(item.sku)??0):null};
    }),
    channels:channels.map(({channel,salesCents,contribution,note})=>({channel,salesCents,share:contribution,...(note?{note}:{})}))};
}
