const cacheable = new Set(['/api/overview','/api/products','/api/channels','/api/marketing',
  '/api/orders','/api/product-detail','/api/overview-context','/api/settings','/api/uploads','/api/marketing-imports']);
const entries = new Map();
const lifetime=60000;
let generation=0,checkingUploads=false;
const updates=typeof BroadcastChannel==='undefined'?null:new BroadcastChannel('zadi-report-updates');

export function invalidateReports() {
  generation++;
  entries.clear();
}

updates?.addEventListener('message',event=>{
  invalidateReports();
  if(event.data==='sales-pending') monitorUploads();
});
window.addEventListener('pagehide',invalidateReports);

async function monitorUploads() {
  if(checkingUploads) return;
  checkingUploads=true;
  invalidateReports();
  try {
    for (;;) {
      await new Promise(resolve=>setTimeout(resolve,750));
      const {jobs}=await request('/api/uploads/active');
      if(!jobs.some(job=>['queued','staging','rebuild'].includes(job.status))) break;
    }
  } catch {
    // A failed status check leaves no stale result to reuse.
  } finally {
    checkingUploads=false;
    invalidateReports();
  }
}

async function load(url,options) {
  const response=await fetch(url,options);
  if (!response.ok) {
    const result=await response.json().catch(()=>null);
    throw Object.assign(new Error(result?.error??'คำขอไม่สำเร็จ'),{status:response.status});
  }
  return response.json();
}

export async function request(input,options={}) {
  const url=new URL(input,location.origin);
  const method=options.method??'GET';
  if(method!=='GET'){
    invalidateReports();
    const pending=url.pathname.startsWith('/api/uploads/')&&url.pathname.endsWith('/confirm');
    try {
      const data=await load(url,options);
      if(pending) void monitorUploads();
      updates?.postMessage(pending?'sales-pending':'changed');
      return data;
    } finally {
      invalidateReports();
    }
  }
  if(url.origin!==location.origin||!cacheable.has(url.pathname)||checkingUploads) return load(url,options);
  if(url.pathname==='/api/marketing') {
    url.searchParams.delete('tab');
    url.searchParams.delete('metric');
    if(!url.searchParams.has('platform')) url.searchParams.set('platform','TikTok');
  }
  if(url.pathname==='/api/overview'&&!url.searchParams.has('compare')) url.searchParams.set('compare','previous');
  url.searchParams.sort();
  url.search=url.searchParams.toString();
  const key=url.href;
  const saved=entries.get(key);
  if(saved&&saved.until>Date.now()) return saved.result;
  const ticket=generation;
  const entry={until:Date.now()+lifetime};
  entry.result=load(url,options).catch(error=>{
    if(entries.get(key)===entry) entries.delete(key);
    if(error.status===401||error.status===403) invalidateReports();
    throw error;
  });
  if(ticket===generation){
    if(entries.size>=24) entries.delete(entries.keys().next().value);
    entries.set(key,entry);
  }
  return entry.result;
}
