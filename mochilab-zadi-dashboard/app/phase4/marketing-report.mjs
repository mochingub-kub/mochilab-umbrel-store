import {allRows,firstRow} from '../phase1/read-query.mjs';
import {insightsPeriod,aggregateInsights} from '../review-20261112/test-source/lib/insights-engine.mjs';

export class MarketingError extends Error {
  constructor(message,status=400) { super(message); this.status=status; }
}
export function* marketingReads(url,{includeSourceReports=false}={}) {
  const platform=url.searchParams.get('platform')??'TikTok';
  const latest=yield firstRow('SELECT date_from AS fromDate,date_to AS toDate FROM marketing_periods WHERE platform=? ORDER BY date_to DESC LIMIT 1',platform);
  let period;
  try { period=insightsPeriod(url,latest); } catch (error) { throw new MarketingError(error.message); }
  const sql=`SELECT p.date_from,p.date_to,i.report,i.filename,i.basis,i.created FROM marketing_periods p JOIN marketing_imports i USING(id)
    WHERE p.platform=? AND p.date_from<=? AND p.date_to>=? ORDER BY p.date_from`;
  const overlaps=yield allRows(sql,platform,period.to,period.from);
  const contained=overlaps.filter(r=>r.date_from>=period.from&&r.date_to<=period.to);
  const reports=contained.map(row=>JSON.parse(row.report));
  if (reports.reduce((total,r)=>total+r.products.length,0)>20000) throw new MarketingError('ข้อมูลสินค้าช่วงนี้มากเกินขอบเขต กรุณาเลือกช่วงวันที่สั้นลง');
  if (new Set(reports.map(r=>r.basis)).size>1) throw new MarketingError('ช่วงที่เลือกมีรายงานต่างชุดสถานะ กรุณาเลือกช่วงที่ใช้ชุดสถานะเดียวกัน');
  const report=aggregateInsights(reports,period);
  const partial=overlaps.filter(row=>!contained.includes(row));
  if (partial.length) report.warnings.push('มีไฟล์รวมช่วงวันที่ที่เลือกได้ไม่ครบ จึงไม่นำบางส่วนมาประมาณ: '+partial.map(r=>r.date_from+' ถึง '+r.date_to).join(', '));
  if (report.coverage.missingDays>0) report.warnings.push('ยังไม่มีข้อมูล '+report.coverage.missingDays+' วันในช่วงที่เลือก วันที่ขาดไม่ถือว่ามียอดเป็นศูนย์');
  if (reports.length>1) report.warnings.push('ออเดอร์/ผู้ซื้อรวมตามช่วงไฟล์ ผู้ซื้อคนเดิมอาจซ้ำข้ามวันหรือข้ามไฟล์');
  report.sources=contained.map(row=>({filename:row.filename,from:row.date_from,to:row.date_to,
    ...(includeSourceReports?{fileName:row.filename,basis:row.basis,created:row.created}:{})}));
  if(includeSourceReports) report.sourceReports=reports;
  report.availablePeriods=(yield allRows('SELECT date_from,date_to FROM marketing_periods WHERE platform=? ORDER BY date_from DESC',platform))
    .map(row=>({from:row.date_from,to:row.date_to}));
  return report;
}

export function* monthlyMarketingReads(platform) {
  const rows=yield allRows(`SELECT p.date_from,p.date_to,i.basis,
    json_extract(i.report,'$.summary') AS summary
    FROM marketing_periods p JOIN marketing_imports i USING(id)
    WHERE p.platform=? AND substr(p.date_from,1,7)=substr(p.date_to,1,7)
    ORDER BY p.date_from`,platform);
  const months=new Map();
  for(const row of rows){
    const month=row.date_from.slice(0,7);
    if(!months.has(month)) months.set(month,[]);
    months.get(month).push(row);
  }
  return [...months].map(([month,files])=>{
    const periods=files.map(row=>({from:row.date_from,to:row.date_to}));
    const summaries=files.map(row=>JSON.parse(row.summary));
    const sameBasis=files.every(row=>row.basis===files[0].basis);
    const totals=Object.fromEntries(['visitors','impressions','clicks','orders'].map(key=>[key,
      sameBasis&&summaries.every(summary=>Number.isFinite(summary?.[key]))?
        summaries.reduce((sum,summary)=>sum+summary[key],0):null
    ]));
    const days=periods.reduce((sum,{from,to})=>sum+(Date.parse(to)-Date.parse(from))/86400000+1,0);
    const end=new Date(month+'-01T00:00:00Z');
    end.setUTCMonth(end.getUTCMonth()+1,0);
    return {month,periods,partial:days<end.getUTCDate(),...totals};
  });
}
