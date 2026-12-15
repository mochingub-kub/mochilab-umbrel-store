import {readFileSync} from 'node:fs';
import {Uploads,UploadError,limit} from './uploads.mjs';

const assets=new Map([
  ['/data',['text/html','data.html']],
  ['/data-page.mjs',['text/javascript','data-page.mjs']],
  ['/data-view.mjs',['text/javascript','data-view.mjs']]
]);
export function installUploadFiles(localFiles) {
  for (const [route,[type,file]] of assets) localFiles.set(route,[type,readFileSync(new URL(file,import.meta.url))]);
  const overview=localFiles.get('/');
  localFiles.set('/',[overview[0],overview[1].toString()
    .replace('<span role="link" aria-disabled="true">ข้อมูล</span>','<a href="/data">ข้อมูล</a>')
    .replace('<span role="link" aria-disabled="true"><svg class="icon" aria-hidden="true"><use href="#i-data"/></svg>ข้อมูล</span>',
      '<a href="/data"><svg class="icon" aria-hidden="true"><use href="#i-data"/></svg>ข้อมูล</a>')]);
}

export function connectUploads(store,localFiles,{marketing}={}) {
  installUploadFiles(localFiles);
  const uploads=new Uploads(store);
  const route=uploadsRoute(uploads,{marketing});
  if (process.env.ZADI_MANUAL_UPLOAD_TICK!=='1') {
    const timer=setInterval(()=>{
      try { uploads.tick(); } catch (error) { console.error('Upload worker',error.code??error.name); }
    },300);
    timer.unref();
    route.stop=()=>clearInterval(timer);
  }
  return route;
}

export function uploadsRoute(uploads,{advance,marketing}={}) {
  return async(req,res,url,json)=>{
    try {
      if (req.method==='POST'&&(req.headers.origin!==(req.origin??'http://'+req.headers.host)||req.headers['x-zadi-upload']!=='1')) {
        throw new UploadError('คำขอนี้ต้องมาจากหน้าข้อมูลในเครื่อง',403);
      }
      const parts=url.pathname.split('/');
      const id=parts[3];
      if (parts.length===3 && req.method==='GET') {
        const before=url.searchParams.get('before');
        return json(res,200,uploads.history(before===null?undefined:Number(before)));
      }
      if (parts.length===3 && req.method==='POST') {
        if (req.headers['content-type']!=='application/octet-stream') throw new UploadError('ชนิดคำขออัปโหลดไม่ถูกต้อง',415);
        const bytes=await readUploadBody(req),filename=url.searchParams.get('filename');
        const detected=marketing&&url.searchParams.get('detect')==='auto'&&marketing.claims(bytes,filename)
          ?marketing.stage(bytes,filename,{allowUnrecognized:true}):null;
        return json(res,200,detected?{...detected,kind:'marketing'}:uploads.stage(bytes,filename));
      }
      if (parts.length===4 && id==='advance' && req.method==='POST' && advance) {
        await advance();
        return json(res,200,{jobs:uploads.active()});
      }
      if (parts.length===4 && id==='active' && req.method==='GET') return json(res,200,{jobs:uploads.active()});
      if (parts.length===4 && req.method==='GET') return json(res,200,uploads.get(id));
      if (parts.length===5 && req.method==='POST' && parts[4]==='confirm') return json(res,200,uploads.confirm(id));
      if (parts.length===5 && req.method==='POST' && parts[4]==='cancel') return json(res,200,uploads.cancel(id));
      if (parts.length===5 && req.method==='GET' && parts[4]==='original') {
        const {filename,bytes}=uploads.original(id);
        const name=encodeURIComponent(filename.toWellFormed()).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
        res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':bytes.length,
          'Content-Disposition':`attachment; filename="original"; filename*=UTF-8''${name}`,
          'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
        return res.end(bytes);
      }
      throw new UploadError('ไม่พบคำสั่งนี้',404);
    } catch (error) {
      const status=Number.isInteger(error.status)?error.status:500;
      if (status===500) console.error('Upload HTTP',error.code??error.name);
      return json(res,status,{error:status===500?'ทำรายการไม่สำเร็จ กรุณาลองอีกครั้ง':error.message},
        status===413?{'Connection':'close'}:undefined);
    }
  };
}

export async function readUploadBody(req,{maximum=limit,message='ไฟล์ใหญ่เกิน 8 MB กรุณาแยกช่วงวันที่'}={}) {
  const oversized=()=>new UploadError(message,413);
  if (Number(req.headers['content-length'])>maximum) throw oversized();
  const chunks=[];
  let size=0;
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    size+=chunk.length;
    if (size>maximum) throw oversized();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks,size);
}
