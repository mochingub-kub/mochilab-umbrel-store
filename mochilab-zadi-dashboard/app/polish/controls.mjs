import './dates.mjs';

const shortDate=new Intl.DateTimeFormat('th-TH',{day:'numeric',month:'short',timeZone:'UTC'});
const todayBangkok=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok'}).format(new Date());
const utc=(date,offset=0)=>new Date(Date.parse(date)+offset*86400000).toISOString().slice(0,10);
export function presetRange(key,anchor=todayBangkok()){
  const month=anchor.slice(0,7)+'-01',before=utc(month,-1);
  if(key==='previous') return {from:before.slice(0,7)+'-01',to:before};
  if(key==='month') return {from:month,to:anchor};
  return {from:utc(anchor,key==='7'?-6:-29),to:anchor};
}
const options=[['7','7 วัน'],['30','30 วัน'],['month','เดือนนี้'],['previous','เดือนก่อน']];
const text=(tag,klass,content)=>{
  const node=document.createElement(tag);
  node.className=klass;
  if(content) node.textContent=content;
  return node;
};
function button(label,klass){
  const node=text('button',klass,label);
  node.type='button';
  return node;
}
const summaryDay=value=>value?shortDate.format(new Date(value+'T00:00:00Z')):'';
function attach(form){
  const order=form.id==='filters',main=form.closest('main');
  const returnPoint=document.createComment('Filter form position');
  form.before(returnPoint);
  form.classList.add('shared-filter-form');
  const presets=text('div','presets');
  presets.setAttribute('role','group');
  presets.setAttribute('aria-label','ช่วงวันที่');
  for(const [key,label] of options){
    const option=button(label,'preset');
    option.dataset.preset=key;
    option.setAttribute('aria-pressed','false');
    presets.append(option);
  }
  const custom=button('กำหนดเอง','preset preset-custom');
  custom.setAttribute('aria-expanded','false');
  presets.append(custom);
  form.prepend(presets);
  const fields=[...form.querySelectorAll('.be-date')];
  for(const label of form.querySelectorAll('label')){
    const caption=label.firstChild;
    if(caption?.nodeType===Node.TEXT_NODE&&caption.textContent.trim()){
      caption.replaceWith(text('span','filter-label',caption.textContent.trim()));
    } else if(label.firstElementChild?.tagName==='SPAN') label.firstElementChild.classList.add('filter-label');
  }
  function showDates(open){
    form.classList.toggle('custom-dates',open);
    custom.setAttribute('aria-expanded',String(open));
  }
  custom.addEventListener('click',()=>{
    const open=!form.classList.contains('custom-dates');
    showDates(open);
    if(open) fields[0]?.querySelector('input[type=text]')?.focus();
  });
  presets.addEventListener('click',event=>{
    const key=event.target.closest('[data-preset]')?.dataset.preset;
    if(!key) return;
    const period=presetRange(key);
    for(const [name,value] of Object.entries(period)) form.elements[name].value=value;
    showDates(false);
    requestAnimationFrame(()=>form.requestSubmit());
  });

  const mobile=button(order?'ค้นหา':'ช่วงวันที่และตัวกรอง','mobile-filter-toggle');
  mobile.setAttribute('aria-haspopup','dialog');
  mobile.setAttribute('aria-controls','report-filter-sheet');
  const current=text('span','filter-scope');
  if(order) {
    const label=text('span','filter-toggle-label','ค้นหา');
    mobile.replaceChildren(label,current);
  } else {
    const chev=text('span','filter-chevron','⌄');
    chev.setAttribute('aria-hidden','true');
    mobile.replaceChildren(current,chev);
  }
  if(order) returnPoint.before(mobile);else main.append(mobile);
  const sheet=text('dialog','filter-sheet');
  sheet.id='report-filter-sheet';
  sheet.setAttribute('aria-labelledby','filter-sheet-title');
  const heading=text('div','filter-sheet-head');
  const title=text('h2','',order?'ค้นหาออเดอร์':'ช่วงวันที่และตัวกรอง');
  title.id='filter-sheet-title';
  const close=button('ปิด','filter-close');
  heading.append(title,close);
  sheet.append(heading);
  main.append(sheet);
  const narrow=matchMedia('(max-width:759px)');
  function layout(){
    if(narrow.matches) sheet.append(form);
    else {
      if(sheet.open) sheet.close();
      returnPoint.after(form);
    }
  }
  mobile.addEventListener('click',()=>{
    if(narrow.matches) sheet.showModal();
  });
  close.addEventListener('click',()=>sheet.close());
  sheet.addEventListener('close',()=>{if(narrow.matches) mobile.focus();});
  narrow.addEventListener('change',layout);
  function refresh(period){
    const start=summaryDay(period.from),end=summaryDay(period.to);
    const area=period.platform==='TikTok'?'TikTok Shop':
      period.channel==='all'?'ทุกช่องทาง':period.channel??period.platform??'';
    const text=[start&&end?(start===end?start:start+'–'+end):'',area].filter(Boolean).join(' · ');
    current.textContent=text||'ช่วงวันที่และตัวกรอง';
    mobile.setAttribute('aria-label',(order?'ค้นหาออเดอร์':'เปิดตัวกรอง')+' '+text);
    let isPreset=false;
    for(const item of presets.querySelectorAll('[data-preset]')){
      const value=presetRange(item.dataset.preset);
      const selected=value.from===period.from&&value.to===period.to;
      item.setAttribute('aria-pressed',String(selected));
      isPreset||=selected;
    }
    const customPeriod=!isPreset&&start&&end?(start===end?start:start+'–'+end):'';
    if(customPeriod) custom.dataset.range=customPeriod;
    else delete custom.dataset.range;
  }
  form.addEventListener('zadi:period',event=>{
    refresh(event.detail);
    if(sheet.open) sheet.close();
  });
  const from=form.elements.from,to=form.elements.to;
  const observer=new MutationObserver(()=>{
    if(form.dataset.appliedPeriod) return;
    refresh({from:from.value,to:to.value,channel:form.elements.channel?.value,platform:form.elements.platform?.value});
  });
  for(const field of [from,to]) observer.observe(field,{attributes:true,attributeFilter:['value']});
  refresh({from:from.value,to:to.value,channel:form.elements.channel?.value,platform:form.elements.platform?.value});
  layout();
}
if(typeof document!=='undefined'){
  for(const form of document.querySelectorAll('.live-filters,#filters')) attach(form);
  for(const more of document.querySelectorAll('.nav-more')){
    document.addEventListener('click',event=>{if(more.open&&!more.contains(event.target)) more.open=false;});
    more.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&more.open){more.open=false;more.querySelector('summary').focus();}
    });
  }
}
