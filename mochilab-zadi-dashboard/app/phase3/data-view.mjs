import {thaiDate} from '../polish/dates.mjs';
const labels={shopee:'Shopee',tiktok:'TikTok Shop',zort:'ZORT',eve:'EVE AND BOY · ประมาณการ'};
const statuses={ready:'พร้อมนำเข้า',invalid:'ไฟล์มีข้อผิดพลาด',queued:'รอประมวลผล',staging:'กำลังเตรียมข้อมูล',
  rebuild:'กำลังตรวจยอด',complete:'นำเข้าแล้ว',cancelled:'ยกเลิกแล้ว',failed:'นำเข้าไม่สำเร็จ'};
const n=new Intl.NumberFormat('th-TH');
export const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export const busy=job=>['queued','staging','rebuild'].includes(job.status);
const showDate=iso=>thaiDate(iso)||'—';
const zeroSummary=job=>job.affiliateSampleOrders===undefined?'':`<p class="meta">ตัวอย่าง affiliate ${n.format(job.affiliateSampleOrders)} ออเดอร์ · ของแถม ${n.format(job.freeGiftLines)} บรรทัด</p>`;
const range=job=>job.from?`${showDate(job.from)} – ${showDate(job.to)}`:'—';
const mark=(job,duplicate=false)=>`<span class="job-mark ${duplicate?'duplicate':job.status}">${duplicate?'ไฟล์ซ้ำ':statuses[job.status]}</span>`;
const title=job=>`<strong class="filename">${esc(job.filename)}</strong>`;
const original=job=>job.download===false?'':`<a class="job-link" href="/api/uploads/${encodeURIComponent(job.id)}/original">ดาวน์โหลดต้นฉบับ</a>`;
const cancel=job=>`<button class="plain" type="button" data-cancel="${esc(job.id)}">ยกเลิกงาน</button>`;

function details(job) {
  const entries=[['แถวที่ข้าม',job.skipped],['คำเตือน',job.warnings?.length??0],
    ['ออเดอร์ยกเลิก',job.cancelledOrders],['คืนสินค้ารอตรวจ',job.returnReviewOrders],['แถวผิดพลาด',job.errorCount]];
  return `<dl class="file-metrics">${entries.map(([label,value])=>`<div><dt>${label}</dt><dd>${n.format(value??0)}</dd></div>`).join('')}</dl>`;
}
function issues(job) {
  const errors=job.errors??[];
  const warnings=job.warnings??[];
  const cancelled=job.cancelledRows??[], skipped=job.skippedRows??[];
  if (!errors.length&&!warnings.length&&!cancelled.length&&!skipped.length) return '';
  const list=(items)=>`<ul>${items.map(item=>`<li>${item.row?'<span class="row-number">แถว '+n.format(item.row)+'</span> ':''}${esc(item.message)}</li>`).join('')}</ul>`;
  return `<div class="file-issues">${errors.length?`<details open><summary>แถวที่ต้องแก้ (${n.format(job.errorCount??errors.length)})</summary>${list(errors)}</details>`:''}
    ${warnings.length?`<details><summary>รายละเอียดคำเตือน (${n.format(warnings.length)})</summary>${list(warnings)}</details>`:''}
    ${cancelled.length?`<details><summary>ออเดอร์ยกเลิก</summary>${list(cancelled)}</details>`:''}
    ${skipped.length?`<details><summary>แถวที่ข้าม</summary>${list(skipped)}</details>`:''}</div>`;
}
function progress(job) {
  if (!busy(job)) return '';
  const total=Math.max(1,job.total??1);
  return `<div class="job-progress"><progress aria-label="ความคืบหน้าของไฟล์" max="${total}" value="${Math.min(total,job.cursor??0)}"></progress>
    <small>${job.status==='rebuild'?'ตรวจยอดก่อนอัปเดตรายงาน':`${n.format(job.cursor??0)} / ${n.format(job.total??0)} ${job.source==='eve'?'แถว':'ออเดอร์'}`}</small></div>`;
}
function queueCard(item) {
  const {job,duplicate}=item;
  const selectable=job.status==='ready'&&!duplicate;
  return `<article class="upload-preview"><div class="preview-head"><div>${title(job)}
    <p class="meta">${labels[job.source]??'ไม่ทราบแหล่งข้อมูล'} · ${range(job)}</p></div>${mark(job,duplicate)}</div>
    ${duplicate?`<p class="meta">มีไฟล์นี้ในประวัติแล้ว · ${statuses[job.status]}</p>`:details(job)}
    ${duplicate?'':zeroSummary(job)+issues(job)}${progress(job)}
    ${zeroSummary(job)}${job.failure?`<p class="failure" role="alert">${esc(job.failure)}</p>`:''}
    <div class="file-actions">${selectable?`<label class="pick"><input type="checkbox" data-pick="${esc(job.id)}" ${item.selected?'checked':''}> เลือกนำเข้า</label>`:''}
    ${!duplicate&&(selectable||busy(job))?cancel(job):''}${original(job)}</div></article>`;
}
function historyItem(job) {
  return `<li class="history-row"><div>${title(job)}<p class="meta">${labels[job.source]??'ไม่ทราบแหล่งข้อมูล'} · ${range(job)}</p>
   ${zeroSummary(job)}${job.failure?`<p class="failure">${esc(job.failure)}</p>`:''}${progress(job)}</div>
   <div class="history-end">${mark(job)}${original(job)}<span class="phone-hide">${job.status==='ready'||busy(job)?cancel(job):''}</span></div></li>`;
}
export function content({queue=[],history=[],hasMore=false}) {
  const picked=queue.filter(item=>item.selected&&!item.duplicate&&item.job.status==='ready').length;
  return `<div class="data-layout"><section class="panel upload-panel" aria-labelledby="upload-title">
    <div class="panel-head"><h2 id="upload-title">เพิ่มไฟล์ยอดขาย</h2></div>
    <div class="drop-target" id="drop-target">
      <strong>ลากไฟล์มาวางที่นี่</strong>
      <label class="upload-button">เลือกไฟล์<input id="pick-files" type="file" accept=".csv,.xlsx" multiple aria-label="เลือกไฟล์ยอดขาย"></label>
      <small>Shopee, ZORT และ EVE AND BOY .xlsx · TikTok Shop .csv · สูงสุด 8 MB ต่อไฟล์</small>
    </div>
    ${queue.length?`<div class="queue-head"><h3>ตรวจไฟล์ก่อนนำเข้า</h3><button id="confirm-jobs" type="button" ${picked?'':'disabled'}>นำเข้า ${n.format(picked)} ไฟล์</button></div>
    <div class="queue">${queue.map(queueCard).join('')}</div>`:''}
    </section><section class="panel history-panel" aria-labelledby="history-title">
    <h2 id="history-title">ประวัตินำเข้า</h2>
    <p class="meta">ช่วงวันที่มาจากข้อมูลในไฟล์ อาจยังมีข้อมูลของเดือนที่ไม่ได้อัปโหลด</p>
    ${history.length?`<ul class="history-list">${history.map(historyItem).join('')}</ul>`:`<p class="history-empty">ยังไม่มีไฟล์ในประวัติ</p>`}
    ${hasMore?'<button class="plain" id="more-history" type="button">ดูรายการก่อนหน้า</button>':''}
    </section></div>`;
}
