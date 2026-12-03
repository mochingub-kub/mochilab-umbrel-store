import {allRows,readSync} from './read-query.mjs';
import {channelWhere} from './channel-scope.mjs';
import {EVE_CHANNEL} from './eve.mjs';

export function moveDay(date,days) {
  const value=new Date(date+'T00:00:00Z');
  value.setUTCDate(value.getUTCDate()+days);
  return value.toISOString().slice(0,10);
}

export function salesCoverage(db,from,to,channel,rows) {
  return readSync(db,salesCoverageReads(from,to,channel,rows));
}

export function* salesCoverageReads(from,to,channel,rows) {
  const scope=channelWhere(channel,'o.channel');
  // A legacy batch can still have orders without a status observation.
  // Observations keep dates from earlier imports when a later file replaces an order.
  const ranges=yield allRows(`WITH dates AS (
    SELECT o.batch,o.channel,o.day FROM source_orders o WHERE o.source<>'eve' ${scope.sql}
    UNION ALL
    SELECT s.batch,o.channel,s.day FROM order_status_observations s
    JOIN source_orders o ON o.id=s.order_id WHERE o.source<>'eve' ${scope.sql}
  )
  SELECT channel,MIN(day) AS first,MAX(day) AS last FROM dates GROUP BY batch,channel
  HAVING MIN(day)<=? AND MAX(day)>=?
  UNION ALL
  SELECT DISTINCT o.channel,json_extract(o.metadata,'$.reportFrom'),json_extract(o.metadata,'$.reportTo')
  FROM source_orders o WHERE o.source='eve' ${scope.sql}
    AND json_extract(o.metadata,'$.reportFrom')<=? AND json_extract(o.metadata,'$.reportTo')>=?`,
  ...scope.args,...scope.args,to,from,...scope.args,to,from);
  const covered=new Map();
  function cover(day,channel){
    if(!covered.has(day)) covered.set(day,new Set());
    covered.get(day).add(channel);
  }
  for(const row of ranges){
    const start=row.first<from?from:row.first;
    const end=row.last>to?to:row.last;
    for(let time=Date.parse(start),last=Date.parse(end);time<=last;time+=86400000){
      cover(new Date(time).toISOString().slice(0,10),row.channel);
    }
  }
  for(const row of rows) cover(row.day,row.channel);
  return covered;
}

export function dailySales(rows=[],covered) {
  const salesCents=covered?.size?rows.reduce((sum,row)=>sum+row.sales,0):null;
  const orders=covered&&[...covered].some(channel=>channel!==EVE_CHANNEL)?
    rows.reduce((sum,row)=>sum+row.orders,0):null;
  return {salesCents,orders};
}
