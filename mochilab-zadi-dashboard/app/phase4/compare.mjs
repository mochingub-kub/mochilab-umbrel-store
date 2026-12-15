import {rangeSummary,lengthOf} from '../phase1/report.mjs';
import {EVE_CHANNEL,EVE_NOTE} from '../phase1/eve.mjs';
import {channelWhere,selectedChannels} from '../phase1/channel-scope.mjs';
import {salesPeriod,skuCategories} from './sales.mjs';
import {dailySales,moveDay,salesCoverage} from '../phase1/daily-coverage.mjs';

import {fullCalendarMonth} from '../polish/dates.mjs';

export {moveDay};

export function parseWindow(db,url,from,to) {
  if(!from||!to) throw Object.assign(new Error('เลือกวันเริ่มและวันสิ้นสุดของทั้งสองช่วง'),{status:400});
  const request=new URL(url);
  request.searchParams.set('from',from);
  request.searchParams.set('to',to);
  return salesPeriod(db,request);
}

export function salesWindow(db,period) {
  const {from,to,channel}=period;
  const days=lengthOf(from,to),scope=channelWhere(channel);
  const rows=db.prepare(`SELECT day,channel,sales,orders,units FROM sales_day_channel
    WHERE day BETWEEN ? AND ? ${scope.sql} ORDER BY day,channel`).all(from,to,...scope.args);
  const groups=new Map(),observed=new Map();
  for(const row of rows){
    if(!groups.has(row.day)) groups.set(row.day,[]);
    groups.get(row.day).push(row);
    observed.set(row.channel,(observed.get(row.channel)??0)+1);
  }
  const coverage=salesCoverage(db,from,to,channel,rows);
  const series=Array.from({length:days},(_,i)=>{
    const date=moveDay(from,i);
    return {date,...dailySales(groups.get(date),coverage.get(date))};
  });
  const {summary,products,channels}=rangeSummary(db,from,to,channel);
  const withoutOrders=!summary.orders;
  const observedDays=groups.size;
  const sourceChannels=Object.fromEntries(observed);
  return {period,days,observedDays,coveredDays:coverage.size,sourceChannels,series,products,channels,
    estimate:observed.has(EVE_CHANNEL)?EVE_NOTE:null,
    summary:{salesCents:observedDays?summary.salesCents:null,
      units:observedDays?summary.units:null,orders:rows.some(row=>row.channel!==EVE_CHANNEL)?summary.orders:null,
      aovCents:withoutOrders?null:summary.aovCents,unitsPerOrder:withoutOrders?null:summary.unitsPerOrder}};
}

export function compareProductSales(a,b,totalDiff) {
  const before=new Map(a.map(row=>[row.sku,row])),after=new Map(b.map(row=>[row.sku,row]));
  const rows=[...new Set([...before.keys(),...after.keys()])].map(sku=>{
    const prior=before.get(sku),current=after.get(sku);
    const product={sku,name:current?.product||prior?.product||sku,appears:prior&&current?'both':prior?'a':'b'};
    return {product,prior,current};
  });
  function rank(key){
    const changes=rows.map(({product,prior,current})=>{
      const a=prior?.[key]??0,b=current?.[key]??0;
      return {...product,a,b,diff:b-a};
    }).filter(row=>row.diff!==0);
    return {
      increase:changes.filter(row=>row.diff>0).sort((a,b)=>b.diff-a.diff).slice(0,8),
      decrease:changes.filter(row=>row.diff<0).sort((a,b)=>a.diff-b.diff).slice(0,8),
      adjusted:changes.reduce((sum,row)=>sum+row.diff,0)
    };
  }
  const {increase,decrease,adjusted}=rank('salesCents');
  const units=rank('units');
  return {increase,decrease,unmatchedCents:totalDiff===null?null:totalDiff-adjusted,
    units:{increase:units.increase,decrease:units.decrease}};
}



export function compareSales(db,url) {
  const p=url.searchParams,hasPair=['aFrom','aTo','bFrom','bTo'].some(key=>p.has(key));
  const b=hasPair?parseWindow(db,url,p.get('bFrom'),p.get('bTo')):salesPeriod(db,url);
  const a=hasPair?parseWindow(db,url,p.get('aFrom'),p.get('aTo')):
    {...b,from:moveDay(b.from,-lengthOf(b.from,b.to)),to:moveDay(b.from,-1)};
  const [before,after]=[a,b].map(period=>salesWindow(db,period));
  const sources=b.channel.includes(',')?selectedChannels(b.channel):
    [...new Set([...Object.keys(before.sourceChannels),...Object.keys(after.sourceChannels)])];
  const equivalentCoverage=sources.length>0&&sources.every(key=>
    before.sourceChannels[key]===before.days&&after.sourceChannels[key]===after.days);
  const calendarMonths=fullCalendarMonth(a)&&fullCalendarMonth(b);
  const sharedSource=Object.keys(before.sourceChannels).some(key=>Object.hasOwn(after.sourceChannels,key));
  const calendarComparison=calendarMonths&&sharedSource;
  const canCompare=equivalentCoverage||calendarComparison;
  const metrics=Object.fromEntries(Object.keys(before.summary).map(key=>{
    const a=before.summary[key],b=after.summary[key];
    const diff=a==null||b==null?null:b-a;
    const average=['aovCents','unitsPerOrder'].includes(key);
    // Always give the percent when the base is positive. "partial" marks a percent whose two ranges
    // differ in length or data coverage; the page shows it with a footnote instead of hiding it.
    const growth=diff!==null&&a>0?diff/a:null;
    const partial=growth!==null&&!(canCompare&&(average||calendarComparison||before.days===after.days));
    return [key,{a,b,diff,growth,partial}];
  }));
  if(calendarMonths||before.days!==after.days){
    for(const [name,key] of [['salesPerDay','salesCents'],['ordersPerDay','orders']]){
      const a=metrics[key].a==null?null:metrics[key].a/before.days;
      const b=metrics[key].b==null?null:metrics[key].b/after.days;
      const diff=a==null||b==null?null:b-a;
      const growth=diff!==null&&a>0?diff/a:null;
      metrics[name]={a,b,diff,growth,partial:growth!==null&&!canCompare};
    }
  }
  const pair=(rowsA,rowsB,keyOf,fields)=>{
    const map=new Map();
    for(const [side,rows] of [['a',rowsA],['b',rowsB]]) for(const row of rows){
      const key=keyOf(row);
      if(!map.has(key)) map.set(key,{key,a:Object.fromEntries(fields.map(f=>[f,0])),b:Object.fromEntries(fields.map(f=>[f,0]))});
      for(const f of fields) map.get(key)[side][f]+=row[f]??0;
    }
    return [...map.values()].sort((x,y)=>Math.max(y.a.salesCents,y.b.salesCents)-Math.max(x.a.salesCents,x.b.salesCents));
  };
  const {category}=skuCategories(db,a.from<b.from?a.from:b.from,a.to>b.to?a.to:b.to,b.channel);
  const breakdowns={
    channels:pair(before.channels,after.channels,row=>row.channel,['salesCents','orders','units']),
    categories:pair(before.products,after.products,row=>category(row.sku)??null,['salesCents','units'])
  };
  const drivers=before.observedDays&&after.observedDays?
    compareProductSales(before.products,after.products,metrics.salesCents.diff):null;
  const meta=({period,days,observedDays,coveredDays,sourceChannels,estimate})=>({period,days,observedDays,coveredDays,sourceChannels,estimate});
  return {a:meta(before),b:meta(after),equivalentCoverage,calendarMonths,calendarComparison,overlap:a.from<=b.to&&b.from<=a.to,
    metrics,breakdowns,drivers,days:Array.from({length:Math.max(before.days,after.days)},(_,i)=>({
      dayIndex:i+1,a:before.series[i]??null,b:after.series[i]??null
    }))};
}
