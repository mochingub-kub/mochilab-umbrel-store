import {drawContribution} from '/polish/trends.mjs';
import {installTrafficTooltips} from '/polish/marketing-chart.mjs';
import {categoryLabel} from '/polish/categories.mjs';
import {mountProductDetail} from './product-page.mjs';
import {focusControl,syncDropdown} from '/polish/dropdown.mjs';
import {request} from '/polish/api-client.mjs';
import {thaiDate} from '/polish/dates.mjs';
import {render,tabs,trafficMetrics} from './analytics-view.mjs';

const categoryColors={skincare:'#c2410c',makeup:'#0f766e',perfume:'#6d28d9',free_gift:'#1d4ed8'};

const creatorMoney=new Intl.NumberFormat('th-TH',{style:'currency',currency:'THB',maximumFractionDigits:0});
const creatorCount=new Intl.NumberFormat('th-TH');
const viaNames={'Product cards':'การ์ดสินค้า',LIVE:'LIVE',Videos:'วิดีโอ',Showcase:'Showcase',Other:'อื่น ๆ'};
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let creatorRequest=0;
// TikTok sales by order source and creator (KOL/KOC), from the TikTok order export.
async function drawCreators(root,period,signal){
  const id=++creatorRequest;
  const panel=document.createElement('section');
  panel.className='panel detail-panel creator-panel';
  panel.innerHTML='<h2>ยอดขาย TikTok ตามที่มาและครีเอเตอร์</h2><p class="meta">กำลังโหลด</p>';
  (root.querySelector('.marketing-breakdown')??root).before(panel);
  try{
    const data=await request('/api/tiktok-creators?'+new URLSearchParams({from:period.from,to:period.to}));
    if(signal.aborted||id!==creatorRequest) return;
    const {rows,totals}=data;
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
      unknown?'ไม่ทราบที่มา = ออเดอร์ที่ยังไม่มีไฟล์คำสั่งซื้อ TikTok ที่มีคอลัมน์ Order Channel ให้อัปโหลดไฟล์คำสั่งซื้อจาก TikTok Seller Center ช่วงเดียวกันเพื่อเติมที่มา':''
    ].filter(Boolean);
    panel.innerHTML=`<h2>ยอดขาย TikTok ตามที่มาและครีเอเตอร์</h2>
      ${rows.length?`<p class="meta"><span>ยอดขายรวม</span> ${creatorMoney.format(totals.salesCents/100)} · <span>ออเดอร์ที่มียอด</span> ${creatorCount.format(totals.orders)} · <span>ครีเอเตอร์</span> ${creatorCount.format(totals.creators)}</p>`:''}
      ${body}${rows.length?notes.map(note=>`<p class="meta creator-note">${note}</p>`).join(''):''}`;
    let last=panel;
    for(const file of data.affiliate??[]){
      const section=document.createElement('section');
      section.className='panel detail-panel creator-panel affiliate-totals';
      section.innerHTML=affiliateTotals(file);
      last.after(section);last=section;
    }
    if(data.creatorList) drawCreatorList(last,data.creatorList);
  }catch(error){
    if(!signal.aborted&&id===creatorRequest) panel.innerHTML='<h2>ยอดขาย TikTok ตามที่มาและครีเอเตอร์</h2><p class="report-empty">'+escapeHtml(error.message||'โหลดรายงานไม่สำเร็จ')+'</p>';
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
const creatorSorts={gmvCents:'ยอดขาย',videoViews:'ยอดดูวิดีโอ',impressions:'ยอดการแสดงผลสินค้า',ctr:'CTR',sampleContent:'คอนเทนต์จากตัวอย่าง',videos:'จำนวนวิดีโอ'};
// Every creator in the TikTok Affiliate creator list, with filters, sort and search in the browser.
function drawCreatorList(after,list){
  const section=document.createElement('section');
  section.className='panel detail-panel creator-panel creator-list';
  after.after(section);
  const rows=list.rows;
  const sum=key=>rows.reduce((total,row)=>total+(row[key]??0),0);
  let view='active',sort='gmvCents',query='',shown=25;
  const tiles=`<dl class="file-metrics creator-tiles">
    ${stat('ครีเอเตอร์ในไฟล์',count(rows.length))}
    ${stat('มีคนเห็นสินค้า',count(rows.filter(r=>r.impressions>0).length))}
    ${stat('ลงคลิปหรือไลฟ์',count(rows.filter(r=>r.videos>0||r.lives>0).length))}
    ${stat('มียอดขาย',count(rows.filter(creatorViews.sales.test).length))}
    ${stat('ยอดการแสดงผลสินค้า',count(sum('impressions')))}
    ${stat('ยอดดูวิดีโอ',count(sum('videoViews')))}
    ${stat('GMV จาก LIVE',baht(sum('liveGmvCents')))}
    ${stat('GMV จากวิดีโอ',baht(sum('videoGmvCents')))}
    ${stat('GMV จากการ์ดสินค้า',baht(sum('cardGmvCents')))}</dl>`;
  function table(){
    const q=query.trim().toLowerCase();
    // CTR on a tiny base is noise: rank it only from 1,000 impressions.
    const sortValue=r=>sort==='ctr'?(r.impressions>=1000?r.ctr??-1:-1):(r[sort]??-1);
    const picked=rows.filter(creatorViews[view].test).filter(r=>!q||r.creator.toLowerCase().includes(q))
      .sort((a,b)=>sortValue(b)-sortValue(a)||(b.impressions??0)-(a.impressions??0));
    const body=picked.slice(0,shown).map(r=>`<tr><th scope="row"><span translate="no">@${escapeHtml(r.creator)}</span></th>
      <td>${r.gmvCents?baht(r.gmvCents):'<span class="meta">—</span>'}</td><td>${count(r.orders)}</td><td>${r.refundCents?baht(r.refundCents):'<span class="meta">—</span>'}</td>
      <td>${count(r.impressions)}</td><td>${count(r.videoViews)}</td><td>${r.impressions>=1000?rate(r.ctr):r.impressions>0?`<span class="meta">${rate(r.ctr)}</span>`:'<span class="meta">—</span>'}</td>
      <td>${count(r.videos)} / ${count(r.lives)}</td><td>${count(r.samples)} / ${count(r.sampleContent)}</td><td>${r.commissionCents?baht(r.commissionCents):'<span class="meta">—</span>'}</td></tr>`).join('');
    return `<p class="meta"><span>แสดง</span> ${count(Math.min(shown,picked.length))} / ${count(picked.length)}</p>
      ${picked.length?`<div class="table-wrap creator-list-table"><table aria-label="ครีเอเตอร์ TikTok"><thead><tr><th scope="col">ครีเอเตอร์</th><th scope="col">ยอดขาย</th><th scope="col">ออเดอร์</th>
      <th scope="col">การคืนเงิน</th><th scope="col">ยอดการแสดงผลสินค้า</th><th scope="col">ยอดดูวิดีโอ</th><th scope="col">CTR</th><th scope="col">วิดีโอ / ไลฟ์</th>
      <th scope="col">ตัวอย่างที่ส่ง / คอนเทนต์</th><th scope="col">ค่าคอมมิชชั่นโดยประมาณ</th></tr></thead><tbody>${body}</tbody></table></div>`:'<p class="trend-note">ไม่มีครีเอเตอร์ตามตัวกรองนี้</p>'}
      ${picked.length>shown?'<button class="plain" type="button" data-creator-more>แสดงเพิ่ม</button>':''}`;
  }
  function draw(){
    section.innerHTML=`<h2>ครีเอเตอร์ Affiliate TikTok · ${list.files.map(f=>dateRange(f.from,f.to)).join(', ')}</h2>
      ${list.inside?'':'<p class="notice">ช่วงไฟล์นี้ไม่ตรงกับช่วงที่เลือก ตัวเลขเป็นของทั้งช่วงไฟล์</p>'}
      ${tiles}
      <div class="creator-controls"><div class="creator-chips" role="group" aria-label="ตัวกรองครีเอเตอร์">${Object.entries(creatorViews).map(([key,item])=>
        `<button type="button" class="chip${key===view?' active':''}" aria-pressed="${key===view}" data-creator-view="${key}">${item.label} <span class="meta">${count(rows.filter(item.test).length)}</span></button>`).join('')}</div>
      <label>เรียงตาม <select data-creator-sort>${Object.entries(creatorSorts).map(([key,label])=>`<option value="${key}"${key===sort?' selected':''}>${label}</option>`).join('')}</select></label>
      <label>ค้นหา <input type="search" data-creator-search value="${escapeHtml(query)}" placeholder="ชื่อครีเอเตอร์"></label></div>
      <div data-creator-table>${table()}</div>
      <p class="meta creator-note">ข้อมูลจากไฟล์รายชื่อครีเอเตอร์ของ TikTok · ยอดดูวิดีโอนับรวมคลิปเก่าที่ยังมีคนดูในช่วงนี้ · CTR = คลิกลิงก์สินค้า / ยอดการแสดงผลสินค้า · GMV ยังไม่หักยอดยกเลิกหรือคืนเงิน</p>`;
  }
  const redrawTable=()=>{section.querySelector('[data-creator-table]').innerHTML=table();};
  section.addEventListener('click',event=>{
    const chip=event.target.closest('[data-creator-view]');
    if(chip){view=chip.dataset.creatorView;shown=25;draw();return;}
    if(event.target.closest('[data-creator-more]')){shown+=50;redrawTable();}
  });
  section.addEventListener('change',event=>{if(event.target.matches('[data-creator-sort]')){sort=event.target.value;shown=25;redrawTable();}});
  section.addEventListener('input',event=>{if(event.target.matches('[data-creator-search]')){query=event.target.value;shown=25;redrawTable();}});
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

  function draw(focus) {
    if (!data) return;
    const openDetails=['.traffic-values','[data-marketing-notes]'].filter(selector=>root.querySelector(selector)?.open);
    const settingsAvailable=true;
    root.innerHTML=render(page,data,tab,metric,visibleRows,settingsAvailable,showZero,chartMetric);
    installTrafficTooltips(root);
    if(page==='marketing'&&data.period?.platform==='TikTok') drawCreators(root,data.period,signal);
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
    if(sku) query.set('sku',sku);
    if (page==='marketing') {
      query.set('metric',metric);
      if(chartMetric!=='all') query.set('chartMetric',chartMetric);
      if (monthPreset) query.set('compare','calendar-month');
    }
    history.replaceState(history.state,'',location.pathname+'?'+query);
  }
  async function load(query) {
    const run=++sequence;
    status.textContent='กำลังโหลดรายงาน';
    try {
      const value=await request('/api/'+page+'?'+query);
      if (signal.aborted||run!==sequence) return;
      data=value;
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
