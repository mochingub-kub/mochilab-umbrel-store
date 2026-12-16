import {syncDropdown} from '/polish/dropdown.mjs';
import {request} from '/polish/api-client.mjs';
import {presetRange} from '/polish/controls.mjs';
import {installRange} from '/polish/range-picker.mjs';
import {thaiDate} from '/polish/dates.mjs';
import {money} from '/polish/money.mjs';
import {esc} from '/phase3/data-view.mjs';

const channels=[['Shopee','Shopee'],['TikTok','TikTok Shop'],['Facebook','Facebook'],['Lazada','Lazada'],
  ['Thaimart','Thaimart'],['LINE','LINE'],['EVE AND BOY','EVE AND BOY'],['Other','อื่น ๆ']];
const channelName=value=>channels.find(([key])=>key===value)?.[1]??value;
const weekday=['จ.','อ.','พ.','พฤ.','ศ.','ส.','อา.'];
const monthTitle=new Intl.DateTimeFormat('th-TH',{month:'long',year:'numeric',timeZone:'UTC'});
const count=new Intl.NumberFormat('th-TH');
const today=()=>presetRange('7').to;
const date=value=>new Date(value+'T00:00:00Z');
const iso=value=>value.toISOString().slice(0,10);
const offset=(start,days)=>iso(new Date(+date(start)+days*86400000));
const label=(item,now)=>item.from>now?'กำลังจะเริ่ม':item.to<now?'จบแล้ว':'กำลังจัด';
const range=item=>thaiDate(item.from)+' – '+thaiDate(item.to);
const writeHeaders={'Content-Type':'application/json','X-Zadi-Campaign':'1'};

function monthGrid({month,items,today}) {
  const first=month+'-01', d=date(first);
  const start=offset(first,-(d.getUTCDay()+6)%7);
  d.setUTCMonth(d.getUTCMonth()+1,0);
  const last=iso(d);
  const weeks=Math.ceil((+date(last)-+date(start)+86400000)/604800000);
  const blocks=Array.from({length:weeks},(_,week)=>{
    const from=offset(start,week*7),to=offset(from,6);
    const bands=items.filter(item=>item.from<=to&&item.to>=from).slice(0,6);
    const hidden=items.filter(item=>item.from<=to&&item.to>=from).length-bands.length;
    return `<div class="campaign-week">
      <div class="campaign-week-grid">${Array.from({length:7},(_,i)=>{
        const day=offset(from,i);
        return `<div ${day===today?'data-today':''}${day.slice(0,7)!==month?' data-outside':''}>${Number(day.slice(8,10))}</div>`;
      }).join('')}</div>
      ${bands.map(item=>{
        const a=Math.max(0,(+date(item.from)-+date(from))/86400000),b=Math.min(6,(+date(item.to)-+date(from))/86400000);
        return `<div class="campaign-band"><button type="button" data-campaign="${esc(item.id)}" style="grid-column:${a+1}/${b+2}"
           title="${esc(item.name)} · ${esc(channelName(item.channel))}"><span translate="no">${esc(item.name)}</span><small>${esc(channelName(item.channel))}</small></button></div>`;
      }).join('')}
      ${hidden?`<div class="trend-note">อีก ${hidden} แคมเปญ · ดูในรายการด้านล่าง</div>`:''}
    </div>`;
  });
  return `<div class="campaign-weekdays" aria-hidden="true">${weekday.map(name=>`<span>${name}</span>`).join('')}</div>${blocks.join('')}`;
}

function listView(items,today) {
  if(!items.length) return '';
  return `<ul class="campaign-list">${items.map(item=>`<li>
    <div><button type="button" class="campaign-name desktop-feature" data-campaign="${esc(item.id)}" translate="no">${esc(item.name)}</button>
      <strong class="phone-campaign-name" translate="no">${esc(item.name)}</strong><small>${esc(channelName(item.channel))} · ${esc(range(item))}</small></div>
    <span class="campaign-state">${label(item,today)}</span>
  </li>`).join('')}</ul>`;
}

function detailView({item,windows,overlap},today) {
  const headings={before:'ก่อนแคมเปญ',during:'ระหว่างแคมเปญ',after:'หลังแคมเปญ'};
  const baseline=windows.before;
  const growth=new Intl.NumberFormat('th-TH',{style:'percent',maximumFractionDigits:1,signDisplay:'exceptZero'});
  function relative(window){
    if(!baseline||!window||baseline.salesCents==null||window.salesCents==null) return '';
    const diff=window.salesCents-baseline.salesCents;
    const signed=diff===0?money(diff):(diff>0?'+':'−')+money(Math.abs(diff));
    const complete=baseline.observedDays===baseline.days&&window.observedDays===window.days&&window.period.to<=today;
    const label=complete?'เทียบช่วงก่อน':'ผลต่างเฉพาะวันที่พบข้อมูล';
    return `<p class="trend-note">${label} ${signed}${complete&&baseline.salesCents>0?' · '+growth.format(diff/baseline.salesCents):''}</p>`;
  }
  return `<article class="panel campaign-detail">
    <div class="campaign-heading"><div><h2 translate="no">${esc(item.name)}</h2><p class="trend-note">${esc(channelName(item.channel))} · ${range(item)}</p></div>
      <button type="button" class="campaign-control" data-edit>แก้ไข</button></div>
    <p class="trend-note">${item.skus.length?'SKU ในโปรโมชัน · '+esc(item.skus.join(', ')):'ทุกสินค้าในช่องทาง'}</p>
    ${item.notes?`<p class="campaign-notes">${esc(item.notes)}</p>`:''}
    ${overlap.length?`<p class="report-empty">ช่วงซ้อนกับ ${esc(overlap.map(c=>c.name).join(', '))}</p>`:''}
    <div class="campaign-periods">${Object.entries(windows).map(([key,win])=>`<div>
      <h3>${headings[key]}</h3>${win?`<p class="trend-note">${range(win.period)} · พบข้อมูล ${win.observedDays}/${win.days} วัน</p>
      <strong>${money(win.salesCents)}</strong><p class="trend-note">${win.units==null?'—':count.format(win.units)} ชิ้น${win.estimate?' · ประมาณการ':''}</p>
      ${key!=='before'?relative(win):''}
      ${win.period.to>today?`<p class="trend-note">${win.period.from>today?'ยังไม่ถึงช่วงนี้':'ช่วงนี้ยังไม่ครบ'}</p>`:''}`:'<p class="trend-note">—</p>'}
      </div>`).join('')}</div>
    <p class="shared-scope">เห็นยอดตามวันที่พบข้อมูล · ผลต่างอาจมาจากหลายปัจจัย</p>
    <details class="campaign-archive"><summary>เก็บแคมเปญถาวร</summary><p class="trend-note">รายการจะออกจากปฏิทิน</p>
      <button type="button" class="campaign-control" data-archive>ยืนยันเก็บถาวร</button></details>
  </article>`;
}

export function mount(main,signal) {
  const desktop=matchMedia('(min-width:760px)');
  const status=main.querySelector('[data-campaign-status]');
  const calendar=main.querySelector('[data-calendar]');
  const list=main.querySelector('[data-campaign-list]');
  const empty=main.querySelector('[data-campaign-empty]');
  const add=main.querySelector('.campaign-heading [data-new]');
  const detail=main.querySelector('[data-campaign-detail]');
  const heading=main.querySelector('[data-month]');
  const channel=main.querySelector('[data-calendar-channel]');
  const dialog=main.querySelector('.campaign-editor');
  const form=dialog.querySelector('form');
  const editStatus=form.querySelector('[data-edit-status]');
  const picks=form.querySelector('[data-sku-picks]');
  const search=form.querySelector('[data-sku-search]');
  const selectOptions=channels.map(([key,name])=>`<option value="${esc(key)}">${esc(name)}</option>`).join('');
  form.elements.channel.innerHTML=selectOptions;
  const datePicker=installRange(form,{presets:[],presetRange,today,signal,maximum:366,id:'campaign-dates',
    onApply:period=>datePicker.sync(period)});
  const dates=form.querySelector('[data-campaign-dates]');
  dates.prepend(form.querySelector('.range-field'));
  dates.append(form.querySelector('.range-panel'));
  const locationParams=new URLSearchParams(location.search);
  let month=locationParams.get('month')??today().slice(0,7);
  let requested=locationParams.get('campaign');
  channel.value=locationParams.get('channel')??'all';
  if(!channel.value) channel.value='all';
  let data,active,editing,selected=new Set(),catalog,sequence=0,selectedRun=0;

  async function load(){
    const id=++sequence;
    selectedRun++;
    active=null;
    detail.replaceChildren();
    status.textContent='กำลังโหลดแคมเปญ';
    try{
      data=await request('/api/campaigns?'+new URLSearchParams({month,channel:channel.value}));
      if(signal.aborted||id!==sequence) return;
      month=data.month;
      channel.value=data.channel;
      heading.textContent=monthTitle.format(date(month+'-01'));
      main.dispatchEvent(new CustomEvent('zadi:period',{detail:{month,channel:data.channel}}));
      calendar.innerHTML=monthGrid(data);
      list.innerHTML=listView(data.items,data.today);
      empty.hidden=Boolean(data.items.length);
      add.hidden=!empty.hidden;
      const target=data.items.find(item=>item.id===requested);
      requested=null;
      history.replaceState(history.state,'',location.pathname+'?'+new URLSearchParams({
        month,channel:channel.value,...(target?{campaign:target.id}:{})
      }));
      status.textContent='';
      if(target&&desktop.matches) await choose(target.id);
      if(target&&!desktop.matches) list.querySelector('[data-campaign="'+target.id+'"]')?.scrollIntoView();
    }catch(error){
      if(!signal.aborted&&id===sequence) {calendar.replaceChildren();list.replaceChildren();empty.hidden=true;add.hidden=false;status.textContent=error.message;}
    }
  }
  async function choose(id){
    if(!desktop.matches) return;
    const token=++selectedRun;
    status.textContent='กำลังโหลดรายละเอียด';
    try{
      const result=await request('/api/campaigns/'+encodeURIComponent(id));
      if(signal.aborted||token!==selectedRun) return;
      active=result;
      detail.innerHTML=detailView(result,data.today);
      detail.querySelector('h2').tabIndex=-1;
      detail.querySelector('h2').focus();
      status.textContent='';
    }catch(error){
      if(!signal.aborted&&token===selectedRun) status.textContent=error.message;
    }
  }
  function showPicks(){
    const term=search.value.trim().toLocaleLowerCase('th-TH');
    const rows=(catalog??[]).filter(item=>[item.sku,item.name].some(value=>value.toLocaleLowerCase('th-TH').includes(term)));
    const all=[...selected].filter(sku=>!rows.some(row=>row.sku===sku)).map(sku=>({sku,name:'เลือกไว้'})).concat(rows);
    picks.innerHTML=all.length?all.map(({sku,name})=>`<label><input type="checkbox" data-sku="${esc(sku)}" ${selected.has(sku)?'checked':''}>
      <span>${esc(sku)} · ${esc(name)}</span></label>`).join(''):'<p class="trend-note">ไม่พบ SKU</p>';
    form.querySelector('[data-sku-summary]').textContent=selected.size?`เลือก ${selected.size} SKU`:'ทุกสินค้าในช่องทาง';
  }
  async function edit(item=null){
    if(!desktop.matches||dialog.open) return;
    editing=item;
    selected=new Set(item?.skus??[]);
    form.reset();
    search.value='';
    form.elements.name.value=item?.name??'';
    form.elements.channel.value=item?.channel??(channel.value==='all'?'Shopee':channel.value.split(',')[0]);
    syncDropdown(form.elements.channel);
    form.elements.from.value=item?.from??(month===today().slice(0,7)?today():month+'-01');
    form.elements.to.value=item?.to??form.elements.from.value;
    form.elements.notes.value=item?.notes??'';
    datePicker.hide();
    datePicker.sync({from:form.elements.from.value,to:form.elements.to.value});
    editStatus.textContent='';
    showPicks();
    dialog.showModal();
    if(!catalog){
      try{catalog=(await request('/api/campaigns/catalog')).items;if(!signal.aborted&&dialog.open) showPicks();}
      catch(error){if(!signal.aborted&&dialog.open) editStatus.textContent=error.message;}
    }
  }
  search.addEventListener('input',showPicks);
  picks.addEventListener('change',event=>{
    const {sku}=event.target.dataset;
    if(!sku) return;
    if(event.target.checked) selected.add(sku);else selected.delete(sku);
    form.querySelector('[data-sku-summary]').textContent=selected.size?`เลือก ${selected.size} SKU`:'ทุกสินค้าในช่องทาง';
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(!desktop.matches) return;
    const submit=form.querySelector('[type=submit]');
    submit.disabled=true;
    editStatus.textContent='กำลังบันทึก';
    try{
      const id=editing?.id;
      const payload={...Object.fromEntries(new FormData(form)),skus:[...selected],revision:editing?.revision};
      const saved=await request('/api/campaigns'+(id?'/'+encodeURIComponent(id):''),{
        method:id?'PUT':'POST',headers:writeHeaders,body:JSON.stringify(payload)
      });
      if(signal.aborted) return;
      dialog.close();
      month=saved.from.slice(0,7);
      if(channel.value!=='all'&&!channel.value.split(',').includes(saved.channel)) {
        channel.value=channel.value+','+saved.channel;
      }
      await load();
      await choose(saved.id);
    }catch(error){if(!signal.aborted) editStatus.textContent=error.message;}
    finally{submit.disabled=false;}
  });
  main.addEventListener('click',async event=>{
    const button=event.target.closest('button');
    if(!button) return;
    const {shift,campaign}=button.dataset;
    if(shift){
      const value=date(month+'-01');
      value.setUTCMonth(value.getUTCMonth()+Number(shift));
      month=iso(value).slice(0,7);
      return load();
    }
    if(campaign) return choose(campaign);
    if(button.hasAttribute('data-new')) return edit();
    if(button.hasAttribute('data-edit')&&active) return edit(active.item);
    if(button.hasAttribute('data-editor-close')) return dialog.close();
    if(button.hasAttribute('data-archive')&&active&&desktop.matches){
      button.disabled=true;
      try{
        const {id,revision}=active.item;
        await request('/api/campaigns/'+encodeURIComponent(id)+'/archive',{
          method:'POST',headers:writeHeaders,body:JSON.stringify({revision})
        });
        if(!signal.aborted) await load();
      }catch(error){if(!signal.aborted) status.textContent=error.message;}
      finally{button.disabled=false;}
    }
  });
  desktop.addEventListener('change',event=>{if(!event.matches&&dialog.open) dialog.close();},{signal});
  channel.addEventListener('zadi:dropdown-close',load);
  return load();
}
