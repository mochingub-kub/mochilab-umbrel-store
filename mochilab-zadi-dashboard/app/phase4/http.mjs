import {creatorReport,indexAttribution} from './attribution.mjs';
import {dataCoverage} from './coverage.mjs';
import {shopeeAffiliateReport,tiktokAffiliateSummary,tiktokCreatorList} from './affiliate.mjs';
import {readFileSync} from 'node:fs';
import {Marketing,MarketingError} from './marketing.mjs';
import {campaignCalendar,campaignCatalog,campaignDetail,saveCampaign,archiveCampaign} from './campaigns.mjs';
import {overviewContext,productDetail} from './drilldown.mjs';
import {compareSales} from './compare.mjs';
import {channelsReport,productsReport,salesPeriod,precedingPeriod} from './sales.mjs';
import {nav} from './shell.mjs';
import {readUploadBody} from '../phase3/http.mjs';
import {UploadError} from '../phase3/uploads.mjs';

const pages=['products','channels','marketing'];
const prefix='/api/marketing-imports';
const read=x=>readFileSync(new URL(x,import.meta.url),'utf8');
function readSnapshot(db,operation) {
  db.exec('BEGIN');
  try {
    const result=operation();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
export function installAnalyticsFiles(files) {
  for (const page of pages) files.set('/'+page,['text/html',read('./'+page+'.html')]);
  files.set('/analytics-page.mjs',['text/javascript',read('./analytics-page.mjs')]);
  files.set('/campaign-page.mjs',['text/javascript',read('./campaign-page.mjs')]);
  files.set('/product-page.mjs',['text/javascript',read('./product-page.mjs')]);
  files.set('/compare-page.mjs',['text/javascript',read('./compare-page.mjs')]);
  files.set('/analytics-view.mjs',['text/javascript',read('./view.mjs')]);
  files.set('/phase3/data-view.mjs',['text/javascript',read('../phase3/data-view.mjs')]);
  for (const path of ['/','/data']) {
    const [type,page]=files.get(path);
    files.set(path,[type,nav(page.toString(),path)]);
  }
}

export function connectAnalytics(store,files,marketing=new Marketing(store)) {
  installAnalyticsFiles(files);
  return analyticsRoute(store.db,marketing,store);
}

async function campaignRoute(store,req,url,json,res){
  const db=store.db;
  const prefix='/api/campaigns';
  const tail=url.pathname.slice(prefix.length);
  const match=/^\/([a-f0-9-]{36})(\/archive)?$/.exec(tail);
  if(req.method==='GET'){
    if(!tail) return json(res,200,readSnapshot(db,()=>campaignCalendar(db,url)));
    if(tail==='/catalog') return json(res,200,{items:campaignCatalog(db)});
    if(match&&!match[2]) return json(res,200,readSnapshot(db,()=>campaignDetail(db,match[1])));
  }
  const create=!tail&&req.method==='POST',edit=match&&!match[2]&&req.method==='PUT',
    archive=match&&match[2]&&req.method==='POST';
  if(!(create||edit||archive)) throw new MarketingError('ไม่พบแคมเปญหรือคำสั่งนี้',404);
  if(req.headers.origin!==(req.origin??'http://'+req.headers.host)||req.headers['x-zadi-campaign']!=='1'){
    throw new MarketingError('คำขอนี้ต้องมาจากปฏิทินแคมเปญ',403);
  }
  if(req.headers['content-type']!=='application/json') throw new MarketingError('ใช้ข้อมูล JSON',415);
  const bytes=await readUploadBody(req,{maximum:256*1024,message:'ข้อมูลแคมเปญใหญ่เกินกำหนด'});
  let payload;
  try{payload=JSON.parse(Buffer.from(bytes));}
  catch{throw new MarketingError('ข้อมูลแคมเปญไม่ถูกต้อง');}
  const result=archive?archiveCampaign(store,match[1],payload?.revision):saveCampaign(store,url,match?.[1],payload);
  return json(res,create?201:200,result);
}
export function analyticsRoute(db,marketing,store) {
  return async(req,res,url,json)=>{
    try {
      if(/^\/api\/campaigns(?:$|\/)/.test(url.pathname)) return await campaignRoute(store,req,url,json,res);
      const page=url.pathname.split('/')[2];
      if(req.method==='GET'&&url.pathname==='/api/product-detail') return json(res,200,readSnapshot(db,()=>productDetail(db,url)));
      if(req.method==='GET'&&url.pathname==='/api/overview-context') return json(res,200,readSnapshot(db,()=>overviewContext(db,url)));
      if(url.pathname==='/api/compare'&&req.method==='GET') return json(res,200,readSnapshot(db,()=>compareSales(db,url)));
      if(url.pathname==='/api/tiktok-creators'&&req.method==='GET'){
        indexAttribution(db);
        return json(res,200,readSnapshot(db,()=>{
          const report=creatorReport(db,url);
          return {...report,affiliate:tiktokAffiliateSummary(db,report.period),creatorList:tiktokCreatorList(db,report.period)};
        }));
      }
      if(url.pathname==='/api/data-coverage'&&req.method==='GET'){
        indexAttribution(db);
        return json(res,200,readSnapshot(db,()=>dataCoverage(db)));
      }
      if(url.pathname==='/api/shopee-affiliates'&&req.method==='GET'){
        return json(res,200,readSnapshot(db,()=>shopeeAffiliateReport(db,salesPeriod(db,url))));
      }
      if (pages.includes(page)&&url.pathname==='/api/'+page&&req.method==='GET') {
        const data=readSnapshot(db,()=>{
          if(page!=='marketing') return (page==='products'?productsReport:channelsReport)(db,salesPeriod(db,url));
          const current=marketing.report(url),priorUrl=new URL(url);
          const {from,to}=current.period;
          const monthEnd=new Date(Date.parse(to)+86400000).getUTCDate()===1;
          const calendarComparison=from.endsWith('-01')&&from.slice(0,7)===to.slice(0,7)&&
            (monthEnd||url.searchParams.get('compare')==='calendar-month');
          const previous=precedingPeriod(current.period);
          if (calendarComparison) previous.from=previous.to.slice(0,7)+'-01';
          priorUrl.search=new URLSearchParams(previous);
          let old;
          try { old=marketing.report(priorUrl); }
          catch(error) { if(!(error instanceof MarketingError)) throw error; }
          const comparable=old&&(!calendarComparison||monthEnd)&&current.coverage.missingDays===0&&old.coverage.missingDays===0&&
            current.ordersBasis===old.ordersBasis&&current.gmvBasis===old.gmvBasis;
          return {...current,monthly:marketing.monthly(current.period.platform),
            ...(current.period.platform==='Shopee'?{daily:marketing.shopeeDaily(current.period)}:{}),
            previous,calendarComparison,comparison:comparable?old.summary:null,
            previousSummary:old?.summary??null,previousCoveredDays:old?.coverage.coveredDays??null,
            previousRequestedDays:old?.coverage.requestedDays??null};
        });
        return json(res,200,data);
      }
      if (!(url.pathname===prefix||url.pathname.startsWith(prefix+'/'))) throw new MarketingError('ไม่พบคำสั่งนี้',404);
      if (req.method==='POST'&&(req.headers.origin!==(req.origin??'http://'+req.headers.host)||req.headers['x-zadi-upload']!=='1')) {
        throw new MarketingError('คำขอนี้ต้องมาจากหน้าข้อมูลในเครื่อง',403);
      }
      const tail=url.pathname.slice(prefix.length);
      if (!tail&&req.method==='GET') return json(res,200,{jobs:marketing.history()});
      if (!tail&&req.method==='POST') {
        if (req.headers['content-type']!=='application/octet-stream') throw new MarketingError('ชนิดคำขออัปโหลดไม่ถูกต้อง',415);
        const bytes=await readUploadBody(req);
        return json(res,200,marketing.stage(bytes,url.searchParams.get('filename')));
      }
      const [,id,action,extra]=tail.split('/');
      if (!id||extra!==undefined) throw new MarketingError('ไม่พบคำสั่งนี้',404);
      if (!action&&req.method==='GET') return json(res,200,marketing.get(id));
      if (action==='confirm'&&req.method==='POST') return json(res,200,marketing.confirm(id));
      if (action==='original'&&req.method==='GET') {
        const {filename,bytes}=marketing.original(id);
        const name=encodeURIComponent(filename.toWellFormed()).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
        res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':bytes.length,
          'Content-Disposition':`attachment; filename="original.xlsx"; filename*=UTF-8''${name}`,
          'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
        return res.end(bytes);
      }
      throw new MarketingError('ไม่พบคำสั่งนี้',404);
    } catch (error) {
      const status=error instanceof MarketingError||error instanceof UploadError?error.status:
        Number.isInteger(error.status)?error.status:500;
      if (status===500) console.error('Analytics',error.code??error.name);
      return json(res,status,{error:status===500?'โหลดรายงานไม่สำเร็จ กรุณาลองอีกครั้ง':error.message},
        status===413?{'Connection':'close'}:undefined);
    }
  };
}
