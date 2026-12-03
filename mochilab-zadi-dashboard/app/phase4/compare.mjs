import {rangeSummary,lengthOf} from '../phase1/report.mjs';
import {EVE_CHANNEL,EVE_NOTE} from '../phase1/eve.mjs';
import {channelWhere,selectedChannels} from '../phase1/channel-scope.mjs';
import {salesPeriod} from './sales.mjs';

export function moveDay(date,days) {
  const value=new Date(date+'T00:00:00Z');
  value.setUTCDate(value.getUTCDate()+days);
  return value.toISOString().slice(0,10);
}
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
  const series=Array.from({length:days},(_,i)=>{
    const date=moveDay(from,i);
    const points=groups.get(date)??[];
    return {date,salesCents:points.length?points.reduce((sum,row)=>sum+row.sales,0):null,
      orders:points.some(row=>row.channel!==EVE_CHANNEL)?points.reduce((sum,row)=>sum+row.orders,0):null};
  });
  const {summary,products}=rangeSummary(db,from,to,channel);
  const withoutOrders=!summary.orders;
  const observedDays=groups.size;
  const sourceChannels=Object.fromEntries(observed);
  return {period,days,observedDays,sourceChannels,series,products,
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

const fullMonth=({from,to})=>from.endsWith('-01')&&from.slice(0,7)===to.slice(0,7)&&moveDay(to,1).endsWith('-01');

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
  const calendarMonths=fullMonth(a)&&fullMonth(b);
  const sharedSource=Object.keys(before.sourceChannels).some(key=>Object.hasOwn(after.sourceChannels,key));
  const calendarComparison=calendarMonths&&sharedSource;
  const canCompare=equivalentCoverage||calendarComparison;
  const metrics=Object.fromEntries(Object.keys(before.summary).map(key=>{
    const a=before.summary[key],b=after.summary[key];
    const diff=a==null||b==null?null:b-a;
    const average=['aovCents','unitsPerOrder'].includes(key);
    const growth=diff!==null&&a>0&&canCompare&&(average||calendarComparison||before.days===after.days)?diff/a:null;
    return [key,{a,b,diff,growth}];
  }));
  if(calendarMonths||before.days!==after.days&&equivalentCoverage){
    for(const [name,key] of [['salesPerDay','salesCents'],['ordersPerDay','orders']]){
      const a=metrics[key].a==null?null:metrics[key].a/before.days;
      const b=metrics[key].b==null?null:metrics[key].b/after.days;
      const diff=a==null||b==null?null:b-a;
      metrics[name]={a,b,diff,growth:canCompare&&diff!==null&&a>0?diff/a:null};
    }
  }
  const drivers=before.observedDays&&after.observedDays?
    compareProductSales(before.products,after.products,metrics.salesCents.diff):null;
  const meta=({period,days,observedDays,sourceChannels,estimate})=>({period,days,observedDays,sourceChannels,estimate});
  return {a:meta(before),b:meta(after),equivalentCoverage,calendarMonths,calendarComparison,overlap:a.from<=b.to&&b.from<=a.to,
    metrics,drivers,days:Array.from({length:Math.max(before.days,after.days)},(_,i)=>({
      dayIndex:i+1,a:before.series[i]??null,b:after.series[i]??null
    }))};
}
