import {readFileSync} from 'node:fs';
import {Marketing} from '../phase4/marketing.mjs';
import {orders,orderDetail,bad} from './orders.mjs';
import {settings,saveSettings} from './settings.mjs';
import {salesWorkbook,ordersWorkbook,marketingWorkbook,sendWorkbook} from './exports.mjs';
import {uploadCatalog,catalogBodyLimit} from './catalog-upload.mjs';
import {opsNav} from './pages.mjs';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const exportPath={'/':'sales','/products':'sales','/channels':'sales','/marketing':'marketing'};
function readSnapshot(db,work){
  db.exec('BEGIN');
  try { const result=work(); db.exec('COMMIT'); return result; }
  catch(error){ db.exec('ROLLBACK'); throw error; }
}
async function jsonBody(req,maximum=256*1024) {
  const parts=[];
  let bytes=0;
  if(req.headers['content-type']!=='application/json') throw bad('ใช้ข้อมูล JSON สำหรับการตั้งค่า',415);
  for await(const chunk of req){
    bytes+=chunk.length;
    if(bytes>maximum) throw bad('ข้อมูลการตั้งค่าใหญ่เกินกำหนด',413);
    parts.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(parts)); }
  catch { throw bad('ข้อมูลการตั้งค่าไม่ถูกต้อง'); }
}

function sameOrigin(req) {
  if(req.headers.origin!==(req.origin??'http://'+req.headers.host)||req.headers['x-zadi-settings']!=='1') throw bad('คำขอนี้ต้องมาจากหน้าตั้งค่าในเครื่อง',403);
}

export function installOperationFiles(files){
  for(const kind of ['orders','settings']) files.set('/'+kind,['text/html',read('./'+kind+'.html')]);
  for(const kind of ['operations','export-controls']) files.set('/'+kind+'.mjs',['text/javascript',read('./'+kind+'.mjs')]);
  for(const [path,[type,body]] of files){
    if(type!=='text/html'||['/orders','/settings'].includes(path)||path.startsWith('/prototype/')) continue;
    let html=opsNav(body.toString(),path).replace('</style>',read('./operations.css')+'</style>');
    if(exportPath[path]){
      const options=exportPath[path]==='marketing'?[['marketing','Excel']]:[['sales','Excel แบบเต็ม'],['sales-mini','Excel แบบย่อ']];
      html=html.replace(/<\/h1>/,`</h1><details class="ops-report-exports download-menu"><summary>ดาวน์โหลด <span aria-hidden="true">▾</span></summary><div>`+
        options.map(([kind,label])=>`<a data-export="${kind}" href="/api/exports/${kind==='sales-mini'?'sales.xlsx?version=mini':kind+'.xlsx'}">${label}</a>`).join('')+'</div></details>')
        .replace('</body>','<script type="module" src="/export-controls.mjs"></script></body>');
    }
    files.set(path,[type,html]);
  }
}

export function connectOperations(store,files){
  if((store.currentRules().rules.zortSalesBasis??'legacy-document')!=='legacy-document') throw new Error('Phase 4b requires legacy ZORT document totals');
  installOperationFiles(files);
  return operationsRoute(store,new Marketing(store));
}

export function operationsRoute(store,marketing) {
  const {db}=store;
  return async(req,res,url,json)=>{
    const path=url.pathname;
    try {
      if(req.method==='GET'){
        if(path==='/api/orders') return json(res,200,readSnapshot(db,()=>orders(db,url)));
        if(path.startsWith('/api/orders/')){
          const parts=path.slice(12).split('/').map(part=>decodeURIComponent(part));
          if(parts.length!==3) throw bad('ไม่พบออเดอร์',404);
          return json(res,200,readSnapshot(db,()=>orderDetail(db,...parts)));
        }
        if(path==='/api/settings') return json(res,200,readSnapshot(db,()=>settings(store)));
        if(path==='/api/exports/orders.xlsx') return sendWorkbook(res,readSnapshot(db,()=>ordersWorkbook(db,url)),'orders.xlsx');
        if(path==='/api/exports/marketing.xlsx') return sendWorkbook(res,readSnapshot(db,()=>marketingWorkbook(marketing,url)),'marketing.xlsx');
        if(path==='/api/exports/sales.xlsx'){
          const {book,filename}=readSnapshot(db,()=>salesWorkbook(store,url));
          return sendWorkbook(res,book,filename);
        }
      }
      if(req.method==='POST'&&path==='/api/settings/catalog'){
        sameOrigin(req);
        const payload=await jsonBody(req,catalogBodyLimit);
        return json(res,200,uploadCatalog(store,payload));
      }
      if(req.method==='PUT'&&/^\/api\/settings\/(sku|statuses|mappings|fields|channels)$/.test(path)){
        sameOrigin(req);
        const payload=await jsonBody(req);
        return json(res,200,saveSettings(store,path.split('/').at(-1),payload));
      }
      throw bad('ไม่พบคำสั่งนี้',404);
    } catch(error) {
      const status=error instanceof URIError?400:error.status??500;
      if(status===500) console.error('Operations',error.code??error.name);
      return json(res,status,{error:status===500?'บันทึกหรือโหลดข้อมูลไม่สำเร็จ กรุณาลองอีกครั้ง':error.message});
    }
  };
}
