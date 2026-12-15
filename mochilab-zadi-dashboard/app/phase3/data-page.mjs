import {enhanceReportIcons} from '/polish/report-icons.mjs';
import {request} from '/polish/api-client.mjs';
import {busy,canConfirm,content} from './data-view.mjs';

export function mount(main,signal) {

  const root=main.querySelector('#data-content');
  const status=main.querySelector('#data-status');
  let queue=[],history=[],marketingHistory=[],next=null,uploads=0,coverage=null;
  const waiting=[];
  const api='/api/uploads';
  const marketingApi='/api/marketing-imports';
  const headers={'X-Zadi-Upload':'1'};

  function draw() {
    if(signal.aborted) return;
    const opened=[...root.querySelectorAll('details')].map(node=>node.open);
    const focus=document.activeElement;
    const key=focus?.dataset?.pick??focus?.dataset?.cancel;
    root.innerHTML=content({queue,history,marketingHistory,hasMore:next!==null,coverage});
    enhanceReportIcons(root);
    root.querySelectorAll('details').forEach((node,i)=>{if (opened[i]!==undefined) node.open=opened[i];});
    if (key) [...root.querySelectorAll('[data-pick],[data-cancel]')]
      .find(el=>(el.dataset.pick??el.dataset.cancel)===key)?.focus({preventScroll:true});
  }
  function updateJob(job,kind) {
    for (const item of queue) if (item.job.id===job.id) item.job=job;
    const items=kind==='marketing'?marketingHistory:history;
    const at=items.findIndex(item=>item.id===job.id);
    if (at<0) items.unshift(job);
    else items[at]=job;
  }
  function error(message) { status.textContent=message; }
  async function refreshCoverage() {
    try { coverage=await request('/api/data-coverage'); draw(); } catch { /* the panel stays hidden */ }
  }
  async function addFiles(files) {
    waiting.push(...files);
    if (uploads||!waiting.length) return;
    uploads++;
    let index=0;
    try {
      while (waiting.length) {
        const file=waiting.shift();
        index++;
        status.textContent=`กำลังตรวจไฟล์ ${index} / ${index+waiting.length}`;
        try {
          const data=await request(api+'?'+new URLSearchParams({filename:file.name,detect:'auto'}),{
            method:'POST',headers:{...headers,'Content-Type':'application/octet-stream'},body:file
          });
          const item=queue.find(entry=>entry.job.id===data.job.id&&!entry.duplicate);
          if (item && data.restarted) Object.assign(item,data,{selected:true});
          else queue.push({...data,selected:canConfirm(data)});
          updateJob(data.job,data.kind);
        } catch (err) {
          queue.push({job:{id:'rejected-'+index,filename:file.name,status:'invalid',download:false,
            errorCount:1,errors:[{message:err.message}]}});
        }
        draw();
      }
      status.textContent='';
    } finally { uploads--; }
  }
  root.addEventListener('change',event=>{
    if (event.target.id==='pick-files') {
      addFiles([...event.target.files]);
      return;
    }
    if (event.target.dataset.pick) {
      const item=queue.find(entry=>entry.job.id===event.target.dataset.pick&&!entry.duplicate);
      item.selected=event.target.checked;
      const count=queue.filter(entry=>entry.selected&&canConfirm(entry)).length;
      const button=root.querySelector('#confirm-jobs');
      button.disabled=!count;
      button.textContent=`นำเข้า ${count} ไฟล์`;
    }
  });
  root.addEventListener('dragover',event=>{
    const target=event.target.closest('#drop-target');
    if (!target) return;
    event.preventDefault();
    target.classList.add('over');
  });
  root.addEventListener('dragleave',event=>{
    const target=event.target.closest('#drop-target');
    if (target&&!target.contains(event.relatedTarget)) target.classList.remove('over');
  });
  root.addEventListener('drop',event=>{
    const target=event.target.closest('#drop-target');
    if (!target) return;
    event.preventDefault();
    target.classList.remove('over');
    addFiles([...event.dataTransfer.files]);
  });
  root.addEventListener('click',async event=>{
    const button=event.target.closest('button');
    if (!button) return;
    if (button.id!=='confirm-jobs'&&button.id!=='more-history'&&!button.dataset.cancel) return;
    button.disabled=true;
    try {
      if (button.dataset.cancel) {
        updateJob(await request(`${api}/${button.dataset.cancel}/cancel`,{method:'POST',headers}));
      } else if (button.id==='more-history') {
        const result=await request(`${api}?before=${next}`);
        history.push(...result.jobs);
        next=result.next;
      } else {
        const selected=queue.filter(item=>item.selected&&canConfirm(item));
        let refreshMarketing=false;
        for (const item of selected) {
          try {
            const endpoint=item.kind==='marketing'?marketingApi:api;
            updateJob(await request(`${endpoint}/${item.job.id}/confirm`,{method:'POST',headers}),item.kind);
            refreshMarketing||=item.kind==='marketing';
          } catch (err) { error(err.message); }
        }
        if (refreshMarketing) marketingHistory=(await request(marketingApi)).jobs;
        refreshCoverage();
      }
      draw();
    } catch (err) { error(err.message); button.disabled=false; }
  });
  async function start() {
    try {
      const [recent,active,market]=await Promise.all([request(api),request(api+'/active'),
        request(marketingApi).catch(err=>{error(err.message);return {jobs:[]};})]);
      history=recent.jobs;
      next=recent.next;
      marketingHistory=market.jobs;
      const pending=[...active.jobs.map(job=>({job})),
        ...marketingHistory.filter(job=>job.status==='preview').map(job=>({job,kind:'marketing'}))];
      for (const item of pending) if (!queue.some(entry=>entry.job.id===item.job.id)) {
        queue.push({...item,selected:canConfirm(item)});
      }
      draw();
      refreshCoverage();
    } catch (err) { error(err.message); }
  }
  let polling=false;
  const timer=setInterval(async()=>{
    const active=[...new Set(queue.filter(item=>busy(item.job)).map(item=>item.job.id))];
    if (uploads||polling||!active.length) return;
    polling=true;
    try {
      if(document.querySelector('meta[name="zadi-upload-driver"][content="request"]')) {
        await fetch(api+'/advance',{method:'POST',headers:{'X-Zadi-Upload':'1'}});
      }
      const updates=await Promise.all(active.map(id=>request(`${api}/${id}`)));
      if (updates.some(job=>{
        const previous=queue.find(item=>item.job.id===job.id)?.job;
        return previous?.status!==job.status||previous?.cursor!==job.cursor;
      })) {
        const finished=updates.some(job=>job.status==='complete'&&queue.find(item=>item.job.id===job.id)?.job.status!=='complete');
        for (const job of updates) updateJob(job);
        draw();
        if (finished) refreshCoverage();
      }
    } catch (err) { error(err.message); }
    finally { polling=false; }
  },550);
  signal.addEventListener('abort',()=>clearInterval(timer),{once:true});
  return start();
}
