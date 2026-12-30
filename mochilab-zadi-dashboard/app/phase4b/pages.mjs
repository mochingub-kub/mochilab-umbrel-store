import {readFileSync} from 'node:fs';
import {nav} from '../phase4/shell.mjs';

const here=path=>new URL(path,import.meta.url);
const title={orders:'คำสั่งซื้อ',settings:'ตั้งค่า'};
const escape=value=>String(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const label=(text,control)=>`<label><span>${text}</span>${control}</label>`;
export function opsNav(html,current){
  return nav(html,current).replace(/<nav class="(?:top-tabs|bottom-tabs)"[^>]*>.*?<\/nav>/gs,block=>
    block.includes('class="ops-nav-extra"')?block:block.replace('</ul>',Object.entries(title).map(([path,name])=>
      `<li><a class="ops-nav-extra" href="/${path}"${current==='/'+path?' aria-current="page"':''}>${name}</a></li>`).join('')+'</ul>'));
}
const filters=demo=>`<form id="filters" class="ops-filters panel"><div class="order-fields">
  ${label('เลขออเดอร์','<input name="order" type="search" maxlength="150" placeholder="ค้นหาเลขออเดอร์">')}
  ${label('SKU','<input name="sku" type="search" maxlength="150" placeholder="ค้นหา SKU">')}
  ${label('ช่องทาง','<select name="channel" data-multi-channel><option value="all">ทุกช่องทาง</option>'+['Shopee','TikTok','Lazada','Facebook','Thaimart','LINE','EVE AND BOY','Other'].map(x=>`<option>${x}</option>`).join('')+'</select>')}
  ${label('ตั้งแต่','<input name="from" type="hidden" data-date-be>')}${label('ถึง','<input name="to" type="hidden" data-date-be>')}
  ${label('สถานะ','<select name="status"><option value="">ทุกสถานะ</option></select>')}
  ${label('ตรวจสอบ','<select name="check"><option value="">ทั้งหมด</option><option value="returns">คืนสินค้ารอตรวจ</option><option value="sku">ไม่พบ SKU</option><option value="zort">ไม่พบใน ZORT</option></select>')}
  ${label('ประเภทออเดอร์','<select name="type"><option value="">ทุกประเภท</option><option value="affiliate_sample">ตัวอย่าง affiliate</option><option value="has_free_gift">มีของแถม</option></select>')}
  </div><div class="ops-tools order-actions"><button class="action primary">ค้นหา</button><button class="action" type="reset">ล้าง</button>
  <a class="action" id="order-export" href="${demo?'#':'/api/exports/orders.xlsx'}">Excel</a></div></form>`;
const head=(name,demo)=>`<div class="ops-heading"><h1>${name}</h1>${demo?'<span class="meta">ข้อมูลตัวอย่าง</span>':''}</div>`;
const headers='<tr><th>เลขออเดอร์</th><th class="phone-hide-order">วันที่</th><th>ช่องทาง</th><th class="phone-hide-order">สถานะ</th><th class="number">ยอดขาย</th></tr>';
function orders(demo){
  const rows=[['SP-00137','Shopee','จัดส่งแล้ว','1,250.00'],['TT-00218','TikTok','รอจัดส่ง','958.00'],['SP-00136','Shopee','ยกเลิก','0.00'],['LZ-00094','Lazada','จัดส่งแล้ว','480.00']];
  return head(title.orders,demo)+filters(demo)+`<p class="ops-status" id="operations-status" role="status"></p>
  <div class="ops-grid"><section class="panel"><div class="ops-card-head"><h2>ผลการค้นหา</h2></div>
  <div class="table-scroll"><table><thead>${headers}</thead><tbody id="order-rows">${demo?rows.map(([id,ch,status,total])=>
  `<tr><td><button class="order-link">${id}</button></td><td class="phone-hide-order">19/11/2569</td><td>${ch}</td><td class="phone-hide-order">${status}</td><td class="number">${total}</td></tr>`).join(''):''}</tbody></table></div>
  <div class="ops-foot"><p class="meta" id="order-count">${demo?'4 ออเดอร์':''}</p><div class="ops-tools" id="order-pager"></div><button class="action" type="button" id="order-show-all" aria-controls="order-rows" aria-expanded="false" hidden>ดูทั้งหมด</button></div></section>
  <section class="panel" id="order-detail" tabindex="-1" aria-label="รายละเอียดออเดอร์">${demo?`<h2>SP-00137</h2><p class="meta">รายละเอียดออเดอร์</p>
  <dl><div><dt>ช่องทาง</dt><dd>Shopee</dd></div><div><dt>สถานะ</dt><dd>จัดส่งแล้ว</dd></div><div><dt>ยอดขาย</dt><dd>฿1,250.00</dd></div><div><dt>ไฟล์ต้นทาง</dt><dd>sales-example.csv</dd></div></dl>
  <table><thead><tr><th>สินค้า</th><th class="number">จำนวน</th><th class="number">มูลค่า</th></tr></thead><tbody><tr><td>คุชชั่นซาติน · DEMO-01</td><td class="number">2</td><td class="number">1,250.00</td></tr></tbody></table>
  <h3>ประวัติสถานะ</h3><ul class="ops-hist"><li>จัดส่งแล้ว · 19/11/2569</li></ul>`:'<h2>รายละเอียดออเดอร์</h2><p class="meta">เลือกเลขออเดอร์เพื่อดูรายละเอียด</p>'}</section></div>
  <dialog id="order-sheet" class="filter-sheet" aria-labelledby="order-sheet-title">
    <div class="filter-sheet-head"><h2 id="order-sheet-title">รายละเอียดออเดอร์</h2><button class="filter-close" type="button" autofocus>ปิด</button></div>
  </dialog>`;
}
function settings(demo){
  return head(title.settings,demo)+`<p class="ops-status" id="operations-status" role="status"></p><div class="ops-settings">
    <details class="panel" open><summary>ทะเบียนสินค้าและหมวดหมู่</summary>${demo?'':`
      <form data-catalog class="ops-catalog"><h3>เพิ่ม SKU จาก ZORT</h3><p data-catalog-missing hidden></p>
      <p class="meta">กด Export to Excel ใน ZORT 2 หน้านี้: <a href="https://secure.zortout.com/Product/list" target="_blank" rel="noopener">หน้าสินค้า</a> · <a href="https://secure.zortout.com/Bundle/list" target="_blank" rel="noopener">หน้าสินค้าเป็นชุด</a> แล้วเลือกทั้ง 2 ไฟล์พร้อมกัน</p>
      <label class="action primary ops-file"><span>เลือกไฟล์ ZORT 2 ไฟล์</span><input type="file" id="catalog-files" accept=".xlsx" multiple></label>
      <div data-catalog-preview role="status"></div></form>`}
      <form data-settings="sku"><label class="ops-sku-switch"><input type="checkbox" data-show-all> แสดงทะเบียนทั้งหมด</label><div data-settings-table>${demo?`<table><thead><tr><th>SKU</th><th>ชื่อสินค้า</th><th>หมวดหมู่</th></tr></thead><tbody>
      <tr><td>DEMO-01</td><td>คุชชั่นซาติน</td><td><input aria-label="หมวดหมู่ DEMO-01" value="เมกอัป"></td></tr>
      <tr><td>DEMO-02</td><td>ลิปทินต์โรส</td><td><input aria-label="หมวดหมู่ DEMO-02" placeholder="ยังไม่ระบุหมวด"></td></tr></tbody></table>`:''}</div><button class="action primary">บันทึกหมวดหมู่</button></form></details>
    <details class="panel"><summary>กติกาสถานะออเดอร์</summary><form data-settings="statuses"><div data-settings-table></div><div class="ops-tools"><button class="action" type="button" data-add>เพิ่มสถานะ</button><button class="action primary">บันทึกกติกาสถานะ</button></div></form></details>
    <details class="panel"><summary>การจับคู่ช่องทางและ SKU</summary><form data-settings="mappings"><div data-settings-table></div><div class="ops-tools"><button class="action" type="button" data-add>เพิ่มการจับคู่</button><button class="action primary">บันทึกการจับคู่</button></div></form></details>
    <details class="panel"><summary>การจับคู่ช่องทางไฟล์ ZORT</summary><form data-settings="channels"><p class="meta">ใช้กับไฟล์ที่นำเข้าใหม่</p><div data-settings-table></div><div class="ops-tools"><button class="action" type="button" data-add>เพิ่มช่องทาง</button><button class="action primary">บันทึกช่องทาง</button></div></form></details>
    <details class="panel"><summary>การจับคู่หัวคอลัมน์ไฟล์</summary><form data-settings="fields"><div data-settings-table></div><div class="ops-tools"><button class="action" type="button" data-add>เพิ่มหัวคอลัมน์</button><button class="action primary">บันทึกหัวคอลัมน์</button></div></form></details>
    <section class="panel"><h2>เกณฑ์คำนวณ</h2><p class="meta">ยอดสินค้าใช้ยอดหลังส่วนลดร้าน · ZORT ใช้ยอดเอกสารเดิม · สรุปตามเดือนปฏิทิน</p></section>
  </div>`;
}
export function page(kind,demo=false){
  const base=readFileSync(here('../phase3/data.html'),'utf8');
  const css=readFileSync(here('./operations.css'),'utf8');

  const before=base.slice(0,base.indexOf('<main')).replace('</style>',css+'</style>')
    .replace(/<title>.*?<\/title>/,`<title>ZADI &amp; JO · ${escape(title[kind])}</title>`)
    .replace('href="#data-main"','href="#operations-main"').replace('ข้ามไปยังหน้านำเข้าข้อมูล','ข้ามไปยังเนื้อหา');
  const bottom=base.match(/<nav class="bottom-tabs"[^\n]+/)[0];
  return opsNav(before+`<main class="shell ops" id="operations-main" data-page="${kind}" tabindex="-1">${kind==='orders'?orders(demo):settings(demo)}</main>`+
    bottom+(demo?'':'<script type="module" src="/operations.mjs"></script>')+'</body></html>','/'+kind);
}
