// Data coverage for the Data page: how far each data set reaches, month by month, and what is missing.
// Sales coverage comes from the order days of each import batch (a file ends where its orders end), plus the
// locked archive. Marketing and affiliate coverage comes from the exact periods of their files.
import {AFFILIATE_PLATFORMS} from './affiliate.mjs';

const DAY=86400000;
const iso=t=>new Date(t).toISOString().slice(0,10);
const add=(day,n)=>iso(Date.parse(day)+n*DAY);
const days=(from,to)=>Math.round((Date.parse(to)-Date.parse(from))/DAY)+1;
const monthEnd=month=>{const d=new Date(month+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+1,0);return iso(d);};
// Bangkok calendar day.
export const bangkokToday=(now=Date.now())=>iso(now+7*3600000);

// Merge [from,to] ranges that touch or overlap.
function merge(ranges){
  const sorted=ranges.filter(r=>r.from&&r.to&&r.from<=r.to).sort((a,b)=>a.from.localeCompare(b.from));
  const out=[];
  for(const r of sorted){
    const last=out.at(-1);
    if(last&&r.from<=add(last.to,1)){ if(r.to>last.to) last.to=r.to; }
    else out.push({from:r.from,to:r.to});
  }
  return out;
}
function coveredDays(ranges,from,to){
  let n=0;
  for(const r of ranges){const a=r.from>from?r.from:from,b=r.to<to?r.to:to;if(a<=b) n+=days(a,b);}
  return n;
}
function gaps(ranges,from,to){
  const out=[];let cursor=from;
  for(const r of ranges){
    if(r.to<cursor) continue;
    if(r.from>to) break;
    if(r.from>cursor) out.push({from:cursor,to:add(r.from,-1)});
    cursor=add(r.to,1);
    if(cursor>to) return out;
  }
  if(cursor<=to) out.push({from:cursor,to});
  return out;
}

// One row: month cells from the first month with data to the current month.
// tolerance: uncovered days per month that still count as full (sales files end on the last order day).
// Days that ZORT covers but where ZORT has no order for this channel: the shop sold nothing there,
// so a platform file without those days is not missing them. Days where ZORT has orders stay missing.
function quietRanges(own,zortSpan,busyDays){
  const ownMerged=merge(own),out=[];
  for(const span of zortSpan) for(const gap of gaps(ownMerged,span.from,span.to)){
    let start=null;
    for(let day=gap.from;day<=gap.to;day=add(day,1)){
      if(!busyDays.has(day)){ if(!start) start=day; }
      else if(start){ out.push({from:start,to:add(day,-1)}); start=null; }
    }
    if(start) out.push({from:start,to:gap.to});
  }
  return out;
}

function row(key,label,ranges,{months,today,tolerance=0,quiet=[],busy=null}){
  const merged=merge([...ranges,...quiet]);
  const quietMerged=merge(quiet);
  const first=merged[0]?.from??null;
  const latest=merged.at(-1)?.to??null;
  const yesterday=add(today,-1);
  const cells={};
  for(const month of months){
    const end=monthEnd(month);
    if(!first||end<first.slice(0,7)+'-01'){cells[month]={state:'none'};continue;}
    // A data set that starts mid-month (shop opening, first file) is not missing the days before it.
    const start=month===first.slice(0,7)?first:month+'-01';
    const until=end<yesterday?end:yesterday;
    if(until<start){cells[month]={state:'pending',expected:0,covered:0};continue;}
    const expected=days(start,until),covered=coveredDays(merged,start,until);
    const missing=gaps(merged,start,until);
    const current=end>=today;
    // A missing day on which ZORT has orders for this channel is a proven gap: no tolerance.
    const proven=busy?missing.reduce((n,g)=>{let k=0;for(let d=g.from;d<=g.to;d=add(d,1)) if(busy.has(d)) k++;return n+k;},0):0;
    const state=covered===0?(current?'pending':'missing'):expected-covered<=tolerance&&!proven?'full':current?'current':'partial';
    const silent=gaps(merge(ranges),start,until).flatMap(g=>quietMerged.filter(q=>q.to>=g.from&&q.from<=g.to)
      .map(q=>({from:q.from>g.from?q.from:g.from,to:q.to<g.to?q.to:g.to})));
    cells[month]={state,expected,covered,missing,...(silent.length?{quiet:silent}:{})};
  }
  return {key,label,first,latest,cells};
}

export function dataCoverage(db,{today=bangkokToday()}={}){
  const table=name=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
  const cutoff=table('archive_state')?db.prepare('SELECT cutoff FROM archive_state WHERE singleton=1').get()?.cutoff??null:null;
  const archiveStart=cutoff&&table('report_facts')?db.prepare("SELECT MIN(day) AS d FROM report_facts WHERE origin='archive'").get()?.d:null;
  const batches=table('source_orders')?db.prepare('SELECT source,batch,MIN(day) AS "from",MAX(day) AS "to" FROM source_orders GROUP BY source,batch').all():[];
  const periods=table('marketing_periods')?db.prepare('SELECT platform,date_from AS "from",date_to AS "to" FROM marketing_periods').all():[];
  const all=[...batches,...periods,...(archiveStart?[{from:archiveStart,to:cutoff}]:[])].map(r=>r.from).filter(Boolean).sort();
  const firstMonth=(all[0]??today).slice(0,7);
  const months=[];
  for(let m=firstMonth;m<=today.slice(0,7);m=add(monthEnd(m),1).slice(0,7)) months.push(m);
  const ctx={months,today};
  const archive=archiveStart?[{from:archiveStart,to:cutoff}]:[];
  const sales=(source)=>batches.filter(b=>b.source===source);
  const zortSpan=merge(sales('zort'));
  const busy=channel=>new Set(table('source_orders')?db.prepare("SELECT DISTINCT day FROM source_orders WHERE source='zort' AND channel=?").all(channel).map(r=>r.day):[]);
  const evidence=(source,channel)=>{const days=busy(channel);return {quiet:quietRanges([...archive,...sales(source)],zortSpan,days),busy:days};};
  const market=(platform)=>periods.filter(p=>p.platform===platform);
  const groups=[
    {key:'sales',title:'ยอดขาย',rows:[
      row('shopee','Shopee',[...archive,...sales('shopee')],{...ctx,tolerance:3,...evidence('shopee','Shopee')}),
      row('tiktok','TikTok Shop',[...archive,...sales('tiktok')],{...ctx,tolerance:5,...evidence('tiktok','TikTok')}),
      row('zort','ZORT · Facebook, LINE, Lazada, Thaimart',[...archive,...sales('zort')],{...ctx,tolerance:5}),
      row('eve','EVE AND BOY',sales('eve'),{...ctx,tolerance:3})]},
    {key:'marketing',title:'การตลาด',rows:[
      row('tiktok-mkt','TikTok · Product Analytics',market('TikTok'),ctx),
      row('shopee-mkt','Shopee · Shop Stats',market('Shopee'),ctx)]},
    {key:'affiliate',title:'Affiliate',rows:[
      row('shopee-aff','Shopee · Seller Conversion',market(AFFILIATE_PLATFORMS.Shopee),ctx),
      row('tiktok-aff','TikTok · Core Metrics',market(AFFILIATE_PLATFORMS.TikTok),ctx),
      row('tiktok-creators','TikTok · Creator List',market(AFFILIATE_PLATFORMS.TikTokCreators),ctx)]}];
  // TikTok order source (Order Channel) for live months: share of orders that have a known source.
  if(table('report_facts')&&table('order_attribution')){
    const rows=db.prepare(`SELECT substr(f.day,1,7) AS month,COUNT(*) AS orders,COUNT(a.order_id) AS known
      FROM report_facts f LEFT JOIN order_attribution a ON a.order_id=json_extract(f.payload,'$.orderId')
      WHERE f.kind='order' AND f.channel='TikTok' AND f.origin='live' GROUP BY 1`).all();
    const cells={};
    for(const month of months){
      const r=rows.find(x=>x.month===month);
      if(cutoff&&monthEnd(month)<=cutoff) cells[month]={state:'locked'};
      else if(!r) cells[month]={state:'none'};
      else cells[month]={state:r.known===r.orders?'full':r.known===0?'missing':'partial',orders:r.orders,known:r.known};
    }
    groups[2].rows.unshift({key:'tiktok-source',label:'TikTok · ที่มาออเดอร์ (Order Channel)',first:null,latest:null,cells});
  }
  const latestOf=rows=>rows.map(r=>r.latest).filter(Boolean);
  const salesLatest=latestOf(groups[0].rows.filter(r=>r.key!=='eve'));
  const through=list=>list.length?list.sort()[0]:null;
  return {today,months,cutoff,groups,
    salesThrough:through(salesLatest),salesNewest:salesLatest.sort().at(-1)??null,
    marketingThrough:through(latestOf(groups[1].rows)),affiliateLatest:latestOf(groups[2].rows).sort().at(-1)??null};
}
