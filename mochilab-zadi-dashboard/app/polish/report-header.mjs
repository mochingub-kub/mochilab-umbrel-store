import {channelLabel} from './dropdown.mjs';

const date=new Intl.DateTimeFormat('th-TH',{day:'numeric',month:'short',timeZone:'UTC'});
const month=new Intl.DateTimeFormat('th-TH',{month:'long',year:'numeric',timeZone:'UTC'});
const day=value=>new Date(value+'T00:00:00Z');
const scopeLabel=({channel,platform})=>platform==='TikTok'?'TikTok Shop':platform||
  (channel==='all'?'ทุกช่องทาง':channel?channelLabel(channel):'');
const headerSelector='.heading,.detail-heading,.ops-heading,.data-heading,.campaign-heading,.compare-header';
const node=(tag,className)=>Object.assign(document.createElement(tag),{className});

export function installReportHeader(main,signal){
  const header=main.querySelector(':scope > :is('+headerSelector+')');
  if(!header) return;
  const desktop=matchMedia('(min-width:1001px)');
  const page=main.dataset.page;
  const compare=page==='compare';
  const title=header.querySelector('h1');
  const titleGroup=compare?title.parentElement:node('div','report-header-title');
  const caption=node('p','report-header-scope');
  const tabs=main.querySelector(':scope > .section-tabs');
  const toolbar=page==='orders'?node('div','report-header-toolbar shared-filter-form'):
    page==='campaigns'?main.querySelector('.campaign-toolbar'):null;
  const home=[];
  function move(element,destination){
    if(!element) return;
    const anchor=document.createComment('Report header position');
    element.before(anchor);
    destination.append(element);
    home.push([anchor,element]);
  }
  function refresh(period){
    const {from,to,month:monthKey}=period;
    const scope=scopeLabel(period);
    const range=monthKey?month.format(day(monthKey+'-01')):from&&to?date.formatRange(day(from),day(to)):'';
    caption.textContent=[range,scope].filter(Boolean).join(' · ');
  }
  main.addEventListener('zadi:period',event=>refresh(event.detail),{signal});
  function layout(){
    if(!desktop.matches){
      header.classList.remove('report-header');
      for(const [anchor,element] of home.reverse()) anchor.replaceWith(element);
      home.length=0;
      if(!compare) titleGroup.remove();
      if(page==='orders') toolbar.remove();
      return;
    }
    header.classList.add('report-header');
    if(!compare){
      header.prepend(titleGroup);
      move(title,titleGroup);
      titleGroup.append(caption);
    }
    if(tabs){
      const anchor=document.createComment('Section tabs position');
      tabs.before(anchor);
      header.after(tabs);
      home.push([anchor,tabs]);
    }
    if(page==='orders'){
      const form=main.querySelector('#filters');
      header.append(toolbar);
      move(form.querySelector('.range-field'),toolbar);
      move(form.querySelector('[data-field=channel]'),toolbar);
      move(form.querySelector('.order-download'),toolbar);
      move(form.querySelector('.range-panel'),toolbar);
    }
    if(page==='campaigns'){
      move(toolbar,header);
      move(header.querySelector('[data-new]'),toolbar);
    }
  }
  desktop.addEventListener('change',layout,{signal});
  layout();
}
