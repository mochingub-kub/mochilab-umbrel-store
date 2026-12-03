import {controlIcon} from './report-icons.mjs';

const oneDay=86400000;
const yearMonth=new Intl.DateTimeFormat('th-TH-u-ca-buddhist',{month:'long',year:'numeric',timeZone:'UTC'});
const fullDate=new Intl.DateTimeFormat('th-TH-u-ca-buddhist',{dateStyle:'long',timeZone:'UTC'});
const shortDate=new Intl.DateTimeFormat('th-TH-u-ca-buddhist',{day:'numeric',month:'short',timeZone:'UTC'});
const weekdays=['จ.','อ.','พ.','พฤ.','ศ.','ส.','อา.'];
const date=iso=>new Date(iso+'T00:00:00Z');
const iso=value=>value.toISOString().slice(0,10);
const monthStart=value=>value.slice(0,7)+'-01';
const shiftDay=(value,days)=>iso(new Date(date(value).getTime()+days*oneDay));
const shiftMonth=(value,months)=>{
  const target=date(monthStart(value));
  target.setUTCMonth(target.getUTCMonth()+months);
  return iso(target);
};
const label=value=>value?shortDate.format(date(value)):'';
const word=(tag,klass,content)=>{
  const node=document.createElement(tag);
  node.className=klass;
  if(content) node.textContent=content;
  return node;
};
function button(label,klass=''){
  const node=word('button',klass,label);
  node.type='button';
  return node;
}

export function installRange(form,{presets,presetRange,today,signal,order,id='report-date-calendar',
  label:fieldLabel='ช่วงวันที่',maximum=form.closest('main').id==='overview'?31:366,onApply}){
  const from=form.elements.from,to=form.elements.to;
  for(const field of [from,to]) field.closest('label')?.setAttribute('hidden','');
  const trigger=button('', 'range-trigger');
  const triggerLabel=word('span','range-trigger-label','ช่วงวันที่');
  trigger.insertAdjacentHTML('afterbegin',controlIcon('calendar'));
  trigger.append(triggerLabel);
  trigger.setAttribute('aria-expanded','false');
  trigger.setAttribute('aria-controls',id);
  const panel=word('section','range-panel');
  panel.hidden=true;
  panel.id=id;
  panel.setAttribute('aria-label','เลือกช่วงวันที่');
  const summary=word('p','range-caption');
  summary.setAttribute('aria-live','polite');
  const choices=word('div','range-presets');
  choices.setAttribute('role','group');
  choices.setAttribute('aria-label','ช่วงวันที่สำเร็จรูป');
  for(const [key,title] of presets){
    const choice=button(title,'range-preset');
    choice.dataset.preset=key;
    choice.setAttribute('aria-pressed','false');
    choices.append(choice);
    choice.addEventListener('click',()=>{
      const range=presetRange(key);
      apply(range.from,range.to,key);
    });
  }
  const nav=word('div','range-nav');
  const earlier=button('‹'),later=button('›');
  earlier.setAttribute('aria-label','เดือนก่อนหน้า');
  later.setAttribute('aria-label','เดือนถัดไป');
  nav.append(earlier,summary,later);
  const calendars=word('div','range-months');
  const footer=word('div','range-footer');
  const cancel=button('ยกเลิก'), submit=button('ใช้ช่วงวันที่','range-apply');
  const error=word('p','range-error');
  error.setAttribute('role','status');
  footer.append(cancel,submit);
  panel.append(choices,nav,calendars,error,footer);
  const field=word('div','range-field');
  const caption=word('span','filter-label',fieldLabel);
  field.append(caption,trigger);
  form.prepend(field);
  if(order) form.querySelector('.order-fields').before(panel);
  else form.append(panel);

  const narrow=matchMedia('(max-width:759px)');
  let start='',end='',firstMonth='',active='';
  const months=()=>narrow.matches?1:2;
  function sync(period){
    const current=label(period.from),last=label(period.to);
    const range=current&&last?(current===last?current:current+' – '+last):'';
    triggerLabel.textContent=range||'ช่วงวันที่';
    trigger.setAttribute('aria-label',range?'เลือก'+fieldLabel+' '+range:'เลือก'+fieldLabel);
    for(const choice of choices.children){
      const candidate=presetRange(choice.dataset.preset);
      choice.setAttribute('aria-pressed',String(period.from===candidate.from&&period.to===candidate.to));
    }
  }
  function hide(focus=false){
    panel.hidden=true;
    trigger.setAttribute('aria-expanded','false');
    if(focus) trigger.focus();
  }
  function apply(start,end,preset){
    from.value=start;
    to.value=end;
    form.dispatchEvent(new CustomEvent('zadi:range',{detail:{preset}}));
    hide(true);
    if(onApply) onApply({from:start,to:end,preset});
    else form.requestSubmit();
  }
  function open(){
    start=from.value;
    end=to.value;
    active=start||today();
    firstMonth=monthStart(active);
    panel.hidden=false;
    trigger.setAttribute('aria-expanded','true');
    paint();
    calendars.querySelector('[tabindex="0"]')?.focus();
  }
  function choose(value){
    active=value;
    if(!start||end){start=value;end='';}
    else {
      end=value;
      if(end<start) [start,end]=[end,start];
    }
    paint(true);
  }
  function paint(focus=false){
    if(active<firstMonth||active>=shiftMonth(firstMonth,months())) active=firstMonth;
    const currentDay=today();
    calendars.replaceChildren();
    for(let i=0;i<months();i++){
      const beginning=shiftMonth(firstMonth,i), following=shiftMonth(beginning,1);
      const first=date(beginning), count=(date(following)-first)/oneDay;
      const block=word('div','range-month');
      const heading=word('h3','range-month-title',yearMonth.format(first));
      const grid=word('div','range-days');
      for(const day of weekdays) grid.append(word('span','range-weekday',day));
      for(let gap=0;gap<(first.getUTCDay()+6)%7;gap++) grid.append(word('span',''));
      for(let offset=0;offset<count;offset++){
        const value=shiftDay(beginning,offset);
        const entry=button(String(offset+1),'range-day');
        entry.dataset.day=value;
        entry.tabIndex=value===active?0:-1;
        entry.setAttribute('aria-label',fullDate.format(date(value)));
        if(value===currentDay) entry.setAttribute('aria-current','date');
        if(value===start||value===end) entry.setAttribute('aria-pressed','true');
        if(start&&end&&value>start&&value<end) entry.dataset.inRange='';
        entry.addEventListener('click',()=>choose(value));
        grid.append(entry);
      }
      block.append(heading,grid);
      calendars.append(block);
    }
    const tooLong=Boolean(start&&end&&(date(end)-date(start))/oneDay>=maximum);
    summary.textContent=start&&!end?'เลือกวันสิ้นสุด':start&&end?label(start)+' – '+label(end):'เลือกวันเริ่มต้น';
    error.textContent=tooLong?`เลือกช่วงวันที่ไม่เกิน ${maximum} วัน`:'';
    submit.disabled=!start||!end||tooLong;
    if(focus) calendars.querySelector('[tabindex="0"]')?.focus();
  }
  function page(delta){
    firstMonth=shiftMonth(firstMonth,delta);
    active=firstMonth;
    paint();
  }
  function focusDay(value){
    active=value;
    const month=monthStart(value);
    if(month<firstMonth) firstMonth=month;
    if(month>=shiftMonth(firstMonth,months())) firstMonth=shiftMonth(month,1-months());
    paint(true);
  }
  trigger.addEventListener('click',()=>panel.hidden?open():hide());
  cancel.addEventListener('click',()=>hide(true));
  document.addEventListener('pointerdown',event=>{
    if(!narrow.matches&&!panel.hidden&&!panel.contains(event.target)&&!trigger.contains(event.target)) hide();
  },{signal});
  submit.addEventListener('click',()=>apply(start,end));
  earlier.addEventListener('click',()=>page(-1));
  later.addEventListener('click',()=>page(1));
  panel.addEventListener('keydown',event=>{
    if(event.key==='Escape'){
      event.preventDefault();
      event.stopPropagation();
      hide(true);
    }
    const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[event.key];
    if(step!==undefined&&event.target.dataset.day){
      event.preventDefault();
      focusDay(shiftDay(event.target.dataset.day,step));
    }
  });
  narrow.addEventListener('change',()=>{
    if(!panel.hidden) focusDay(active);
  },{signal});
  return {sync,hide};
}
