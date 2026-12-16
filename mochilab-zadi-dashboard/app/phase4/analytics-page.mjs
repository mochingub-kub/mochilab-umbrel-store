import {drawContribution} from '/polish/trends.mjs';
import {installTrafficTooltips} from '/polish/marketing-chart.mjs';
import {categoryLabel} from '/polish/categories.mjs';
import {mountProductDetail} from './product-page.mjs';
import {focusControl,syncDropdown} from '/polish/dropdown.mjs';
import {controlIcon} from '/polish/report-icons.mjs';
import {request} from '/polish/api-client.mjs';
import {thaiDate} from '/polish/dates.mjs';
import {render,tabs,trafficMetrics} from './analytics-view.mjs';

const categoryColors={skincare:'#c2410c',makeup:'#0f766e',perfume:'#6d28d9',free_gift:'#1d4ed8'};

const creatorMoney=new Intl.NumberFormat('th-TH',{style:'currency',currency:'THB',maximumFractionDigits:0});
const creatorCount=new Intl.NumberFormat('th-TH');
const viaNames={'Product cards':'การ์ดสินค้า',LIVE:'LIVE',Videos:'วิดีโอ',Showcase:'Showcase',Other:'อื่น ๆ'};
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shortDay=new Intl.DateTimeFormat('th-TH',{day:'numeric',month:'short',timeZone:'UTC'});
const monthName=new Intl.DateTimeFormat('th-TH',{month:'short',year:'2-digit',timeZone:'UTC'});
const day=iso=>iso?shortDay.format(new Date(iso+'T00:00:00Z')):'';
const monthLast=month=>{const end=new Date(month+'-01T00:00:00Z');end.setUTCMonth(end.getUTCMonth()+1,0);return end.toISOString().slice(0,10);};
export const tiktokSections={overview:'ภาพรวม',sources:'ยอดตามที่มา',creators:'ครีเอเตอร์ Affiliate'};
// TikTok marketing files come as one file per month. A month runs from its first to its last file day.
export function marketingMonths(periods=[]){
  const months=new Map();
  for(const {from,to} of periods){
    if(from.slice(0,7)!==to.slice(0,7)) continue;
    const month=from.slice(0,7),row=months.get(month);
    months.set(month,row?{month,from:from<row.from?from:row.from,to:to>row.to?to:row.to}:{month,from,to});
  }
  return [...months.values()].sort((a,b)=>b.month.localeCompare(a.month))
    .map(row=>({...row,label:monthName.format(new Date(row.month+'-01T00:00:00Z')),complete:row.from===row.month+'-01'&&row.to===monthLast(row.month),
      reach:row.from===row.month+'-01'?'ถึง '+day(row.to):day(row.from)+' – '+day(row.to)}));
}
const sectionTitle=(title,lines)=>`<h2>${title}</h2>${lines.filter(Boolean).map(line=>`<p class="meta data-asof">${line}</p>`).join('')}`;

let creatorRequest=0;
// TikTok sales by order source and creator (KOL/KOC), from the TikTok order export. Any date range.
async function drawSources(host,period,signal){
  const id=++creatorRequest;
  const title='ยอดขาย TikTok ตามที่มาและครีเอเตอร์';
  const panel=document.createElement('section');
  panel.className='panel detail-panel creator-panel';
  panel.innerHTML=sectionTitle(title,['กำลังโหลด']);
  host.replaceChildren(panel);
  try{
    const data=await request('/api/tiktok-creators?'+new URLSearchParams({from:period.from,to:period.to}));
    if(signal.aborted||id!==creatorRequest) return;
    const {rows,totals,latestDay}=data;
    const unknown=rows.find(row=>row.via===null);
    const known=rows.filter(row=>row.via!==null);
    const share=cents=>totals.salesCents>0?Math.round(cents/totals.salesCents*1000)/10+'%':'—';
    const body=rows.length?`<div class="table-wrap"><table aria-label="ยอดขาย TikTok ตามที่มาและครีเอเตอร์"><thead><tr>
      <th scope="col">ที่มา</th><th scope="col">ครีเอเตอร์</th><th scope="col">ออเดอร์</th><th scope="col">จำนวนชิ้น</th><th scope="col">ยอดขาย</th><th scope="col">สัดส่วนยอด</th><th scope="col">ตัวอย่างฟรี</th></tr></thead>
      <tbody>${[...known,...(unknown?[unknown]:[])].map(row=>`<tr${row.via===null?' class="creator-unknown"':''}><th scope="row">${row.via===null?'ไม่ทราบที่มา':escapeHtml(viaNames[row.via]??row.via)}</th>
        <td>${row.creator?`<span translate="no">@${escapeHtml(row.creator)}</span>`:'<span class="meta">—</span>'}</td>
        <td>${creatorCount.format(row.orders)}</td><td>${creatorCount.format(row.units)}</td><td>${creatorMoney.format(row.salesCents/100)}</td>
        <td>${share(row.salesCents)}</td><td>${row.samples?creatorCount.format(row.samples):'<span class="meta">—</span>'}</td></tr>`).join('')}</tbody></table></div>`:
      '<p class="trend-note">ยังไม่มีออเดอร์ TikTok ในช่วงนี้</p>';
    const notes=[
      'ยอดขายนับเฉพาะออเดอร์ที่มียอดและไม่ถูกยกเลิก · ตัวอย่างฟรี = ออเดอร์ ฿0 (ส่งตัวอย่างให้ครีเอเตอร์)',
      'ยอดนี้นับจากไฟล์ออเดอร์ทีละเลขออเดอร์ จึงไม่เท่ากับยอดตามแพลตฟอร์มในแท็บภาพรวม ซึ่ง TikTok นับรายสินค้า รวมออเดอร์ที่ยกเลิกภายหลัง',
      unknown?'ไม่ทราบที่มา = ออเดอร์ที่ยังไม่มีไฟล์คำสั่งซื้อ TikTok ที่มีคอลัมน์ Order Channel ให้อัปโหลดไฟล์คำสั่งซื้อจาก TikTok Seller Center ช่วงเดียวกันเพื่อเติมที่มา':''
    ].filter(Boolean);
    const reach=latestDay?`<span>ข้อมูลออเดอร์ TikTok ถึง</span> ${escapeHtml(day(latestDay))}${latestDay<period.to?' · <span>หลังจากนั้นยังไม่ได้อัปโหลดไฟล์ออเดอร์</span>':''}`:'';
    panel.innerHTML=sectionTitle(title,[`${escapeHtml(dateRange(period.from,period.to))}${reach?' · '+reach:''}`,
      rows.length?`<span>ยอดขายรวม</span> ${creatorMoney.format(totals.salesCents/100)} · <span>ออเดอร์ที่มียอด</span> ${creatorCount.format(totals.orders)} · <span>ครีเอเตอร์</span> ${creatorCount.format(totals.creators)}`:''])+
      body+(rows.length?notes.map(note=>`<p class="meta creator-note">${note}</p>`).join(''):'');
  }catch(error){
    if(!signal.aborted&&id===creatorRequest) panel.innerHTML=sectionTitle(title,[])+'<p class="report-empty">'+escapeHtml(error.message||'โหลดรายงานไม่สำเร็จ')+'</p>';
  }
}

// TikTok affiliate creators for one calendar month. The creator files have their own period, so the
// month picker decides which files count and the heading says how far they reach.
async function drawCreatorSection(host,month,signal){
  const id=++creatorRequest;
  const title='ครีเอเตอร์ Affiliate TikTok';
  const panel=document.createElement('section');
  panel.className='panel detail-panel creator-panel creator-list';
  panel.innerHTML=sectionTitle(title,['กำลังโหลด']);
  host.replaceChildren(panel);
  try{
    const data=await request('/api/tiktok-creators?'+new URLSearchParams({from:month+'-01',to:monthLast(month)}));
    if(signal.aborted||id!==creatorRequest) return;
    const list=data.creatorList;
    if(!list&&!data.affiliate?.length){
      panel.innerHTML=sectionTitle(title,[])+'<p class="trend-note">ยังไม่มีไฟล์รายชื่อครีเอเตอร์ของเดือนนี้ ดาวน์โหลดได้จาก TikTok Seller Center (Affiliate) แล้วอัปโหลดในหน้าข้อมูล</p>';
      return;
    }
    host.replaceChildren();
    for(const file of data.affiliate??[]){
      const section=document.createElement('section');
      section.className='panel detail-panel creator-panel affiliate-totals';
      section.innerHTML=affiliateTotals(file);
      host.append(section);
    }
    if(list) drawCreatorList(host,list);
  }catch(error){
    if(!signal.aborted&&id===creatorRequest) panel.innerHTML=sectionTitle(title,[])+'<p class="report-empty">'+escapeHtml(error.message||'โหลดรายงานไม่สำเร็จ')+'</p>';
  }
}

const dateRange=(from,to)=>from===to?thaiDate(from):`${thaiDate(from)} – ${thaiDate(to)}`;
const stat=(label,value)=>`<div><dt>${label}</dt><dd>${value}</dd></div>`;
const count=value=>value==null?'—':creatorCount.format(value);
const baht=valueCents=>valueCents==null?'—':creatorMoney.format(valueCents/100);
const rate=value=>value==null?'—':(typeof value==='number'?Math.round(value*10000)/100+'%':escapeHtml(value));
const group=(title,items)=>`<div class="metric-group"><h3>${title}</h3><dl>${items.join('')}</dl></div>`;
// Shop totals from the TikTok Affiliate summary file. It has no per-creator rows.
function affiliateTotals(file){
  return `<h2>ภาพรวม Affiliate TikTok · ${dateRange(file.from,file.to)}</h2>
    ${file.inside?'':'<p class="notice">ช่วงไฟล์นี้ไม่ตรงกับช่วงที่เลือก ตัวเลขเป็นของทั้งช่วงไฟล์</p>'}
    <div class="metric-groups">
    ${group('ยอดขาย',[stat('GMV จากครีเอเตอร์',baht(file.gmvCents)),stat('การคืนเงิน',baht(file.refundCents)),stat('ค่าคอมมิชชั่นโดยประมาณ',baht(file.commissionCents)),stat('AOV',baht(file.aovCents))])}
    ${group('การแปลง',[stat('CTR',rate(file.ctr)),stat('CTOR',rate(file.ctor))])}
    ${group('คอนเทนต์',[stat('ครีเอเตอร์ที่ร่วมงาน',count(file.creators)),stat('วิดีโอ',count(file.videos)),stat('ไลฟ์สตรีม',count(file.lives)),stat('ตัวอย่างที่ส่ง',count(file.samples)),stat('คอนเทนต์จากตัวอย่าง',count(file.sampleContent))])}
    ${group('เฉลี่ยต่อวัน',[stat('ครีเอเตอร์ที่โพสต์',count(file.dailyPostingCreators)),stat('ครีเอเตอร์ที่มียอด',count(file.dailySellingCreators)),stat('ลูกค้า',count(file.dailyCustomers))])}
    </div>
    <p class="meta creator-note">GMV ยังไม่หักยอดยกเลิกหรือคืนเงิน และนับตามระบบ TikTok จึงอาจไม่ตรงกับตารางยอดขายตามที่มา</p>`;
}

const creatorViews={
  active:{label:'มีความเคลื่อนไหว',test:r=>r.impressions>0||r.videos>0||r.lives>0||r.orders>0||r.samples>0||r.sampleContent>0},
  sales:{label:'มียอดขาย',test:r=>r.orders>0||r.gmvCents>0},
  reach:{label:'คนเห็นเยอะ ยังไม่มียอด',test:r=>r.impressions>=1000&&!(r.orders>0)},
  samples:{label:'ได้ตัวอย่างฟรี',test:r=>r.samples>0},
  content:{label:'มีคอนเทนต์จากตัวอย่าง',test:r=>r.sampleContent>0},
  all:{label:'ทั้งหมด',test:()=>true}};
// Sortable columns. The table header buttons and the sort menu use the same keys.
const creatorSorts={gmvCents:'ยอดขาย',orders:'ออเดอร์',impressions:'การแสดงผลสินค้า',videoViews:'ยอดดูวิดีโอ',ctr:'CTR',content:'คอนเทนต์',samples:'ตัวอย่างที่ส่ง',commissionCents:'ค่าคอมมิชชั่น'};
const pageSize=10;
// Page numbers around the current page: 1 … 4 5 6 … 20
function pageNumbers(page,pages){
  const wanted=[...new Set([1,page-1,page,page+1,pages])].filter(n=>n>=1&&n<=pages).sort((a,b)=>a-b);
  return wanted.flatMap((n,i)=>i&&n-wanted[i-1]>1?['…',n]:[n]);
}
const muted='<span class="meta">—</span>';
const shown=(value,format=count)=>value?format(value):muted;
const contentLabel=r=>[r.videos?`${count(r.videos)} <span>วิดีโอ</span>`:'',r.lives?`${count(r.lives)} <span>ไลฟ์</span>`:''].filter(Boolean).join(' · ')||muted;
const sampleLabel=r=>r.samples||r.sampleContent?`${count(r.samples)} <span>ส่ง</span> · ${count(r.sampleContent)} <span>โพสต์</span>`:muted;
// One summary card with a short bar list. Bar width is the share of the largest value.
function summaryCard(title,total,items,format){
  const max=Math.max(...items.map(([,value])=>value),1);
  return `<article class="creator-card"><h3>${title}</h3><strong class="number">${total}</strong>
    <ul>${items.map(([label,value,klass=''])=>`<li><span class="creator-card-label">${label}</span>
      <span class="creator-card-track" aria-hidden="true"><i class="${klass}" style="--size:${Math.max(value?2:0,value/max*100)}%"></i></span>
      <b class="number">${format(value)}</b></li>`).join('')}</ul></article>`;
}
// Every creator in the TikTok Affiliate creator list, with filters, sort, search and pages in the browser.
function drawCreatorList(host,list){
  const section=document.createElement('section');
  section.className='panel detail-panel creator-panel creator-list';
  host.append(section);
  const rows=list.rows.map(r=>({...r,content:(r.videos??0)+(r.lives??0)}));
  const sum=key=>rows.reduce((total,row)=>total+(row[key]??0),0);
  let view='active',sort='gmvCents',query='',page=1;
  const gmv=sum('liveGmvCents')+sum('videoGmvCents')+sum('cardGmvCents');
  const cards=`<div class="creator-cards">
    ${summaryCard('ครีเอเตอร์',count(rows.length),[
      ['มีคนเห็นสินค้า',rows.filter(r=>r.impressions>0).length],
      ['ลงคลิปหรือไลฟ์',rows.filter(r=>r.videos>0||r.lives>0).length],
      ['มียอดขาย',rows.filter(creatorViews.sales.test).length,'accent']],count)}
    ${summaryCard('การแสดงผลสินค้า',count(sum('impressions')),[
      ['ยอดดูวิดีโอ',sum('videoViews')],
      ['คลิกลิงก์สินค้า (ประมาณ)',Math.round(rows.reduce((total,r)=>total+(r.ctr!=null&&r.impressions?r.ctr*r.impressions:0),0))]],count)}
    ${summaryCard('GMV จากครีเอเตอร์',baht(gmv),[
      ['LIVE',sum('liveGmvCents'),'accent'],['วิดีโอ',sum('videoGmvCents'),'accent'],['การ์ดสินค้า',sum('cardGmvCents'),'accent']],baht)}
  </div>`;
  const head=(key,label)=>`<th scope="col"${key===sort?' aria-sort="descending" class="sorted"':''}>${key?`<button type="button" data-creator-order="${key}">${label}</button>`:label}</th>`;
  function table(){
    const q=query.trim().toLowerCase();
    // CTR on a tiny base is noise: rank it only from 1,000 impressions.
    const sortValue=r=>sort==='ctr'?(r.impressions>=1000?r.ctr??-1:-1):(r[sort]??-1);
    const picked=rows.filter(creatorViews[view].test).filter(r=>!q||r.creator.toLowerCase().includes(q))
      .sort((a,b)=>sortValue(b)-sortValue(a)||(b.impressions??0)-(a.impressions??0));
    const pages=Math.max(1,Math.ceil(picked.length/pageSize));
    page=Math.min(Math.max(1,page),pages);
    const first=(page-1)*pageSize;
    const body=picked.slice(first,first+pageSize).map((r,i)=>`<tr>
      <td class="creator-rank">${count(first+i+1)}</td>
      <th scope="row"><span translate="no">@${escapeHtml(r.creator)}</span></th>
      <td>${shown(r.gmvCents,baht)}${r.refundCents?`<small class="creator-sub"><span>คืนเงิน</span> ${baht(r.refundCents)}</small>`:''}</td>
      <td>${shown(r.orders)}</td><td>${shown(r.impressions)}</td><td>${shown(r.videoViews)}</td>
      <td>${r.impressions>=1000?rate(r.ctr):r.impressions>0&&r.ctr!=null?`<span class="meta" title="ฐานต่ำกว่า 1,000 ครั้ง">${rate(r.ctr)}</span>`:muted}</td>
      <td class="creator-text">${contentLabel(r)}</td><td class="creator-text">${sampleLabel(r)}</td><td>${shown(r.commissionCents,baht)}</td></tr>`).join('');
    const pager=pages>1?`<nav class="creator-pager" aria-label="เปลี่ยนหน้า">
      <button type="button" data-creator-page="${page-1}"${page===1?' disabled':''} aria-label="หน้าก่อนหน้า">‹</button>
      ${pageNumbers(page,pages).map(n=>n==='…'?'<span class="meta" aria-hidden="true">…</span>':
        `<button type="button" data-creator-page="${n}"${n===page?' aria-current="page"':''}>${count(n)}</button>`).join('')}
      <button type="button" data-creator-page="${page+1}"${page===pages?' disabled':''} aria-label="หน้าถัดไป">›</button></nav>`:'';
    const range=picked.length?`${count(first+1)}–${count(Math.min(first+pageSize,picked.length))}`:'0';
    return (picked.length?`<div class="table-wrap creator-list-table"><table aria-label="ครีเอเตอร์ TikTok"><thead><tr>
      <th scope="col" class="creator-rank">#</th>${head(null,'ครีเอเตอร์')}${head('gmvCents','ยอดขาย')}${head('orders','ออเดอร์')}${head('impressions','การแสดงผลสินค้า')}
      ${head('videoViews','ยอดดูวิดีโอ')}${head('ctr','CTR')}${head('content','คอนเทนต์')}${head('samples','ตัวอย่างสินค้า')}${head('commissionCents','ค่าคอมมิชชั่น')}</tr></thead>
      <tbody>${body}</tbody></table></div>`:'<p class="trend-note">ไม่มีครีเอเตอร์ตามตัวกรองนี้</p>')+
      `<div class="creator-footer"><p class="meta"><span>แสดง</span> ${range} <span>จาก</span> ${count(picked.length)} <span>คน</span></p>${pager}</div>`;
  }
  function draw(){
    const last=list.files.map(f=>f.to).sort().at(-1);
    section.innerHTML=`<div class="creator-head"><h2>ครีเอเตอร์ Affiliate TikTok</h2>
      <p class="meta data-asof"><span>ข้อมูลจากไฟล์</span> ${escapeHtml(list.files.map(f=>dateRange(f.from,f.to)).join(', '))} · <span>ข้อมูลถึง</span> ${escapeHtml(day(last))}</p></div>
      ${list.inside?'':'<p class="notice">ช่วงไฟล์นี้ไม่ตรงกับช่วงที่เลือก ตัวเลขเป็นของทั้งช่วงไฟล์</p>'}
      ${cards}
      <div class="creator-toolbar">
        <label class="creator-search">${controlIcon('search')}<span class="visually-hidden">ค้นหา</span><input type="search" data-creator-search value="${escapeHtml(query)}" placeholder="ค้นหาชื่อครีเอเตอร์"></label>
        <label class="creator-sort"><span class="filter-label">เรียงตาม</span><select data-creator-sort>${Object.entries(creatorSorts).map(([key,label])=>`<option value="${key}"${key===sort?' selected':''}>${label}</option>`).join('')}</select></label>
      </div>
      <div class="creator-chips" role="group" aria-label="ตัวกรองครีเอเตอร์">${Object.entries(creatorViews).map(([key,item])=>
        `<button type="button" class="chip${key===view?' active':''}" aria-pressed="${key===view}" data-creator-view="${key}">${item.label} <span class="chip-count">${count(rows.filter(item.test).length)}</span></button>`).join('')}</div>
      <div data-creator-table>${table()}</div>
      <p class="meta creator-note">ข้อมูลจากไฟล์รายชื่อครีเอเตอร์ของ TikTok · ยอดดูวิดีโอนับรวมคลิปเก่าที่ยังมีคนดูในช่วงนี้ · CTR = คลิกลิงก์สินค้า / ยอดการแสดงผลสินค้า (สีจาง = ฐานต่ำกว่า 1,000 ครั้ง) · GMV ยังไม่หักยอดยกเลิกหรือคืนเงิน</p>`;
  }
  const redrawTable=()=>{section.querySelector('[data-creator-table]').innerHTML=table();};
  section.addEventListener('click',event=>{
    const chip=event.target.closest('[data-creator-view]');
    if(chip){view=chip.dataset.creatorView;page=1;draw();section.querySelector(`[data-creator-view="${view}"]`)?.focus();return;}
    const order=event.target.closest('[data-creator-order]');
    if(order){
      sort=order.dataset.creatorOrder;page=1;
      const menu=section.querySelector('[data-creator-sort]');
      menu.value=sort;syncDropdown(menu);
      redrawTable();
      section.querySelector(`[data-creator-order="${sort}"]`)?.focus();
      return;
    }
    const pick=event.target.closest('[data-creator-page]');
    if(pick&&!pick.disabled){
      page=Number(pick.dataset.creatorPage);
      redrawTable();
      section.querySelector('[data-creator-page][aria-current="page"]')?.focus();
    }
  });
  section.addEventListener('change',event=>{if(event.target.matches('[data-creator-sort]')){sort=event.target.value;page=1;redrawTable();}});
  section.addEventListener('input',event=>{if(event.target.matches('[data-creator-search]')){query=event.target.value;page=1;redrawTable();}});
  draw();
}

let affiliateRequest=0;
// Shopee affiliate sales and cost by affiliate and share channel, from the Shopee Affiliate conversion report.
async function drawShopeeAffiliates(root,period,signal){
  const id=++affiliateRequest;
  const panel=document.createElement('section');
  panel.className='panel detail-panel creator-panel';
  const title='<h2>ยอดขายจาก Affiliate Shopee</h2>';
  panel.innerHTML=title+'<p class="meta">กำลังโหลด</p>';
  (root.querySelector('.marketing-breakdown')??root).before(panel);
  try{
    const data=await request('/api/shopee-affiliates?'+new URLSearchParams({from:period.from,to:period.to}));
    if(signal.aborted||id!==affiliateRequest) return;
    const {totals,affiliates,channels,files}=data;
    if(!files.length){
      panel.innerHTML=title+'<p class="trend-note">ยังไม่มีไฟล์ Affiliate Shopee ในช่วงนี้ ดาวน์โหลดได้จาก Shopee Affiliate (Seller) แล้วอัปโหลดในหน้าข้อมูล</p>';
      return;
    }
    const percent=value=>value==null?'—':Math.round(value*1000)/10+'%';
    const top=affiliates.slice(0,10),rest=affiliates.slice(10);
    const restRow=rest.length?rest.reduce((sum,row)=>({orders:sum.orders+row.orders,units:sum.units+row.units,salesCents:sum.salesCents+row.salesCents,expenseCents:sum.expenseCents+row.expenseCents}),{orders:0,units:0,salesCents:0,expenseCents:0}):null;
    const row=(head,r,via)=>`<tr><th scope="row">${head}</th><td class="wrap">${via}</td><td>${creatorCount.format(r.orders)}</td><td>${creatorCount.format(r.units)}</td>
      <td>${creatorMoney.format(r.salesCents/100)}</td><td>${creatorMoney.format(r.expenseCents/100)}</td><td>${percent(r.salesCents>0?r.expenseCents/r.salesCents:null)}</td></tr>`;
    const table=`<div class="table-wrap"><table aria-label="ยอดขายจาก Affiliate Shopee"><thead><tr><th scope="col">Affiliate</th><th scope="col">ช่องทางที่แชร์</th>
      <th scope="col">ออเดอร์</th><th scope="col">จำนวนชิ้น</th><th scope="col">ยอดขาย</th><th scope="col">ค่าคอมมิชชั่น</th><th scope="col">% ค่าคอม</th></tr></thead><tbody>
      ${top.map(r=>row(`<span translate="no">${escapeHtml(r.affiliate)}</span>`,r,`<span translate="no">${escapeHtml(r.channels.join(', '))}</span>`)).join('')}
      ${restRow?row(`อื่น ๆ ${creatorCount.format(rest.length)} คน`,restRow,'<span class="meta">—</span>'):''}</tbody></table></div>`;
    const channelTable=`<div class="table-wrap"><table class="affiliate-channels" aria-label="ช่องทางที่ Affiliate แชร์"><thead><tr><th scope="col">ช่องทางที่แชร์</th><th scope="col">ออเดอร์</th><th scope="col">ยอดขาย</th><th scope="col">สัดส่วนยอด</th></tr></thead><tbody>
      ${channels.map(r=>`<tr><th scope="row"><span translate="no">${escapeHtml(r.channel)}</span></th><td>${creatorCount.format(r.orders)}</td><td>${creatorMoney.format(r.salesCents/100)}</td><td>${percent(totals.salesCents>0?r.salesCents/totals.salesCents:null)}</td></tr>`).join('')}</tbody></table></div>`;
    panel.innerHTML=`${title}
      <dl class="file-metrics creator-tiles">${stat('ยอดขายรวม',creatorMoney.format(totals.salesCents/100))}${stat('ออเดอร์',creatorCount.format(totals.orders))}
      ${stat('ค่าคอมมิชชั่นรวม',creatorMoney.format(totals.expenseCents/100))}${stat('% ค่าคอม',percent(totals.costShare))}${stat('Affiliate',creatorCount.format(totals.affiliates))}</dl>
      ${table}<h3>ช่องทางที่ Affiliate แชร์ลิงก์</h3>${channelTable}
      <p class="meta creator-note"><span>นับออเดอร์ที่ยังไม่สำเร็จด้วย ไม่นับออเดอร์ที่ยกเลิก</span> · <span>ออเดอร์ยกเลิก</span> ${creatorCount.format(totals.cancelledOrders)} · <span>ค่าคอมมิชชั่น = ค่าใช้จ่ายที่ร้านจ่าย รวม VAT</span></p>
      <p class="meta creator-note">ไฟล์ที่ใช้: ${files.map(f=>dateRange(f.from,f.to)).join(', ')}</p>`;
  }catch(error){
    if(!signal.aborted&&id===affiliateRequest) panel.innerHTML=title+'<p class="report-empty">'+escapeHtml(error.message||'โหลดรายงานไม่สำเร็จ')+'</p>';
  }
}

export function mount(main,signal) {

  const page=main.dataset.page;
  const root=main.querySelector('#detail-content');
  const status=main.querySelector('#detail-status');
  const form=main.querySelector('#detail-filters');
  const params=new URLSearchParams(location.search);
  const defaults={marketing:'channels'};
  const product=main.querySelector('[data-product-detail]');
  const sku=page==='products'?params.get('sku'):null;
  let tab=Object.hasOwn(tabs[page]??{},params.get('tab'))?params.get('tab'):defaults[page];
  const oldTab=page==='channels'&&params.get('tab');
  const legacySection={performance:'channel-performance',basket:'channel-basket',monthly:'channel-monthly'}[oldTab];
  let metric=Object.hasOwn(trafficMetrics,params.get('metric'))?params.get('metric'):'impressions';
  let chartMetric=params.get('chartMetric')??params.get('monthlyMetric')??'all';
  let data,sequence=0,visibleRows=50,showZero=false;
  let monthPreset=page==='marketing'&&params.get('compare')==='calendar-month';
  let section=Object.hasOwn(tiktokSections,params.get('section'))?params.get('section'):'overview';
  const narrow=matchMedia('(max-width:759px)');
  // TikTok overview and creators use a month picker; the sources section keeps the date range.
  const rangeField=form.querySelector('.range-field');
  let monthField=null,monthSelect=null;
  if(page==='marketing'){
    monthField=document.createElement('label');
    monthField.className='month-field';
    monthField.hidden=true;
    monthField.innerHTML='<span class="filter-label">เดือน</span><select data-month-select data-icon="calendar" aria-label="เดือนของข้อมูล TikTok"></select>';
    const platformField=form.elements.namedItem('platform')?.closest('label');
    if(platformField) platformField.before(monthField);else form.append(monthField);
    monthSelect=monthField.querySelector('select');
    // Runs before the form's own change listener, which submits the form.
    monthSelect.addEventListener('change',()=>{
      const picked=months().find(m=>m.month===monthSelect.value);
      if(!picked) return;
      form.elements.from.value=picked.from;
      form.elements.to.value=picked.to;
      monthPreset=true;
    });
  }
  const tiktok=()=>page==='marketing'&&data?.period?.platform==='TikTok';
  const months=()=>marketingMonths(data?.availablePeriods);
  const monthly=()=>tiktok()&&section!=='sources';
  const currentMonth=()=>months().find(m=>m.from===data.period.from&&m.to===data.period.to);
  function syncPicker(){
    if(!monthField) return;
    const on=monthly();
    monthField.hidden=!on;
    if(rangeField) rangeField.hidden=on;
    if(!on) return;
    const options=months(),current=currentMonth();
    monthSelect.innerHTML=options.map(m=>`<option value="${m.month}">${escapeHtml(m.label)}${m.complete?'':' · '+escapeHtml(m.reach)}</option>`).join('');
    if(current) monthSelect.value=current.month;
    syncDropdown(monthSelect);
  }
  const sectionBar=()=>`<nav class="detail-tabs tiktok-sections desktop-detail" aria-label="ส่วนของรายงาน TikTok">${Object.entries(tiktokSections).map(([key,name])=>
    `<button type="button" data-section="${key}" aria-pressed="${key===section}">${name}</button>`).join('')}</nav>`;
  function overviewAsOf(){
    const current=currentMonth();
    if(!current) return '';
    return `<div class="data-asof-box"><p class="meta data-asof"><span>ข้อมูลจากไฟล์สถิติ TikTok</span> ${escapeHtml(current.label)} · ${current.complete?'<span>ครบเดือน</span>':
      `<span>ข้อมูล</span> ${escapeHtml(current.reach)} <span>(ยังไม่ครบเดือน)</span>`}</p>
      <p class="meta data-asof">ยอดและออเดอร์ในส่วนนี้นับตามระบบ TikTok (นับรายสินค้า รวมออเดอร์ที่ยกเลิกภายหลัง) ยอดจากออเดอร์จริงดูที่แท็บยอดตามที่มา</p></div>`;
  }

  function draw(focus) {
    if (!data) return;
    const openDetails=['.traffic-values','[data-marketing-notes]'].filter(selector=>root.querySelector(selector)?.open);
    const settingsAvailable=true;
    syncPicker();
    const view=tiktok()&&!narrow.matches?section:'overview';
    if(tiktok()&&view!=='overview'){
      root.innerHTML=sectionBar()+'<div class="tiktok-section" data-tiktok-section></div>';
      const host=root.querySelector('[data-tiktok-section]');
      if(view==='sources') drawSources(host,data.period,signal);
      else drawCreatorSection(host,(currentMonth()?.month)??data.period.to.slice(0,7),signal);
      if(focus==='section') root.querySelector('[data-section][aria-pressed="true"]')?.focus();
      return;
    }
    root.innerHTML=(tiktok()?sectionBar()+overviewAsOf():'')+render(page,data,tab,metric,visibleRows,settingsAvailable,showZero,chartMetric);
    installTrafficTooltips(root);
    if(focus==='section') root.querySelector('[data-section][aria-pressed="true"]')?.focus();
    if(page==='marketing'&&data.period?.platform==='Shopee') drawShopeeAffiliates(root,data.period,signal);
    const category=root.querySelector('[data-category-contribution]');
    if(category){
      const groups=data.categoryRollups.filter(row=>row.salesCents!==0).map(row=>({...row,channel:row.category}));
      drawContribution(category,groups,null,{showUnits:true,label:categoryLabel,groupColor:row=>categoryColors[row.channel]??'#52525b',group:'หมวดหมู่'});
    }
    for(const selector of openDetails){
      const details=root.querySelector(selector);
      if(details) details.open=true;
    }
    if(focus==='zero') root.querySelector('[data-show-zero]')?.focus();
    if (focus==='tab') root.querySelector('[aria-pressed="true"]')?.focus();
    if (focus==='more') (root.querySelector('[data-more]')??root.querySelector('.table-wrap'))?.focus();
    if(focus==='metric'||focus==='chart') queueMicrotask(()=>focusControl(root.querySelector(focus==='metric'?'#traffic-metric':'#traffic-chart-metric')));
  }
  function urlState() {
    if (!data) return;
    const query=new URLSearchParams(data.period);
    if (tab) query.set('tab',tab);
    if (page==='marketing'&&data.period.platform==='TikTok'&&section!=='overview') query.set('section',section);
    if(sku) query.set('sku',sku);
    if (page==='marketing') {
      query.set('metric',metric);
      if(chartMetric!=='all') query.set('chartMetric',chartMetric);
      if (monthPreset) query.set('compare','calendar-month');
    }
    history.replaceState(history.state,'',location.pathname+'?'+query);
  }
  // Overview and creators show whole files: move a free date range to the month that holds its end.
  function monthTarget(){
    if(!monthly()||currentMonth()) return null;
    const options=months();
    return options.find(m=>m.month===data.period.to.slice(0,7))??options[0]??null;
  }
  async function load(query,{snap=true}={}) {
    const run=++sequence;
    status.textContent='กำลังโหลดรายงาน';
    try {
      const value=await request('/api/'+page+'?'+query);
      if (signal.aborted||run!==sequence) return;
      data=value;
      const target=snap?monthTarget():null;
      if(target){
        monthPreset=true;
        return load(new URLSearchParams({...data.period,from:target.from,to:target.to,compare:'calendar-month'}),{snap:false});
      }
      if(page==='marketing'&&!['all','clicks',data.period.platform==='Shopee'?'visitors':'impressions'].includes(chartMetric)) chartMetric='all';
      visibleRows=50;
      for (const [key,result] of Object.entries(data.period)) {
        const field=form.elements.namedItem(key);
        if (field) field.value=result;
      }
      draw();
      urlState();
      if(run===1&&legacySection&&oldTab!=='performance') root.querySelector('#'+legacySection)?.scrollIntoView();
      form.dataset.appliedPeriod=new URLSearchParams(data.period).toString();
      form.dispatchEvent(new CustomEvent('zadi:period',{detail:data.period}));
      status.textContent='';
      if(product) await mountProductDetail(product,data.period,sku,()=>!signal.aborted&&run===sequence);
    } catch (error) {
      if (signal.aborted||run!==sequence) return;
      data=null;
      root.replaceChildren();
      status.textContent=error.message||'โหลดรายงานไม่สำเร็จ';
    }
  }
  root.addEventListener('click',event=>{
    const choice=event.target.closest('button[data-section]');
    if(choice){
      section=choice.dataset.section;
      const target=monthTarget();
      if(target){
        monthPreset=true;
        load(new URLSearchParams({...data.period,from:target.from,to:target.to,compare:'calendar-month'}),{snap:false});
      } else draw('section');
      urlState();
      return;
    }
    const button=event.target.closest('button[data-tab],button[data-more],button[data-show-zero]');
    if (!button) return;
    if(button.hasAttribute('data-show-zero')){
      showZero=!showZero;
      draw('zero');
      return;
    }
    if (button.hasAttribute('data-more')) {
      visibleRows+=50;
      draw('more');
      return;
    }
    tab=button.dataset.tab;
    visibleRows=50;
    draw('tab');
    urlState();
  });
  root.addEventListener('change',event=>{
    if(event.target.id==='traffic-chart-metric'){
      chartMetric=event.target.value;
      draw('chart');
      urlState();
      return;
    }
    if (event.target.id!=='traffic-metric') return;
    metric=event.target.value;
    draw('metric');
    urlState();
  });
  if(page==='marketing') form.addEventListener('zadi:range',event=>{
    monthPreset=event.detail.preset==='month'||event.detail.preset==='previous';
  });
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const query=new URLSearchParams(new FormData(form));
    if (monthPreset) query.set('compare','calendar-month');
    load(query);
  });
  for (const [key,value] of params) {
    const field=form.elements.namedItem(key);
    if(field){field.value=value;syncDropdown(field);}
  }
  return load(params);
}
