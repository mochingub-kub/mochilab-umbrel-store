import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {sharedFiles} from '../polish/shell.mjs';
import {aliases} from '../polish/routes.mjs';
import {buildPageAssets} from '../polish/page-assets.mjs';
import {Store} from '../phase1/store.mjs';
import {overview,lengthOf,rangeSummary} from '../phase1/report.mjs';
import {connectUploads} from '../phase3/http.mjs';
import {connectAnalytics} from '../phase4/http.mjs';
import {Marketing} from '../phase4/marketing.mjs';
import {connectOperations} from '../phase4b/http.mjs';
import {parseChannel,includesChannel} from '../phase1/channel-scope.mjs';
import {aggregate} from '../review-20261112/test-source/lib/engine.mjs';
import {resolveAuthConfig,createAccessVerifier} from './access.mjs';
import {scheduleNightlyBackup} from './backup.mjs';
import {createSalesSummaryRoute} from './sales-summary.mjs';

const isoDate=date=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&date>='1900-01-01'&&date<='9999-12-31'&&
  Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;

function reply(res,status,type,body,headers={}) {
  res.writeHead(status,{
    'Content-Type':type+'; charset=utf-8',
    'Cache-Control':'private, no-store',
    'X-Content-Type-Options':'nosniff',
    ...headers
  });
  res.end(body);
}
const json=(res,status,data,headers)=>reply(res,status,'application/json',JSON.stringify(data),headers);

export function startProductionServer(env=process.env) {
  process.umask(0o077);
  const authConfig=resolveAuthConfig(env);
  const authorized=createAccessVerifier(authConfig);
  const dbPath=resolve(env.ZADI_DB_PATH??'production-data/zadi.sqlite');
  const port=Number(env.ZADI_PORT??8787);
  const bindHost=authConfig.bind;
  const rehearsal=env.ZADI_REHEARSAL==='1'&&env.NODE_ENV!=='production';

  const store=new Store(dbPath,undefined,{readonly:false});
  const {db}=store;
  const localFiles=new Map([
    ['/',['text/html',readFileSync(new URL('../phase1/overview.html',import.meta.url))]],
    ['/overview.js',['text/javascript',readFileSync(new URL('../phase1/overview.js',import.meta.url))]]
  ]);
  const marketing=new Marketing(store);
  const uploadRoute=connectUploads(store,localFiles,{marketing});
  const salesSummaryRoute=createSalesSummaryRoute(db,resolve(dirname(dbPath),'sales-summary-token.sha256'));
  const analyticsRoute=connectAnalytics(store,localFiles,marketing);
  const operationsRoute=connectOperations(store,localFiles);
  for(const [path,file] of sharedFiles) localFiles.set(path,file);
  const {documents,versioned}=buildPageAssets(localFiles);

  const latestDay=db.prepare('SELECT MAX(day) AS day FROM sales_day_channel');
  const stopBackup=env.ZADI_BACKUP_DIR
    ?scheduleNightlyBackup(dbPath,env.ZADI_BACKUP_DIR,{keepDays:Number(env.ZADI_BACKUP_RETENTION_DAYS??30)})
    :()=>{};

  const server=createServer(async(req,res)=>{
    res.setHeader('CDN-Cache-Control','no-store');
    res.setHeader('Cloudflare-CDN-Cache-Control','no-store');
    try {
      if(req.url==='/api/summary/sales') return salesSummaryRoute(req,res,json);
      if(!await authorized(req)) return json(res,403,{error:'Owner authorization required'});
      const proto=req.headers['x-forwarded-proto']==='https'||(authConfig.mode==='access'&&!authConfig.testJwksUrl)?'https':'http';
      const host=req.headers.host??authConfig.appHost;
      req.origin=`${proto}://${host}`;
      const url=new URL(req.url,req.origin);

      if(/^\/api\/(?:orders|settings|exports)(?:$|\/)/.test(url.pathname)) return operationsRoute(req,res,url,json);
      if(url.pathname==='/api/uploads'||url.pathname.startsWith('/api/uploads/')) return uploadRoute(req,res,url,json);
      if(/^\/api\/(?:products$|product-detail$|overview-context$|channels$|compare$|tiktok-creators$|shopee-affiliates$|data-coverage$|campaigns(?:$|\/)|marketing$|marketing-imports(?:$|\/))/.test(url.pathname)) return analyticsRoute(req,res,url,json);
      if(req.method!=='GET') return json(res,405,{error:'GET required'});

      if(versioned.has(url.pathname)) {
        const [type,content]=versioned.get(url.pathname);
        return reply(res,200,type,content,{'Cache-Control':'private, max-age=31536000, immutable'});
      }
      if(aliases.has(url.pathname)) return reply(res,308,'text/plain','',{Location:aliases.get(url.pathname)+url.search});
      if(documents.has(url.pathname)) return reply(res,200,'text/html',documents.get(url.pathname),{
        'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; img-src 'self' data:; manifest-src 'self'; frame-ancestors 'none'"
      });
      if(localFiles.has(url.pathname)) {
        const [type,content]=localFiles.get(url.pathname);
        return reply(res,200,type,content);
      }

      if(rehearsal&&url.pathname==='/api/rehearsal/sales') {
        const from=url.searchParams.get('from'),to=url.searchParams.get('to'),channel=parseChannel(url.searchParams.get('channel'));
        if(!isoDate(from)||!isoDate(to)||from>to||lengthOf(from,to)>366||!channel) {
          return json(res,400,{error:'Choose valid ISO dates and channel'});
        }
        const data=rangeSummary(db,from,to,channel);
        const facts=store.facts(from,to).filter(row=>includesChannel(channel,row.channel));
        const {summary,qa,baskets,channels:byChannel,products,stock}=aggregate(facts);
        return json(res,200,{data,legacy:{summary,qa,baskets,channels:byChannel,products,stock}});
      }

      if(url.pathname!=='/api/overview') return json(res,404,{error:'Route not found'});
      db.exec('BEGIN');
      try {
        const defaultTo=url.searchParams.has('to')?null:(latestDay.get().day??new Date().toISOString().slice(0,10));
        const to=url.searchParams.get('to')??defaultTo;
        let from=url.searchParams.get('from');
        if(from===null&&isoDate(to)) {
          const start=new Date(to);
          start.setUTCDate(start.getUTCDate()-30);
          from=start.toISOString().slice(0,10);
        }
        const channel=parseChannel(url.searchParams.get('channel'));
        const compare=url.searchParams.get('compare')??'previous';
        if(!isoDate(from)||!isoDate(to)||from>to||lengthOf(from,to)>31||
            !channel||!['previous','none'].includes(compare)) {
          db.exec('ROLLBACK');
          return json(res,400,{error:'Choose ISO dates for a period of 1–31 days, a valid channel, and valid comparison'});
        }
        let scan;
        const data=overview(db,from,to,channel,compare,rows=>{scan=rows;});
        db.exec('COMMIT');
        const rows=Object.values(scan).reduce((total,n)=>total+n,defaultTo===null?0:1);
        return json(res,200,data,{'X-Local-Rollup-Rows':String(rows)});
      } catch(error) {
        if(db.isTransaction) db.exec('ROLLBACK');
        console.error('Overview error',error.name,error.code);
        return json(res,500,{error:'Overview could not be generated'});
      }
    } catch(error) {
      console.error('Server error',error.name,error.code);
      if(!res.headersSent) json(res,500,{error:'Server error'});
    }
  });

  server.listen(port,bindHost,()=>{
    console.log(`ZADI production server on http://${bindHost}:${server.address().port} (auth=${authConfig.mode})`);
  });
  return {
    server,
    store,
    authConfig,
    close:()=>{
      stopBackup();
      uploadRoute.stop?.();
      return new Promise(resolveClose=>{
        server.close(()=>{store.db.close();resolveClose();});
        server.closeAllConnections?.();
      });
    }
  };
}

if(import.meta.url==='file://'+process.argv[1]) {
  startProductionServer();
}
