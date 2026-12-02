import {channelWhere,includesChannel,selectedChannels} from '../phase1/channel-scope.mjs';
import {EVE_CHANNEL,EVE_NOTE} from '../phase1/eve.mjs';
import {lengthOf} from '../phase1/report.mjs';
import {moveDay} from './compare.mjs';
import {salesPeriod} from './sales.mjs';

export function productDetail(db,url) {
  const sku=url.searchParams.get('sku')?.trim();
  if(!sku||sku.length>150) throw Object.assign(new Error('เลือก SKU ที่ถูกต้อง'),{status:400});
  const period=salesPeriod(db,url),{from,to,channel}=period;
  const known=db.prepare("SELECT json_extract(payload,'$.name') AS name FROM sku_catalog WHERE sku=?").get(sku);
  const name=(known?known.name||sku:null)??db.prepare('SELECT product FROM sales_day_channel_sku WHERE sku=? ORDER BY day DESC LIMIT 1').get(sku)?.product;
  if(!name) throw Object.assign(new Error('ไม่พบ SKU'),{status:404});
  const scope=channelWhere(channel);
  const rows=db.prepare(`SELECT day,channel,sales,orders,units FROM sales_day_channel_sku
    WHERE day BETWEEN ? AND ? AND sku=? ${scope.sql} ORDER BY day,channel`).all(from,to,sku,...scope.args);
  const observed=new Set(db.prepare(`SELECT DISTINCT day FROM sales_day_channel WHERE day BETWEEN ? AND ? ${scope.sql}`)
    .all(from,to,...scope.args).map(row=>row.day));
  const grouped=new Map(),channels=new Map();
  for(const row of rows){
    const daily=grouped.get(row.day)??{salesCents:0,orders:0,byChannel:{}};
    daily.salesCents+=row.sales;
    daily.orders+=row.orders;
    daily.byChannel[row.channel]={salesCents:row.sales,orders:row.orders};
    grouped.set(row.day,daily);
    const total=channels.get(row.channel)??{channel:row.channel,salesCents:0,orders:0,units:0};
    total.salesCents+=row.sales;
    total.orders+=row.orders;
    total.units+=row.units;
    channels.set(row.channel,total);
  }
  const daily=Array.from({length:lengthOf(from,to)},(_,i)=>{
    const date=moveDay(from,i);
    const entry=grouped.get(date)??{salesCents:observed.has(date)?0:null,orders:observed.has(date)?0:null};
    return {date,...entry};
  });
  return {sku,name,period,daily,channels:[...channels.values()].sort((a,b)=>b.salesCents-a.salesCents),
    estimate:channels.has(EVE_CHANNEL)?EVE_NOTE:null};
}

export function overviewContext(db,url) {
  const {from,to,channel}=salesPeriod(db,url);
  const scope=channelWhere(channel),names=selectedChannels(channel);
  const recent=moveDay(to,-89),start=from<recent?from:recent;
  // In the selected range, a recorded zero still counts as data. Outside it,
  // zero-only rows do not make a channel that stopped selling look active.
  const latest=new Map(db.prepare(`SELECT channel,MAX(day) AS day FROM sales_day_channel
    WHERE day BETWEEN ? AND ? ${scope.sql} GROUP BY channel
    HAVING MAX(day>=? OR sales<>0 OR orders<>0 OR units<>0)=1`)
    .all(start,to,...scope.args,from).map(row=>[row.channel,row.day]));
  if(includesChannel(channel,EVE_CHANNEL)){
    const {day}=db.prepare(`SELECT MAX(MIN(json_extract(metadata,'$.reportTo'),?)) AS day
      FROM source_orders WHERE source='eve'
      AND json_extract(metadata,'$.reportFrom')<=? AND json_extract(metadata,'$.reportTo')>=?`).get(to,to,start);
    if(day&&day>(latest.get(EVE_CHANNEL)??'')) latest.set(EVE_CHANNEL,day);
  }
  const freshness=names.filter(name=>latest.has(name)).map(name=>{
    const day=latest.get(name);
    return {channel:name,day,daysBehind:lengthOf(day,to)-1};
  });
  const campaigns=db.prepare(`SELECT id,name,channel,start_day AS "from",end_day AS "to" FROM campaigns
    WHERE archived_at IS NULL AND start_day<=? AND end_day>=? ${scope.sql} ORDER BY start_day,end_day,name,id`)
    .all(to,from,...scope.args);
  return {freshness,campaigns};
}
