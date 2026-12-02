import {busy,content} from './data-view.mjs';

const root=document.querySelector('#data-content');
const status=document.querySelector('#data-status');
let queue=[],history=[],next=null,uploads=0;
const waiting=[];
const api='/api/uploads';
const headers={'X-Zadi-Upload':'1'};

async function request(url,init) {
  const response=await fetch(url,init);
  const data=await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}
function draw() {
  const opened=[...root.querySelectorAll('details')].map(node=>node.open);
  const focus=document.activeElement;
  const key=focus?.dataset?.pick??focus?.dataset?.cancel;
  root.innerHTML=content({queue,history,hasMore:next!==null});
  root.querySelectorAll('details').forEach((node,i)=>{if (opened[i]!==undefined) node.open=opened[i];});
  if (key) [...root.querySelectorAll('[data-pick],[data-cancel]')]
    .find(el=>(el.dataset.pick??el.dataset.cancel)===key)?.focus({preventScroll:true});
}
function updateJob(job) {
  for (const item of queue) if (item.job.id===job.id) item.job=job;
  if (!history.some(item=>item.id===job.id)) history.unshift(job);
  else history=history.map(item=>item.id===job.id?job:item);
}
function error(message) { status.textContent=message; }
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
        const data=await request(api+'?filename='+encodeURIComponent(file.name),{
          method:'POST',headers:{...headers,'Content-Type':'application/octet-stream'},body:file
        });
        const item=queue.find(entry=>entry.job.id===data.job.id&&!entry.duplicate);
        if (item && data.restarted) Object.assign(item,data,{selected:true});
        else queue.push({...data,selected:!data.duplicate&&data.job.status==='ready'});
        updateJob(data.job);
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
    const count=queue.filter(entry=>entry.selected&&!entry.duplicate&&entry.job.status==='ready').length;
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
      const selected=queue.filter(item=>item.selected&&!item.duplicate&&item.job.status==='ready');
      for (const item of selected) {
        try {
          updateJob(await request(`${api}/${item.job.id}/confirm`,{method:'POST',headers}));
        } catch (err) { error(err.message); }
      }
    }
    draw();
  } catch (err) { error(err.message); button.disabled=false; }
});
async function start() {
  try {
    const [recent,active]=await Promise.all([request(api),request(api+'/active')]);
    history=recent.jobs;
    next=recent.next;
    queue=active.jobs.map(job=>({job,selected:job.status==='ready'}));
    draw();
  } catch (err) { error(err.message); }
}
let polling=false;
setInterval(async()=>{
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
      for (const job of updates) updateJob(job);
      draw();
    }
  } catch (err) { error(err.message); }
  finally { polling=false; }
},550);
start();
