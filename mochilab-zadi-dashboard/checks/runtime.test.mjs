import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {existsSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {createServer, get} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';

const runtime = process.env.ZADI_RUNTIME ?? new URL('../app', import.meta.url).pathname;
const load = file => import(new URL(file, 'file://' + runtime.replace(/\/$/, '') + '/'));
const {Store} = await load('phase1/store.mjs');
const {startUmbrelServer} = await load('deploy-umbrel/start.mjs');
const {runOnlineBackup} = await load('deploy-umbrel/backup.mjs');
const {generateKeyPair, exportJWK, SignJWT} = await load('node_modules/jose/dist/webapi/index.js');
const wait = server => new Promise((resolve, reject) => {
  if (server.listening) return resolve();
  server.once('listening', resolve).once('error', reject);
});
const base = {NODE_ENV: 'production', ZADI_PORT: '0', ZADI_BIND: '127.0.0.1'};
const origin = server => 'http://127.0.0.1:' + server.address().port;

test('production setup fails closed without creating an empty database', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'zadi-setup-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const db = join(dir, 'zadi.sqlite');
  const settings = {
    ZADI_ACCESS_ISSUER: 'https://unit-test.cloudflareaccess.com',
    ZADI_ACCESS_AUDIENCE: 'zadi-test', ZADI_OWNER_EMAIL: 'owner@example.test',
    ZADI_APP_HOST: '127.0.0.1',
  };
  for (const env of [base, {...base, ...settings}, {...base, ZADI_INSECURE_LOCAL_TEST_BYPASS: '1'}]) {
    const instance = startUmbrelServer({...env, ZADI_DB_PATH: db});
    try {
      await wait(instance.server);
      for (const path of ['/', '/api/overview', '/api/uploads', '/api/settings']) {
        const response = await fetch(origin(instance.server) + path);
        assert.equal(response.status, 403, path);
        await response.text();
      }
      assert.equal(existsSync(db), false);
    } finally {
      await instance.close();
    }
  }
});

test('signed requests reach all pages and APIs through the packaged runtime', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'zadi-image-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const db = join(dir, 'zadi.sqlite');
  if (process.env.ZADI_TEST_SNAPSHOT) {
    const {copyFileSync} = await import('node:fs');
    copyFileSync(process.env.ZADI_TEST_SNAPSHOT, db);
  } else {
    new Store(db).db.close();
  }
  const {publicKey, privateKey} = await generateKeyPair('RS256');
  const wrongKey = (await generateKeyPair('RS256')).privateKey;
  const key = await exportJWK(publicKey);
  const jwks = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({keys: [{...key, kid: 'local-key', alg: 'RS256'}]}));
  });
  jwks.listen(0, '127.0.0.1');
  await wait(jwks);
  t.after(() => { jwks.closeAllConnections(); jwks.close(); });

  const iss = 'https://unit-test.cloudflareaccess.com';
  const aud = 'zadi-test';
  const email = 'owner@example.test';
  const app = startUmbrelServer({
    ...base, NODE_ENV: 'test', ZADI_DB_PATH: db, ZADI_ACCESS_ISSUER: iss,
    ZADI_ACCESS_AUDIENCE: aud, ZADI_OWNER_EMAIL: email, ZADI_APP_HOST: 'zadi.example.test',
    ZADI_TEST_JWKS_URL: origin(jwks) + '/cdn-cgi/access/certs',
  });
  t.after(() => app.close());
  await wait(app.server);
  const token = ({claim = email, type = 'app', issuer = iss, audience = aud,
    expires = '5m', key = privateKey} = {}) =>
    new SignJWT({email: claim, type}).setProtectedHeader({alg: 'RS256', kid: 'local-key'})
      .setIssuer(issuer).setAudience(audience).setExpirationTime(expires).sign(key);
  const owner = await token();
  const call = (path, value, host = 'zadi.example.test') =>
    new Promise((resolve, reject) => {
      const headers = {host, ...(value ? {'cf-access-jwt-assertion': value} : {})};
      get(origin(app.server) + path, {headers}, async response => {
        try {
          const chunks = [];
          for await (const chunk of response) chunks.push(chunk);
          resolve(new Response(Buffer.concat(chunks), {status: response.statusCode,headers:response.headers}));
        } catch (error) { reject(error); }
      }).on('error', reject);
    });
  for (const bad of [
    undefined, 'not-a-jwt', await token({claim: 'wrong@example.test'}),
    await token({expires: '-1h'}), await token({key: wrongKey}),
    await token({issuer: 'https://other.cloudflareaccess.com'}), await token({audience: 'other'}),
    await token({type: 'service'}),
  ]) {
    const response = await call('/api/overview', bad);
    assert.equal(response.status, 403);
    await response.text();
  }
  assert.equal((await call('/api/overview', owner, 'localhost')).status, 403);
  assert.equal((await call('/api/summary/sales', owner)).status, 401);
  assert.equal((await call('/api/campaigns')).status,403);
  assert.equal((await call('/api/product-detail?sku=ITEM-01')).status,403);
  assert.equal((await call('/api/overview-context')).status,403);
  assert.equal((await call('/api/overview-context',owner)).headers.get('cache-control'),'private, no-store');

  for (const path of ['/', '/insights/products', '/insights/channels', '/growth/analytics', '/manage/data',
    '/insights/orders', '/manage/settings', '/compare', '/growth/campaigns',
    '/overview.js', '/analytics-view.mjs', '/data-page.mjs', '/operations.mjs',
    '/polish/controls.mjs', '/api/compare', '/api/campaigns', '/api/settings', '/api/uploads', '/api/exports/orders.xlsx?from=2026-11-01&to=2026-11-29']) {
    const response = await call(path, owner);
    assert.equal(response.status, 200, path);
    await response.arrayBuffer();
  }
  for(const [old,next] of Object.entries({products:'/insights/products',channels:'/insights/channels',orders:'/insights/orders',
    marketing:'/growth/analytics',data:'/manage/data',settings:'/manage/settings'})){
    const query='?from=2026-11-01&to=2026-11-29&tab=monthly&platform=Shopee';
    const redirect=await call('/'+old+query,owner);
    assert.equal(redirect.status,308);
    assert.equal(redirect.headers.get('location'),next+query);
    assert.equal((await call('/'+old+query)).status,403);
  }
  const html=await call('/',owner);
  assert.equal(html.headers.get('cache-control'),'private, no-store');
  const document=await html.text();
  assert.equal((document.match(/<template data-zadi-page=/g)??[]).length,9);
  const css=document.match(/data-page-style href="([^"]+)"/)[1];
  const router=document.match(/src="([^"]+\/router\.mjs)"/)[1];
  const manifest=document.match(/href="([^"]+\/site\.webmanifest)"/)[1];
  for(const url of [css,router,manifest]){
    assert.match(url,/^\/assets\/[a-f0-9]{16}\//);
    assert.equal((await call(url)).status,403);
    const asset=await call(url,owner);
    assert.equal(asset.headers.get('cache-control'),'private, max-age=31536000, immutable');
    assert.equal(asset.headers.get('cloudflare-cdn-cache-control'),'no-store');
    await asset.arrayBuffer();
  }
  const api=await call('/api/overview',owner);
  assert.equal(api.headers.get('cache-control'),'private, no-store');
  assert.equal(api.headers.get('cdn-cache-control'),'no-store');
  const overview=await api.json();
  assert.equal(overview.daily.reduce((sum,row)=>sum+row.orders,0),overview.kpis.current.orders);
  for(const [page,query] of [['overview','from=2026-11-01&to=2026-11-29'],
    ['channels','from=2026-04-01&to=2026-11-29']]){
    const response=await call('/api/'+page+'?'+query,owner);
    assert.equal(response.status,200);
    const report=await response.json();
    const rows=report.daily??report.trend.rows;
    assert.equal(rows.reduce((sum,row)=>sum+row.previousOrders,0),(report.kpis?.previous??report.comparison).orders);
    for(const row of rows) for(const key of ['salesCents','orders']){
      assert.equal(Object.values(row.byChannel).reduce((sum,channel)=>sum+channel[key],0),row[key]??0);
    }
  }
  if (process.env.ZADI_TEST_SNAPSHOT) {
    const response = await call('/api/overview?from=2026-11-01&to=2026-11-29', owner);
    const november=await response.json();
    assert.deepEqual(november.kpis.current,{salesCents:16613475,units:668,orders:155,aovCents:97466});
    const eve=await (await call('/api/overview?from=2026-11-01&to=2026-11-29&channel=EVE%20AND%20BOY',owner)).json();
    assert.equal(eve.unitsPerOrder,null);
    assert.equal(november.unitsPerOrder,(668-eve.kpis.current.units)/155);
  }
  const backup = runOnlineBackup(db, join(dir, 'backups'));
  assert.ok(backup.size > 0);
});

const xlsx = await load('node_modules/xlsx/xlsx.mjs');

function workbook(sheets) {
  const file=xlsx.utils.book_new();
  for (const [title, rows] of Object.entries(sheets)) {
    xlsx.utils.book_append_sheet(file,xlsx.utils.aoa_to_sheet(rows),title);
  }
  return xlsx.write(file,{type:'buffer',bookType:'xlsx'});
}

function tiktok(range, gmv=80) {
  const groups=['Seller LIVE','Seller video','Affiliate','Seller Product card'];
  const metrics=['Attributed GMV','Attributed orders','Est. customers','Product impressions','Product clicks'];
  return workbook({'Product Analytics':[
    [range],['','',...Array(6).fill('All'),...groups.flatMap(group=>Array(5).fill(group))],
    ['Product ID','Product Name','GMV','Orders','Items sold','Est. customers','Product impressions','Product clicks',
      ...groups.flatMap(()=>metrics)],
    ['DEMO-PRODUCT','สินค้า Y',gmv,5,6,5,20,10,gmv,5,5,10,8,0,0,0,4,1,0,0,0,4,1,0,0,0,2,0]
  ]});
}

function shopee(range,{daily=[],totals=[5,31,10]}={}) {
  const metric=['ที่มาของการเข้าชม','ยอดขาย (THB)','คำสั่งซื้อทั้งหมด','จำนวนผู้ซื้อ','การเข้าชม Live','จำนวนคลิก','อัตราการคลิก'];
  return workbook({
    'ชำระเงินแล้ว':[
      ['วันที่','ยอดขายทั้งหมด (THB)','คำสั่งซื้อทั้งหมด','# ของผู้ซื้อ','จำนวนผู้เยี่ยมชม','จำนวนคลิก','คำสั่งซื้อที่ยกเลิก','ยอดขายที่ยกเลิก'],
      [range,80,totals[0],4,totals[1],totals[2],0,0],
      ...(daily.length?[[],['วันที่','คำสั่งซื้อทั้งหมด','จำนวนผู้เยี่ยมชม','จำนวนคลิก'],...daily]:[])
    ],
    'แหล่งที่มา':[
      ['ประเภทคำสั่งซื้อ'],['ชำระเงินแล้ว'],
      ...['Live ของร้านค้า','วิดีโอของร้านค้า','พาร์ทเนอร์','หน้ารายละเอียดสินค้า']
        .flatMap((name,index)=>[metric,[name,index===0?80:0,index===0?5:0,0,2,index===0?8:0,index===0?'400%':'0%']])
    ]
  });
}

async function importApp(t) {
  const dir=mkdtempSync(join(tmpdir(),'zadi-import-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const db=join(dir,'zadi.sqlite');
  new Store(db).db.close();
  const app=startUmbrelServer({...base,NODE_ENV:'test',ZADI_INSECURE_LOCAL_TEST_BYPASS:'1',ZADI_DB_PATH:db});
  await wait(app.server);
  t.after(()=>app.close());
  const local=origin(app.server);
  const request=async (path,{method='GET',body}={})=>{
    const response=await fetch(local+path,{method,body,headers:{
      ...(method==='POST'?{'origin':local,'x-zadi-upload':'1'}:{}),
      ...(body?{'content-type':'application/octet-stream'}:{})
    }});
    return {status:response.status,data:await response.json()};
  };
  const stage=(name,body)=>request('/api/uploads?'+new URLSearchParams({filename:name,detect:'auto'}),{method:'POST',body});
  const confirm=id=>request('/api/marketing-imports/'+id+'/confirm',{method:'POST'});
  return {request,stage,confirm};
}

test('one upload endpoint stages marketing workbooks and ordinary sales in their own histories', async t=>{
  const {request,stage,confirm}=await importApp(t);
  for (const [platform,bytes] of [
    ['TikTok',tiktok('01/11/2026 – 30/11/2026')],
    ['Shopee',shopee('01-11-2026-30-11-2026')]
  ]) {
    const filename=platform+'-marketing.xlsx';
    const a=await stage(filename,bytes);
    assert.equal(a.status,200);
    assert.equal(a.data.kind,'marketing');
    assert.equal(a.data.job.platform,platform);
    assert.equal(a.data.job.status,'preview');
    assert.equal(a.data.job.active,false);
    const b=await confirm(a.data.job.id);
    assert.equal(b.status,200);
    assert.equal(b.data.active,true);
    const duplicate=await stage(filename,bytes);
    assert.equal(duplicate.data.duplicate,true);
    assert.equal(duplicate.data.job.id,a.data.job.id);
  }

  const sales=Buffer.from('Order ID,Order Status,Seller SKU,Quantity,SKU Subtotal After Discount,SKU Platform Discount,Created Time,Product Name\nDEMO-1,Completed,DEMO,40,80,0,2026-11-04,Example\n');
  const csv=await stage('sales.csv',sales);
  assert.equal(csv.status,200);
  assert.equal(csv.data.job.source,'tiktok');
  const sheet=workbook({'Sales':[[
    'Order ID','Order Status','Seller SKU','Quantity','SKU Subtotal After Discount','SKU Platform Discount','Created Time','Product Name'
  ],['DEMO-2','Completed','DEMO',1,80,0,'2026-11-05','Example']]});
  const spreadsheet=await stage('sales.xlsx',sheet);
  assert.equal(spreadsheet.status,200);
  assert.equal(spreadsheet.data.kind,undefined);
  assert.equal(spreadsheet.data.job.source,'tiktok');
  assert.equal(spreadsheet.data.job.status,'ready');

  const malformed=await stage('marketing-error.xlsx',workbook({'Analytics':[['Product ID','Product Name','GMV']]}));
  assert.equal(malformed.status,400);
  assert.match(malformed.data.error,/TikTok/);
  const salesHistory=(await request('/api/uploads')).data.jobs;
  const marketingHistory=(await request('/api/marketing-imports')).data.jobs;
  assert.equal(salesHistory.length,2);
  assert.equal(marketingHistory.length,2);
});

test('Marketing compares calendar months, returns partial baselines, and keeps custom rolling ranges', async t=>{
  const {request,stage,confirm}=await importApp(t);
  for (const [month,range,value] of [
    ['oct','01/10/2026 – 25/10/2026',20],
    ['nov','01/11/2026 – 30/11/2026',80],
    ['dec','01/12/2026 – 31/12/2026',90],
    ['jan','01/01/2027 – 02/01/2027',10]
  ]) {
    const {data}=await stage(month+'.xlsx',tiktok(range,value));
    assert.equal((await confirm(data.job.id)).status,200);
  }

  const get=async (from,to,compare)=>{
    const query=new URLSearchParams({platform:'TikTok',from,to,...(compare?{compare}:{})});
    const response=await request('/api/marketing?'+query);
    assert.equal(response.status,200);
    return response.data;
  };
  const november=await get('2026-11-01','2026-11-30');
  assert.deepEqual(november.previous,{platform:'TikTok',from:'2026-10-01',to:'2026-10-31'});
  assert.equal(november.calendarComparison,true);
  assert.equal(november.previousCoveredDays,25);
  assert.equal(november.previousRequestedDays,31);
  assert.equal(november.previousSummary.gmvCents,2000);
  assert.equal(november.comparison,null);

  const december=await get('2026-12-01','2026-12-31');
  assert.equal(december.comparison.gmvCents,8000);
  const monthToDate=await get('2027-01-01','2027-01-02','calendar-month');
  assert.equal(monthToDate.coverage.missingDays,0);
  assert.equal(monthToDate.previous.from,'2026-12-01');
  assert.equal(monthToDate.previousSummary.gmvCents,9000);
  assert.equal(monthToDate.comparison,null);
  const custom=await get('2026-12-01','2026-12-02');
  assert.equal(custom.calendarComparison,false);
  assert.equal(custom.previous.from,'2026-11-29');
});


test('comparison keeps independent windows, missing days and full-coverage growth distinct', async t=>{
  const {request}=await importApp(t);
  const {compareSales}=await load('phase4/compare.mjs');
  const dir=mkdtempSync(join(tmpdir(),'zadi-compare-'));
  const store=new Store(join(dir,'report.sqlite'));
  t.after(()=>{store.db.close();rmSync(dir,{recursive:true,force:true});});
  const add=store.db.prepare(`INSERT INTO sales_day_channel(day,channel,sales,orders,units,reported,gross,cancelled,commercial,issues,returns,unknown_sku,missing_zort,baskets,qa)
    VALUES(?,'Shopee',?,?,?,1,1,0,1,0,0,0,0,?, '{}')`);
  const basket=JSON.stringify([[0,0],[0,0],[0,0],[0,0],[0,0]]);
  for(const row of [['2026-10-01',1000,1,2],['2026-10-02',0,0,0],['2026-11-02',3000,1,1],['2026-11-03',1000,1,2]])
    add.run(...row,basket);
  const run=(aTo='2026-10-02',bTo='2026-11-03')=>compareSales(store.db,new URL(
    `http://test/api/compare?aFrom=2026-10-01&aTo=${aTo}&bFrom=2026-11-02&bTo=${bTo}&channel=Shopee`));
  const complete=run();
  assert.deepEqual(complete.metrics.salesCents,{a:1000,b:4000,diff:3000,growth:3,partial:false});
  assert.equal(complete.days[1].a.salesCents,0);
  const partial=run('2026-10-03');
  assert.equal(partial.days[2].a.salesCents,null);
  assert.equal(partial.days[2].b,null);
  // v0.3.12: the percent is shown for unequal or incomplete ranges and marked partial.
  assert.equal(partial.metrics.salesCents.growth,3);
  assert.equal(partial.metrics.salesCents.partial,true);
  assert.equal(partial.metrics.salesCents.diff,3000);
  assert.equal(partial.metrics.salesPerDay.partial,true);
  assert.deepEqual(complete.breakdowns.channels,[{key:'Shopee',a:{salesCents:1000,orders:1,units:2},b:{salesCents:4000,orders:2,units:3}}]);
  const calendar=compareSales(store.db,new URL(
    'http://test/api/compare?aFrom=2026-10-01&aTo=2026-10-31&bFrom=2026-11-01&bTo=2026-11-30&channel=Shopee'));
  assert.equal(calendar.calendarComparison,true);
  assert.equal(calendar.equivalentCoverage,false);
  assert.equal(calendar.metrics.salesCents.growth,3);
  assert.equal(calendar.metrics.salesCents.partial,false);
  assert.equal(calendar.metrics.salesPerDay.a,1000/31);
  assert.equal(calendar.metrics.salesPerDay.b,4000/30);
  const noBaseline=compareSales(store.db,new URL(
    'http://test/api/compare?aFrom=2026-09-01&aTo=2026-09-30&bFrom=2026-11-01&bTo=2026-11-30&channel=Shopee'));
  assert.equal(noBaseline.calendarComparison,false);
  assert.equal(noBaseline.metrics.salesCents.growth,null);
  const response=await request('/api/compare?aFrom=2026-11-01');
  assert.equal(response.status,400);
});


test('campaigns preserve SKU selections, reject stale edits, and expose scoped period totals', async t=>{
  const dir=mkdtempSync(join(tmpdir(),'zadi-campaign-'));
  const dbPath=join(dir,'campaign.sqlite'),store=new Store(dbPath);
  store.db.prepare('INSERT INTO sku_catalog VALUES (?,?)').run('DEMO-01',JSON.stringify({sku:'DEMO-01',name:'Example',type:'Single'}));
  const addDay=store.db.prepare(`INSERT INTO sales_day_channel(day,channel,sales,orders,units,reported,gross,cancelled,commercial,issues,returns,unknown_sku,missing_zort,baskets,qa)
    VALUES(?,'Shopee',700,1,2,1,1,0,1,0,0,0,0,?, '{}')`);
  addDay.run('2026-11-02',JSON.stringify([[0,0],[0,0],[0,0],[0,0],[0,0]]));
  store.db.exec(`INSERT INTO sales_day_channel_sku VALUES('2026-11-02','Shopee','DEMO-01','Example',500,1,1)`);
  store.db.close();
  const app=startUmbrelServer({...base,NODE_ENV:'test',ZADI_INSECURE_LOCAL_TEST_BYPASS:'1',ZADI_DB_PATH:dbPath});
  await wait(app.server);
  t.after(async()=>{await app.close();rmSync(dir,{force:true,recursive:true});});
  const local=origin(app.server);
  async function call(path,method='GET',data,header=true){
    return fetch(local+'/api/campaigns'+path,{method,headers:header?{origin:local,'x-zadi-campaign':'1','content-type':'application/json'}:{},
      body:data?JSON.stringify(data):undefined});
  }
  const sample={name:'ตัวอย่าง',channel:'Shopee',from:'2026-11-02',to:'2026-11-02',notes:'ทดสอบ',skus:['DEMO-01','DEMO-01']};
  assert.equal((await call('','POST',sample,false)).status,403);
  assert.equal((await call('','POST',{...sample,skus:['UNKNOWN']})).status,400);
  const add=await call('','POST',sample);
  assert.equal(add.status,201);
  const {id,revision,skus}=await add.json();
  assert.deepEqual(skus,['DEMO-01']);
  const second=await call('','POST',{...sample,name:'แคมเปญซ้อน',skus:[]});
  assert.equal(second.status,201);
  const list=await (await call('?month=2026-11&channel=Shopee')).json();
  assert.equal(list.items.length,2);
  const context=async channel=>{
    const response=await fetch(local+'/api/overview-context?from=2026-11-01&to=2026-11-30&channel='+channel);
    assert.equal(response.status,200);
    return response.json();
  };
  assert.equal((await context('Shopee')).campaigns.length,2);
  assert.deepEqual((await context('Facebook')).freshness,[]);
  assert.deepEqual((await context('Shopee')).freshness,[{channel:'Shopee',day:'2026-11-02',daysBehind:28}]);
  assert.equal((await context('TikTok')).campaigns.length,0);
  assert.equal((await call('','POST',{...sample,channel:'Facebook',name:'แคมเปญ Facebook'})).status,201);
  const combined=await (await call('?month=2026-11&channel=TikTok,Shopee')).json();
  assert.equal(combined.channel,'Shopee,TikTok');
  assert.deepEqual(combined.items,list.items);
  assert.equal((await (await call('?month=2026-11&channel=Facebook,Shopee,TikTok')).json()).items.length,3);
  assert.equal((await call('?month=2026-11&channel=Shopee,Unknown')).status,400);
  const detail=await (await call('/'+id)).json();
  assert.equal(detail.windows.during.salesCents,500);
  assert.equal(detail.windows.during.units,1);
  assert.equal(detail.windows.after.salesCents,null);
  assert.equal(detail.overlap.length,1);
  const changed=await call('/'+id,'PUT',{...sample,revision,name:'แก้แล้ว'});
  assert.equal((await changed.json()).revision,2);
  assert.equal((await call('/'+id,'PUT',{...sample,revision})).status,409);
  assert.equal((await call('/'+id+'/archive','POST',{revision:2})).status,200);
  assert.ok(!(await context('Shopee')).campaigns.some(row=>row.id===id));
  assert.equal((await (await call('?month=2026-11&channel=Shopee')).json()).items.length,1);
});

test('two- and three-channel scopes add sales, orders and units across report routes', async t=>{
  const dir=mkdtempSync(join(tmpdir(),'zadi-channel-set-'));
  const dbPath=join(dir,'sales.sqlite'),store=new Store(dbPath);
  const day=store.db.prepare(`INSERT INTO sales_day_channel(day,channel,sales,orders,units,reported,gross,cancelled,commercial,issues,returns,unknown_sku,missing_zort,baskets,qa)
    VALUES(?,?,?,1,?,1,1,0,1,0,0,0,0,?, '{}')`);
  const sku=store.db.prepare('INSERT INTO sales_day_channel_sku VALUES(?,?,?,?,?,1,?)');
  const fact=store.db.prepare(`INSERT INTO report_facts(origin,day,channel,kind,fact_key,ordinal,payload,revision)
    VALUES('live',?,?,'order',?,?,?,0)`);
  const basket=JSON.stringify([[1,1000],[0,0],[0,0],[0,0]]);
  for(const date of ['2026-11-01','2026-11-02']){
    for(const [ordinal,[name,cents,units]] of [['Shopee',1100,2],['TikTok',2400,4],['Lazada',2900,3],['Facebook',8200,7]].entries()){
      day.run(date,name,cents,units,basket);
      sku.run(date,name,'ITEM-01','Example',cents,units);
      fact.run(date,name,name+'|'+date,ordinal,JSON.stringify({orderId:date,date,channel:name,status:'Completed',salesCents:cents,units}));
    }
  }
  store.db.close();
  const app=startUmbrelServer({...base,NODE_ENV:'test',ZADI_INSECURE_LOCAL_TEST_BYPASS:'1',ZADI_DB_PATH:dbPath});
  await wait(app.server);
  t.after(async()=>{await app.close();rmSync(dir,{force:true,recursive:true});});
  const query=new URLSearchParams({from:'2026-11-02',to:'2026-11-02'});
  const get=(path,channel,extra={})=>fetch(origin(app.server)+'/api/'+path+'?'+new URLSearchParams({...Object.fromEntries(query),channel,...extra}));
  async function report(path,scope,extra) {
    const response=await get(path,scope,extra);
    assert.equal(response.status,200,path);
    return response.json();
  }
  const metrics={
    overview:r=>r.kpis.current, products:r=>r.summary, channels:r=>r.summary,
    orders:r=>({...r,orders:r.total}),
    compare:r=>Object.fromEntries(Object.entries(r.metrics).map(([key,value])=>[key,value.b]))
  };
  for(const selection of [['Shopee','TikTok'],['Shopee','TikTok','Lazada']]){
    for(const [path,read] of Object.entries(metrics)){
      const single=await Promise.all(selection.map(async key=>read(await report(path,key))));
      const combined=await report(path,[...selection].reverse().join(','));
      assert.equal((combined.period??combined.b.period).channel,selection.join(','));
      for(const key of ['salesCents','orders','units']) {
        assert.equal(read(combined)[key],single.reduce((sum,item)=>sum+item[key],0),path+' '+key);
      }
      if(path==='overview') assert.deepEqual(Object.keys(combined.daily[0].byChannel).sort(),[...selection].sort());
      if(path==='channels') assert.deepEqual(combined.channels.map(row=>row.channel),selection);
      if(path==='orders') assert.deepEqual(combined.orders.map(row=>row.channel).sort(),[...selection].sort());
      if(path==='products') assert.equal(combined.products[0].salesCents,combined.summary.salesCents);
      assert.equal((await get(path,'Shopee,unknown')).status,400);
    }
  }
  const productResponse=await get('product-detail','Shopee,TikTok');
  assert.equal(productResponse.status,400);
  const product=await report('product-detail','Shopee,TikTok',{sku:'ITEM-01'});
  assert.equal(product.daily[0].salesCents,3500);
  assert.deepEqual(product.channels.map(row=>row.channel),['TikTok','Shopee']);
  const XLSX=await load('node_modules/xlsx/xlsx.mjs');
  for(const file of ['orders','sales']){
    const response=await get('exports/'+file+'.xlsx','Shopee,TikTok');
    assert.equal(response.status,200);
    const workbook=XLSX.read(await response.arrayBuffer());
    assert.ok(workbook.SheetNames.length);
    const content=JSON.stringify(workbook.Sheets);
    assert.match(content,/Shopee/);
    assert.match(content,/TikTok/);
    if(file==='orders') assert.doesNotMatch(content,/Facebook|Lazada/);
  }
  const partial=await report('compare','Shopee,Other');
  assert.equal(partial.equivalentCoverage,false);
  assert.equal(partial.metrics.salesCents.partial,true);
  assert.deepEqual(await report('overview','Other,TikTok,Shopee,Lazada,EVE AND BOY,Thaimart,LINE,Facebook'),await report('overview','all'));
  const legacy=await fetch(origin(app.server)+'/orders?channel=Shopee%2CTikTok',{redirect:'manual'});
  assert.equal(legacy.headers.get('location'),'/insights/orders?channel=Shopee%2CTikTok');
});

test('comparison presets align Bangkok month-to-date and clamp last-year leap days',async()=>{
  const {monthPair,yearPair}=await load('polish/compare-presets.mjs');
  assert.deepEqual(monthPair('2026-03-31'),{
    a:{from:'2026-02-01',to:'2026-02-28'},b:{from:'2026-03-01',to:'2026-03-31'}
  });
  assert.deepEqual(monthPair('2026-01-04'),{
    a:{from:'2025-12-01',to:'2025-12-04'},b:{from:'2026-01-01',to:'2026-01-04'}
  });
  assert.deepEqual(yearPair({from:'2024-02-29',to:'2024-03-05'}),{
    a:{from:'2023-02-28',to:'2023-03-05'},b:{from:'2024-02-29',to:'2024-03-05'}
  });
});

test('freshness respects the selected range, recent selling history and its end date',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'zadi-freshness-'));
  const store=new Store(join(dir,'freshness.sqlite'));
  t.after(()=>{store.db.close();rmSync(dir,{recursive:true,force:true});});
  const day=store.db.prepare(`INSERT INTO sales_day_channel(day,channel,sales,orders,units,reported,gross,cancelled,commercial,issues,returns,unknown_sku,missing_zort,baskets,qa)
    VALUES(?,?,?,0,0,1,1,0,0,0,0,0,0,'[]','{}')`);
  for(const row of [
    ['2026-09-01','Thaimart',100],['2026-09-02','Facebook',100],['2026-09-25','Lazada',0],
    ['2026-11-10','Other',0],['2026-11-27','Shopee',100],['2026-12-01','Shopee',100]
  ]) day.run(...row);
  const {overviewContext}=await load('phase4/drilldown.mjs');
  const report=overviewContext(store.db,new URL('http://test/api/overview-context?from=2026-11-01&to=2026-11-30'));
  assert.deepEqual(report.freshness,[
    {channel:'Shopee',day:'2026-11-27',daysBehind:3},
    {channel:'Facebook',day:'2026-09-02',daysBehind:89},
    {channel:'Other',day:'2026-11-10',daysBehind:20}
  ]);

  const batch=store.db.prepare("INSERT INTO import_batches(sha256,source,filename) VALUES('eve-coverage','eve','fixture.xlsx')").run().lastInsertRowid;
  store.db.prepare(`INSERT INTO source_orders(source,channel,order_id,day,batch,metadata)
    VALUES('eve','EVE AND BOY','FIXTURE','2026-11-28',?,?)`)
    .run(batch,JSON.stringify({reportFrom:'2026-11-28',reportTo:'2026-12-02'}));
  const eve=overviewContext(store.db,new URL('http://test/api/overview-context?from=2026-11-01&to=2026-11-30&channel=EVE+AND+BOY'));
  assert.deepEqual(eve.freshness,[{channel:'EVE AND BOY',day:'2026-11-30',daysBehind:0}]);
});

test('monthly marketing series keeps platform metrics, sources, and partial months independent of date filters', async t=>{
  const {request,stage,confirm}=await importApp(t);
  const fixtures=[
    ['oct.xlsx',shopee('01/10/2026 – 25/10/2026')],
    ['nov.xlsx',shopee('01/11/2026 – 30/11/2026')],
    ['dec-a.xlsx',shopee('01/12/2026 – 15/12/2026')],
    ['dec-b.xlsx',shopee('16/12/2026 – 31/12/2026')],
    ['cross-month.xlsx',shopee('25/01/2027 – 03/02/2027')],
    ['tiktok.xlsx',tiktok('01/11/2026 – 30/11/2026')],
  ];
  for(const [filename,book] of fixtures){
    const imported=await stage(filename,book);
    assert.equal(imported.status,200);
    assert.equal((await confirm(imported.data.job.id)).status,200);
  }
  const data=async platform=>(await request('/api/marketing?'+new URLSearchParams({
    platform,from:'2026-11-01',to:'2026-11-30'
  }))).data;
  const shop=await data('Shopee');
  assert.equal(shop.summary.orders,5);
  assert.deepEqual(shop.monthly.map(({month,partial,orders,visitors,clicks,impressions})=>
    [month,partial,orders,visitors,clicks,impressions]),[
    ['2026-10',true,5,31,10,null],
    ['2026-11',false,5,31,10,null],
    ['2026-12',false,10,62,20,null],
  ]);
  assert.deepEqual(shop.monthly[0].periods,[{from:'2026-10-01',to:'2026-10-25'}]);
  assert.equal(shop.monthly[2].periods.length,2);
  const tt=await data('TikTok');
  assert.deepEqual(tt.monthly,[{month:'2026-11',periods:[{from:'2026-11-01',to:'2026-11-30'}],
    partial:false,visitors:null,impressions:20,clicks:10,orders:5}]);
});

test('comparison ranks product units independently of sales, preserving sales driver totals', async ()=>{
  const {compareProductSales}=await load('phase4/compare.mjs');
  const row=(sku,salesCents,units)=>({sku,product:sku,salesCents,units});
  const before=[row('A',500,2),row('B',1000,1),row('D',100,1)];
  const after=[row('A',900,1),row('B',1000,5),row('C',0,2)];
  const result=compareProductSales(before,after,350);
  assert.deepEqual(result.increase.map(({sku,diff})=>[sku,diff]),[['A',400]]);
  assert.deepEqual(result.decrease.map(({sku,diff})=>[sku,diff]),[['D',-100]]);
  assert.equal(result.unmatchedCents,50);
  assert.deepEqual(result.units.increase.map(({sku,diff,appears})=>[sku,diff,appears]),[['B',4,'both'],['C',2,'b']]);
  assert.deepEqual(result.units.decrease.map(({sku,diff,appears})=>[sku,diff,appears]),[['A',-1,'both'],['D',-1,'a']]);
});

test('Shopee daily traffic comes from the active original and preserves the source period totals', async t=>{
  const {request,stage,confirm}=await importApp(t);
  const importFile=async (name,range,series)=>{
    const imported=await stage(name,shopee(range,series));
    assert.equal(imported.status,200);
    assert.equal((await confirm(imported.data.job.id)).status,200);
  };
  await importFile('original.xlsx','01/11/2026 – 03/11/2026',{
    daily:[['01-11-2026','2','21','4'],['03-11-2026','3','22','6']]
  });
  await importFile('older-summary.xlsx','04/11/2026 – 05/11/2026');
  const get=async (from,to)=>(await request('/api/marketing?'+new URLSearchParams({platform:'Shopee',from,to}))).data;
  const whole=await get('2026-11-01','2026-11-03');
  const {orders,visitors,clicks}=whole.summary;
  assert.deepEqual({orders,visitors,clicks},{orders:5,visitors:31,clicks:10});
  const daily=whole.daily.series;
  assert.deepEqual(daily,[
    {date:'2026-11-01',orders:2,visitors:21,clicks:4},
    {date:'2026-11-02',orders:0,visitors:0,clicks:0},
    {date:'2026-11-03',orders:3,visitors:22,clicks:6},
  ]);
  const totals=Object.fromEntries(['orders','visitors','clicks'].map(key=>[key,daily.reduce((sum,row)=>sum+(row[key]??0),0)]));
  assert.deepEqual(totals,{orders:5,visitors:43,clicks:10});
  assert.equal(totals.visitors-visitors,12);
  const subset=await get('2026-11-02','2026-11-05');
  assert.equal(subset.daily.series.length,4);
  assert.deepEqual(subset.daily.series[1],daily[2]);
  assert.deepEqual(subset.daily.unavailable,[{from:'2026-11-04',to:'2026-11-05'}]);
  await importFile('replacement.xlsx','01/11/2026 – 03/11/2026',{
    totals:[9,31,19],daily:[['02-11-2026','9','31','19']]
  });
  const replacement=await get('2026-11-01','2026-11-03');
  assert.deepEqual(replacement.daily.series.map(row=>row.orders),[0,9,0]);
  assert.equal(replacement.summary.orders,9);
});

test('Shopee daily parser selects the matching status sheet and rejects duplicate dates', async ()=>{
  const {parseShopeeDaily}=await load('review-20261112/test-source/lib/insights-engine.mjs');
  const header=['วันที่','คำสั่งซื้อทั้งหมด','จำนวนผู้เยี่ยมชม','จำนวนคลิก'];
  const scope={from:'2026-11-01',to:'2026-11-03',basis:'ทั้งหมด'};
  const book=workbook({'ทั้งหมด':[header,['01/11/2026',0,8,2],['2026-11-03',3,22,6]],
    'ชำระเงินแล้ว':[header,['01/11/2026',9,99,99]]});
  assert.deepEqual(parseShopeeDaily(book,scope),[
    {date:'2026-11-01',orders:0,visitors:8,clicks:2},
    {date:'2026-11-03',orders:3,visitors:22,clicks:6}
  ]);
  const duplicate=workbook({'ทั้งหมด':[header,['01/11/2026',0,8,2],['2026-11-01',3,22,6]]});
  assert.throws(()=>parseShopeeDaily(duplicate,scope),/วันที่ซ้ำ/);
});

test('daily sales charts distinguish covered zero days, separate uploads, and unknown days', async t=>{
  const {Store}=await load('phase1/store.mjs');
  const {overview}=await load('phase1/report.mjs');
  const {compareSales}=await load('phase4/compare.mjs');
  const {productsReport,channelsReport}=await load('phase4/sales.mjs');
  const {productDetail}=await load('phase4/drilldown.mjs');
  const dir=mkdtempSync(join(tmpdir(),'zadi-coverage-'));
  const {db}=new Store(join(dir,'coverage.sqlite'));
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  db.exec(`INSERT INTO import_batches VALUES (1,'hash1','shopee','first.xlsx'),(2,'hash2','shopee','second.xlsx');
    INSERT INTO source_orders VALUES (1,'shopee','Shopee','synthetic-a','2026-11-01',1,'{}'),
      (2,'shopee','Shopee','synthetic-b','2026-11-03',1,'{}'),(3,'shopee','Shopee','synthetic-c','2026-11-05',2,'{}');
    INSERT INTO sales_day_channel VALUES
      ('2026-11-01','Shopee',1000,1,1,1,1,0,1,0,0,0,0,'[[0,0],[0,0],[0,0],[0,0],[0,0]]','{}'),
      ('2026-11-03','Shopee',2000,1,1,1,1,0,1,0,0,0,0,'[[0,0],[0,0],[0,0],[0,0],[0,0]]','{}'),
      ('2026-11-05','Shopee',1000,1,1,1,1,0,1,0,0,0,0,'[[0,0],[0,0],[0,0],[0,0],[0,0]]','{}');
    INSERT INTO sales_day_channel_sku VALUES ('2026-11-01','Shopee','DEMO','สินค้า Y',1000,1,1)`);
  const period={from:'2026-11-01',to:'2026-11-06',channel:'Shopee'};
  const sales=[1000,0,2000,null,1000,null],orders=[1,0,1,null,1,null];
  function expectSeries(rows){
    assert.deepEqual(rows.map(row=>row.salesCents),sales);
    assert.deepEqual(rows.map(row=>row.orders),orders);
  }
  const url=new URL('http://local/?'+new URLSearchParams(period));
  const compared=compareSales(db,url);
  const overviewReport=overview(db,period.from,period.to,period.channel);
  expectSeries(compared.days.map(row=>row.b));
  expectSeries(overviewReport.daily);
  expectSeries(productsReport(db,period).trend.rows);
  expectSeries(channelsReport(db,period).trend.rows);
  assert.equal(compared.b.coveredDays,4);
  assert.equal(compared.b.observedDays,3);
  assert.equal(compared.metrics.salesCents.b,4000);
  assert.deepEqual(overviewReport.daily[1].byChannel,{Shopee:{salesCents:0,orders:0}});
  url.searchParams.set('sku','DEMO');
  assert.deepEqual(productDetail(db,url).daily.map(row=>row.salesCents),[1000,0,0,null,0,null]);
  url.searchParams.set('channel','TikTok');
  assert.ok(productDetail(db,url).daily.every(row=>row.salesCents===null&&row.orders===null));
});

function seedCalendarSales(db) {
  db.exec(`INSERT INTO sales_day_channel VALUES
    ('2026-09-30','Shopee',1250,1,3,1,1,0,1,0,0,0,0,'[[0,0],[0,0],[0,0],[0,0],[0,0]]','{}'),
    ('2026-10-01','Shopee',35000,1,1,1,1,0,1,0,0,0,0,'[[0,0],[0,0],[0,0],[0,0],[0,0]]','{}'),
    ('2026-10-02','Shopee',50000,1,1,1,1,0,1,0,0,0,0,'[[0,0],[0,0],[0,0],[0,0],[0,0]]','{}'),
    ('2026-10-31','Shopee',10000,1,1,1,1,0,1,0,0,0,0,'[[0,0],[0,0],[0,0],[0,0],[0,0]]','{}'),
    ('2026-11-01','Shopee',150000,1,1,1,1,0,1,0,0,0,0,'[[0,0],[0,0],[0,0],[0,0],[0,0]]','{}'),
    ('2027-02-28','Shopee',80000,1,1,1,1,0,1,0,0,0,0,'[[0,0],[0,0],[0,0],[0,0],[0,0]]','{}')`);
}

test('sales summary returns Bangkok totals and requires its own bearer token', async t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-10-01T17:30:00Z')});
  const dir=mkdtempSync(join(tmpdir(),'zadi-sales-summary-'));
  const dbPath=join(dir,'calendar.sqlite');
  const {db}=new Store(dbPath);
  seedCalendarSales(db);
  db.close();
  const app=startUmbrelServer({...base,ZADI_DB_PATH:dbPath,
    ZADI_ACCESS_ISSUER:'https://unit-test.cloudflareaccess.com',
    ZADI_ACCESS_AUDIENCE:'zadi-test',ZADI_OWNER_EMAIL:'owner@example.test',ZADI_APP_HOST:'zadi.example.test'});
  t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true});});
  await wait(app.server);
  const path='/api/summary/sales';
  const token=randomBytes(32).toString('hex');
  const headers={authorization:'Bearer '+token};
  const getSummary=options=>fetch(origin(app.server)+path,options);
  assert.equal((await getSummary({headers})).status,401);

  const hashPath=join(dir,'sales-summary-token.sha256');
  writeFileSync(hashPath,createHash('sha256').update(token).digest('hex')+'\n',{mode:0o600});
  assert.equal((await getSummary()).status,401);
  assert.equal((await getSummary({headers:{authorization:'Bearer invalid'}})).status,401);
  for(const method of ['HEAD','POST']){
    const response=await getSummary({method,headers});
    assert.equal(response.status,405);
    assert.equal(response.headers.get('allow'),'GET');
  }
  for(const other of ['/','/api/overview','/api/uploads','/api/orders','/api/summary/sales/']){
    const response=await fetch(origin(app.server)+other,{headers});
    assert.equal(response.status,403,other);
  }

  const response=await getSummary({headers});
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'private, no-store');
  const totals={
    today:{product_sales_thb:500,orders:1,units:1},
    month_to_date:{product_sales_thb:850,orders:2,units:2},
    data_updated_at:null,
  };
  assert.deepEqual(await response.json(),totals);
  const upload=app.store.db.prepare(`INSERT INTO upload_jobs(id,sha256,filename,created,status,summary,total)
    VALUES(?,?,'fixture.csv',?,?,'{}',0)`);
  const lastUpload='2026-10-01T17:05:00.000Z';
  upload.run('older','fixture-1','2026-10-01T16:00:00.000Z','complete');
  upload.run('latest','fixture-2',lastUpload,'complete');
  upload.run('pending','fixture-3','2026-10-01T17:10:00.000Z','ready');
  assert.deepEqual(await (await getSummary({headers})).json(),{...totals,data_updated_at:lastUpload});
});

test('overview uses the full previous calendar month for a full month selection', async t=>{
  const {overview}=await load('phase1/report.mjs');
  const {compareSales}=await load('phase4/compare.mjs');
  const dir=mkdtempSync(join(tmpdir(),'zadi-previous-month-'));
  const {db}=new Store(join(dir,'calendar.sqlite'));
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  seedCalendarSales(db);
  const full=overview(db,'2026-11-01','2026-11-30','all');
  assert.deepEqual(full.previousPeriod,{from:'2026-10-01',to:'2026-10-31',calendarMonth:true});
  const comparison=compareSales(db,new URL('http://local/api/compare?aFrom=2026-10-01&aTo=2026-10-31&bFrom=2026-11-01&bTo=2026-11-30'));
  assert.equal(full.kpis.previous.salesCents,95000);
  assert.equal(full.kpis.previous.salesCents,comparison.metrics.salesCents.a);
  assert.equal(full.kpis.current.salesCents,150000);
  const partial=overview(db,'2026-11-01','2026-11-29','all');
  assert.deepEqual(partial.previousPeriod,{from:'2026-10-03',to:'2026-10-31',calendarMonth:false});
  assert.equal(partial.kpis.previous.salesCents,10000);
  const march=overview(db,'2027-03-01','2027-03-31','all');
  assert.deepEqual(march.previousPeriod,{from:'2027-02-01',to:'2027-02-28',calendarMonth:true});
  assert.equal(march.kpis.previous.salesCents,80000);
  assert.deepEqual(march.daily.slice(28).map(row=>row.previousSalesCents),[null,null,null]);
});

test('trend axes use even steps and include the highest and lowest values', async ()=>{
  const {trendAxis}=await load('polish/trend-scale.mjs');
  assert.deepEqual(trendAxis([0,2850000,6650000],{currency:true}),{
    floor:0,ceiling:8000000,ticks:[0,2000000,4000000,6000000,8000000]
  });
  const orders=trendAxis([-2,0,9]);
  assert.equal(orders.floor,-5);
  assert.equal(orders.ceiling,10);
  assert.deepEqual(orders.ticks,[-5,0,5,10]);
});
