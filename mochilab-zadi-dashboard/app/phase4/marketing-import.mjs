import {thaiDate} from '/polish/dates.mjs';
import {esc} from '/data-view.mjs';
import {money,number} from '/analytics-view.mjs';

const h=esc;
const section=document.querySelector('#marketing-import');
const notice=section.querySelector('[role=status]');
const preview=section.querySelector('#marketing-preview');
const history=section.querySelector('#marketing-history');
const form=section.querySelector('form');
const api='/api/marketing-imports';
const headers={'X-Zadi-Upload':'1'};
const path=id=>api+'/'+encodeURIComponent(id);
const reportLink=job=>'/marketing?'+new URLSearchParams({platform:job.platform,from:job.from,to:job.to});
let active,working=false;

async function request(url,init) {
  const response=await fetch(url,init);
  const data=await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}
function show(job,duplicate=false) {
  active=job;
  if (!job) { preview.replaceChildren(); return; }
  const summary=job.summary;
  preview.innerHTML=`<article class="upload-preview">
    <div class="preview-head"><div><strong class="filename">${h(job.filename)}</strong>
    <p class="meta">${h(job.platform)} · ${h(thaiDate(job.from))} ถึง ${h(thaiDate(job.to))} · ${h(job.basis)}</p></div>
    <span class="job-mark ${job.status==='preview'?'ready':'complete'}">${duplicate?'ไฟล์ซ้ำ':job.status==='preview'?'รอยืนยัน':'บันทึกแล้ว'}</span></div>
    <dl class="file-metrics"><div><dt>ยอดตามแพลตฟอร์ม</dt><dd>${h(money(summary.gmvCents))}</dd></div><div><dt>สินค้า</dt><dd>${h(number(job.products))}</dd></div></dl>
    ${job.replaces.length?`<p class="notice">เมื่อยืนยัน จะใช้ไฟล์นี้แทน ${job.replaces.length} ช่วงเดิม</p><ul>
      ${job.replaces.map(r=>`<li>${h(thaiDate(r.from))} ถึง ${h(thaiDate(r.to))} · ${h(r.filename)}</li>`).join('')}</ul>`:''}
    ${job.warnings.length?`<details><summary>คำเตือนและฐานข้อมูล</summary><ul>${job.warnings.map(note=>`<li>${h(note)}</li>`).join('')}</ul></details>`:''}
    <div class="file-actions"><a class="job-link" href="${path(job.id)}/original">ดาวน์โหลดต้นฉบับ</a>
    ${job.status==='preview'?'<button type="button" class="plain" data-marketing-confirm>ยืนยันนำเข้า</button>':
      `<a class="job-link" href="${h(reportLink(job))}">ดูรายงานช่วงนี้</a>`}</div></article>`;
}
async function loadHistory() {
  const {jobs}=await request(api);
  history.innerHTML=jobs.length?`<ul class="history-list">${jobs.map(job=>`<li class="history-row"><div>
    <strong class="filename">${h(job.filename)}</strong><p class="meta">${h(job.platform)} · ${h(thaiDate(job.from))} ถึง ${h(thaiDate(job.to))}</p></div>
    <div class="history-end"><span class="job-mark ${job.active?'complete':job.status==='preview'?'ready':'cancelled'}">
      ${job.active?'ใช้งานอยู่':job.status==='preview'?'รอยืนยัน':'ฉบับก่อนหน้า'}</span>
      ${job.status==='preview'?`<button class="plain phone-hide" data-market-review="${h(job.id)}">ตรวจไฟล์</button>`:''}
      <a class="job-link" href="${path(job.id)}/original">ดาวน์โหลดต้นฉบับ</a></div></li>`).join('')}</ul>`:
    '<p class="meta">ยังไม่มีไฟล์การตลาดในประวัติ</p>';
}
async function work(operation) {
  if (working) return;
  working=true;
  notice.textContent='กำลังตรวจไฟล์การตลาด';
  try {
    await operation();
    notice.textContent='';
  } catch (error) { notice.textContent=error.message; }
  finally { working=false; }
}
form.addEventListener('change',event=>{
  const file=event.target.files?.[0];
  if (!file) return;
  work(async()=>{
    show(null);
    try {
      const result=await request(api+'?filename='+encodeURIComponent(file.name),{
        method:'POST',headers:{...headers,'Content-Type':'application/octet-stream'},body:file
      });
      show(result.job,result.duplicate);
      await loadHistory();
    } finally { form.reset(); }
  });
});
section.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if (!button) return;
  if (button.dataset.marketReview) work(async()=>show(await request(path(button.dataset.marketReview))));
  if (button.hasAttribute('data-marketing-confirm')&&active) work(async()=>{
    show(await request(path(active.id)+'/confirm',{method:'POST',headers}));
    await loadHistory();
  });
});
loadHistory().catch(error=>{notice.textContent=error.message;});
