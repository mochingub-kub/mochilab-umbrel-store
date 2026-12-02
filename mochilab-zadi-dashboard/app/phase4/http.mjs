import {readFileSync} from 'node:fs';
import {Marketing,MarketingError} from './marketing.mjs';
import {channelsReport,productsReport,salesPeriod,precedingPeriod} from './sales.mjs';
import {nav} from './shell.mjs';
import {readUploadBody} from '../phase3/http.mjs';
import {UploadError} from '../phase3/uploads.mjs';

const pages=['products','channels','marketing'];
const prefix='/api/marketing-imports';
const importBox=`<section class="panel" id="marketing-import" style="margin-top:16px">
  <h2>ข้อมูลการตลาด</h2>
  <form class="phone-hide" style="margin:8px 0 12px"><label class="upload-button">เลือกไฟล์ Analytics
  <input type="file" accept=".xlsx" aria-label="เลือกไฟล์การตลาด"></label>
  <p class="meta">TikTok Product Analytics หรือ Shopee Shop Stats · .xlsx สูงสุด 8 MB</p></form>
  <p role="status"></p><div id="marketing-preview" class="phone-hide"></div>
  <details><summary>ประวัตินำเข้าการตลาด</summary><div id="marketing-history"></div></details>
  </section>`;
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
  files.set('/analytics-view.mjs',['text/javascript',read('./view.mjs')]);
  files.set('/phase3/data-view.mjs',['text/javascript',read('../phase3/data-view.mjs')]);
  files.set('/marketing-import.mjs',['text/javascript',read('./marketing-import.mjs')]);
  for (const path of ['/','/data']) {
    const [type,page]=files.get(path);
    let html=nav(page.toString(),path);
    if (path==='/data') {
      html=html.replace('</main>',importBox+'</main>')
        .replace('</body>','<script type="module" src="/marketing-import.mjs"></script></body>');
    }
    files.set(path,[type,html]);
  }
}

export function connectAnalytics(store,files) {
  installAnalyticsFiles(files);
  return analyticsRoute(store.db,new Marketing(store));
}

export function analyticsRoute(db,marketing) {
  return async(req,res,url,json)=>{
    try {
      const page=url.pathname.split('/')[2];
      if (pages.includes(page)&&url.pathname==='/api/'+page&&req.method==='GET') {
        const data=readSnapshot(db,()=>{
          if(page!=='marketing') return (page==='products'?productsReport:channelsReport)(db,salesPeriod(db,url));
          const current=marketing.report(url),priorUrl=new URL(url);
          const previous=precedingPeriod(current.period);
          priorUrl.search=new URLSearchParams(previous);
          let old;
          try { old=marketing.report(priorUrl); }
          catch(error) { if(!(error instanceof MarketingError)) throw error; }
          const comparable=old&&current.coverage.missingDays===0&&old.coverage.missingDays===0&&
            current.ordersBasis===old.ordersBasis&&current.gmvBasis===old.gmvBasis;
          return {...current,previous,comparison:comparable?old.summary:null,previousCoveredDays:old?.coverage.coveredDays??null};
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
