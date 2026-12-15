import {thaiDate} from '../polish/dates.mjs';
import {money} from '../polish/money.mjs';
const labels={shopee:'Shopee',tiktok:'TikTok Shop',zort:'ZORT',eve:'EVE AND BOY · ประมาณการ'};
const statuses={ready:'พร้อมนำเข้า',invalid:'ไฟล์มีข้อผิดพลาด',queued:'รอประมวลผล',staging:'กำลังเตรียมข้อมูล',
  rebuild:'กำลังตรวจยอด',preview:'รอยืนยัน',complete:'นำเข้าแล้ว',cancelled:'ยกเลิกแล้ว',failed:'นำเข้าไม่สำเร็จ'};
const n=new Intl.NumberFormat('th-TH');
export const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export const busy=job=>['queued','staging','rebuild'].includes(job.status);
export const canConfirm=item=>!item.duplicate&&item.job.status===(item.kind==='marketing'?'preview':'ready');
const showDate=iso=>thaiDate(iso)||'—';
const zeroSummary=job=>job.affiliateSampleOrders===undefined?'':`<p class="meta">ตัวอย่าง affiliate ${n.format(job.affiliateSampleOrders)} ออเดอร์ · ของแถม ${n.format(job.freeGiftLines)} บรรทัด</p>`;
const range=job=>job.from?`${showDate(job.from)} – ${showDate(job.to)}`:'—';
const mark=(job,duplicate=false)=>`<span class="job-mark ${duplicate?'duplicate':job.status}">${duplicate?'ไฟล์ซ้ำ':statuses[job.status]}</span>`;
const title=job=>`<strong class="filename">${esc(job.filename)}</strong>`;
const original=job=>job.download===false?'':`<a class="job-link" href="/api/uploads/${encodeURIComponent(job.id)}/original">ดาวน์โหลดต้นฉบับ</a>`;
const cancel=job=>`<button class="plain" type="button" data-cancel="${esc(job.id)}">ยกเลิกงาน</button>`;
const pick=(job,selected)=>`<label class="pick"><input type="checkbox" data-pick="${esc(job.id)}" ${selected?'checked':''}> เลือกนำเข้า</label>`;
const marketingOriginal=job=>`<a class="job-link" href="/api/marketing-imports/${encodeURIComponent(job.id)}/original">ดาวน์โหลดต้นฉบับ</a>`;

function marketingCard(item) {
  const {job,duplicate}=item;
  const affiliate=/ (Affiliate|Creators)$/.test(job.platform);
  const report='/growth/analytics?'+new URLSearchParams({platform:job.platform.replace(/ (Affiliate|Creators)$/,''),from:job.from,to:job.to});
  return `<article class="upload-preview"><div class="preview-head"><div>${title(job)}
    <p class="meta">การตลาด · ${esc(job.platform)} · ${range(job)} · ${esc(job.basis)}</p></div>${mark(job,duplicate)}</div>
    <dl class="file-metrics"><div><dt>${affiliate?'ยอดขายจาก Affiliate':'ยอดตามแพลตฟอร์ม'}</dt><dd>${esc(money(job.summary.gmvCents))}</dd></div>
    ${affiliate?'':`<div><dt>สินค้า</dt><dd>${n.format(job.products)}</dd></div>`}</dl>
    ${job.replaces.length?`<p class="notice">เมื่อยืนยัน จะใช้ไฟล์นี้แทน ${n.format(job.replaces.length)} ช่วงเดิม</p>
    <ul>${job.replaces.map(row=>`<li>${range(row)} · ${esc(row.filename)}</li>`).join('')}</ul>`:''}
    ${job.warnings.length?`<div class="file-issues"><details><summary>คำเตือนและฐานข้อมูล</summary>
    <ul>${job.warnings.map(warning=>`<li>${esc(warning)}</li>`).join('')}</ul></details></div>`:''}
    <div class="file-actions">${canConfirm(item)?pick(job,item.selected):''}${marketingOriginal(job)}
    ${job.status==='complete'?`<a class="job-link" href="${esc(report)}">ดูรายงานช่วงนี้</a>`:''}</div></article>`;
}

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
  if (item.kind==='marketing') return marketingCard(item);
  const {job,duplicate}=item;
  const selectable=canConfirm(item);
  return `<article class="upload-preview"><div class="preview-head"><div>${title(job)}
    <p class="meta">${labels[job.source]??'ไม่ทราบแหล่งข้อมูล'} · ${range(job)}</p></div>${mark(job,duplicate)}</div>
    ${duplicate?`<p class="meta">มีไฟล์นี้ในประวัติแล้ว · ${statuses[job.status]}</p>`:details(job)}
    ${duplicate?'':zeroSummary(job)+issues(job)}${progress(job)}
    ${zeroSummary(job)}${job.failure?`<p class="failure" role="alert">${esc(job.failure)}</p>`:''}
    <div class="file-actions">${selectable?pick(job,item.selected):''}
    ${!duplicate&&(selectable||busy(job))?cancel(job):''}${original(job)}</div></article>`;
}
function historyItem(job) {
  return `<li class="history-row"><div>${title(job)}<p class="meta">${labels[job.source]??'ไม่ทราบแหล่งข้อมูล'} · ${range(job)}</p>
   ${zeroSummary(job)}${job.failure?`<p class="failure">${esc(job.failure)}</p>`:''}${progress(job)}</div>
   <div class="history-end">${mark(job)}${original(job)}<span class="phone-hide">${job.status==='ready'||busy(job)?cancel(job):''}</span></div></li>`;
}
function marketingItem(job) {
  return `<li class="history-row"><div>${title(job)}<p class="meta">${esc(job.platform)} · ${range(job)}</p></div>
    <div class="history-end"><span class="job-mark ${job.active?'complete':job.status==='preview'?'ready':'cancelled'}">
    ${job.active?'ใช้งานอยู่':job.status==='preview'?'รอยืนยัน':'ฉบับก่อนหน้า'}</span>${marketingOriginal(job)}</div></li>`;
}

// Upload guide: one row per file kind the Data page accepts. Keep it in step with the importers.
const guideRows=[
  ['ยอดขาย','TikTok Shop','คำสั่งซื้อทั้งหมด','ทั้งหมด คำสั่งซื้อ-…csv','Seller Center → Orders → Manage orders → แท็บ All → Filter วันที่สร้าง → Export → CSV','ยอดขาย TikTok + ที่มาและครีเอเตอร์'],
  ['ยอดขาย','Shopee','คำสั่งซื้อ','Order.all.…xlsx','Shopee Seller Centre (ไฟล์คำสั่งซื้อแบบเดิม)','ยอดขาย Shopee'],
  ['ยอดขาย','ZORT','รายละเอียดเอกสาร','order_detail_….xlsx','ZORT (ไฟล์แบบเดิม)','ยอดขาย Facebook, Lazada, Thaimart'],
  ['ยอดขาย','EVE AND BOY','รายงานยอดขาย','sales-report-….xlsx','EVE AND BOY (ไฟล์แบบเดิม)','ยอดประมาณการ EVE AND BOY'],
  ['การตลาด','TikTok Shop','Product Analytics','product_list_….xlsx','Seller Center (ไฟล์แบบเดิม)','การแสดงผล คลิก รายเดือน'],
  ['การตลาด','Shopee','Shop Stats','….shopee-shop-stats.….xlsx','Shopee Seller Centre (ไฟล์แบบเดิม)','ผู้เข้าชม คลิก รายวัน'],
  ['Affiliate','Shopee','Seller Conversion Report','SellerConversionReport_….csv','Shopee Affiliate (Seller)','ยอดขายและค่าคอมราย Affiliate'],
  ['Affiliate','TikTok Shop','Transaction Analysis · Core Metrics','Transaction_Analysis_Core_Metrics_YYYYMMDD-YYYYMMDD.xlsx','Affiliate Center → Transaction Analysis → Export','ภาพรวม Affiliate'],
  ['Affiliate','TikTok Shop','Transaction Analysis · Creator List','Transaction_Analysis_Creator_List_YYYYMMDD-YYYYMMDD.xlsx','Affiliate Center → Transaction Analysis → รายชื่อครีเอเตอร์ → Export','ตารางครีเอเตอร์'],
];
const uploadGuide=()=>`<details class="upload-guide"><summary>ไฟล์ที่รองรับและวิธีหาไฟล์</summary>
  ${['ยอดขาย','การตลาด','Affiliate'].map(kind=>`<h4>${kind}</h4><ul class="guide-list">${guideRows.filter(row=>row[0]===kind).map(([,platform,report,file,where,use])=>
    `<li><div class="guide-name"><strong><span translate="no">${platform}</span> · ${report}</strong><code translate="no">${esc(file)}</code></div>
    <div class="guide-where"><span>${esc(where)}</span><small>ใช้แสดง: ${use}</small></div></li>`).join('')}</ul>`).join('')}
  <ul class="guide-rules"><li>อัปโหลดเดือนละครั้ง เลือกช่วงวันที่ 1 ถึงวันสุดท้ายของเดือน</li>
  <li>ไม่ต้องเปลี่ยนชื่อไฟล์ ไฟล์ TikTok Affiliate ใช้ช่วงวันที่จากชื่อไฟล์</li>
  <li>ไฟล์ยอดขายที่ทับช่วงเดิม ระบบแทนออเดอร์เดิมด้วยเลขออเดอร์ ไม่นับซ้ำ</li>
  <li>ไฟล์การตลาดและ Affiliate ต้องครอบช่วงเดิมทั้งหมดถึงจะแทนได้ ทับกันบางส่วนระบบจะไม่รับ</li>
  <li>ยอดขายก่อน 1 ก.ย. 2569 ล็อกเป็นข้อมูลย้อนหลัง อัปโหลดทับไม่ได้</li></ul></details>`;
export function content({queue=[],history=[],marketingHistory=[],hasMore=false}) {
  const picked=queue.filter(item=>item.selected&&canConfirm(item)).length;
  return `<div class="data-layout"><section class="panel upload-panel" aria-labelledby="upload-title">
    <div class="panel-head"><h2 id="upload-title">เพิ่มไฟล์ยอดขายหรือการตลาด</h2></div>
    <div class="drop-target" id="drop-target">
      <strong>ลากไฟล์มาวางที่นี่</strong>
      <label class="upload-button">เลือกไฟล์<input id="pick-files" type="file" accept=".csv,.xlsx" multiple aria-label="เลือกไฟล์ยอดขายหรือการตลาด"></label>
      <small>.csv หรือ .xlsx · สูงสุด 8 MB ต่อไฟล์ · ระบบแยกชนิดไฟล์ให้เอง</small>
    </div>
    ${uploadGuide()}
    ${queue.length?`<div class="queue-head"><h3>ตรวจไฟล์ก่อนนำเข้า</h3><button id="confirm-jobs" type="button" ${picked?'':'disabled'}>นำเข้า ${n.format(picked)} ไฟล์</button></div>
    <div class="queue">${queue.map(queueCard).join('')}</div>`:''}
    </section><section class="panel history-panel" aria-labelledby="history-title">
    <h2 id="history-title">ประวัตินำเข้า</h2>
    <details><summary>ประวัติไฟล์การตลาด</summary>${marketingHistory.length?`<ul class="history-list">${marketingHistory.map(marketingItem).join('')}</ul>`:
      '<p class="meta">ยังไม่มีไฟล์การตลาดในประวัติ</p>'}</details>
    <h3>ยอดขาย</h3>
    <p class="meta">ช่วงวันที่มาจากข้อมูลในไฟล์ อาจยังมีข้อมูลของเดือนที่ไม่ได้อัปโหลด</p>
    ${history.length?`<ul class="history-list">${history.map(historyItem).join('')}</ul>`:`<p class="history-empty">ยังไม่มีไฟล์ในประวัติ</p>`}
    ${hasMore?'<button class="plain" id="more-history" type="button">ดูรายการก่อนหน้า</button>':''}
    </section></div>`;
}
