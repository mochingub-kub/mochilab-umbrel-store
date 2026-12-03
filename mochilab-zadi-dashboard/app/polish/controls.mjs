import {controlIcon} from './report-icons.mjs';
import {channelLabel} from './dropdown.mjs';
import {installRange} from './range-picker.mjs';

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
function attach(form,signal){
  const order=form.id==='filters',main=form.closest('main');
  const returnPoint=document.createComment('Filter form position');
  form.before(returnPoint);
  form.classList.add('shared-filter-form');
  const range=installRange(form,{presets:options,presetRange,today:todayBangkok,signal,order});
  for(const label of form.querySelectorAll('label')){
    const input=label.querySelector('select');
    if(input) label.dataset.field=input.name;
    const caption=label.firstChild;
    if(caption?.nodeType===Node.TEXT_NODE&&caption.textContent.trim()){
      caption.replaceWith(text('span','filter-label',caption.textContent.trim()));
    } else if(label.firstElementChild?.tagName==='SPAN') label.firstElementChild.classList.add('filter-label');
  }
  const mobile=button(order?'ค้นหา':'ช่วงวันที่และตัวกรอง','mobile-filter-toggle');
  mobile.setAttribute('aria-haspopup','dialog');
  mobile.setAttribute('aria-controls','report-filter-sheet');
  const current=text('span','filter-scope');
  if(order) mobile.replaceChildren(text('span','filter-toggle-label','ค้นหา'),current);
  else mobile.replaceChildren(current);
  mobile.insertAdjacentHTML('afterbegin',controlIcon(order?'search':'calendar'));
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
  sheet.addEventListener('close',()=>{range.hide();if(narrow.matches) mobile.focus();});
  narrow.addEventListener('change',layout,{signal});
  function refresh(period){
    const start=summaryDay(period.from),end=summaryDay(period.to);
    const area=period.platform==='TikTok'?'TikTok Shop':
      period.channel?channelLabel(period.channel):period.platform??'';
    const text=[start&&end?(start===end?start:start+'–'+end):'',area].filter(Boolean).join(' · ');
    current.textContent=text||'ช่วงวันที่และตัวกรอง';
    mobile.setAttribute('aria-label',(order?'ค้นหาออเดอร์':'เปิดตัวกรอง')+' '+text);
    range.sync(period);
  }
  form.addEventListener('zadi:period',event=>{
    refresh(event.detail);
    main.dispatchEvent(new CustomEvent('zadi:period',{detail:event.detail}));
  });
  form.addEventListener('zadi:dropdown-close',()=>form.requestSubmit());
  form.addEventListener('change',event=>{
    if(event.target.matches('select,input[type=search]')) form.requestSubmit();
  });
  const from=form.elements.from,to=form.elements.to;
  const observer=new MutationObserver(()=>{
    if(form.dataset.appliedPeriod) return;
    refresh({from:from.value,to:to.value,channel:form.elements.channel?.value,platform:form.elements.platform?.value});
  });
  signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
  for(const field of [from,to]) observer.observe(field,{attributes:true,attributeFilter:['value']});
  refresh({from:from.value,to:to.value,channel:form.elements.channel?.value,platform:form.elements.platform?.value});
  layout();
}
export function enhanceControls(root,signal){
  for(const form of root.querySelectorAll('.live-filters,#filters')) attach(form,signal);
}
