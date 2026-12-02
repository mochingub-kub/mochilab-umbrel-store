const dayLabel=new Intl.DateTimeFormat('th-TH',{day:'numeric',month:'short',timeZone:'UTC'});
const monthLabel=new Intl.DateTimeFormat('th-TH',{month:'short',year:'2-digit',timeZone:'UTC'});
const amount=new Intl.NumberFormat('th-TH',{style:'currency',currency:'THB',maximumFractionDigits:2,minimumFractionDigits:0,trailingZeroDisplay:'stripIfInteger'});
const compact=new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1});
const money=cents=>amount.format(cents/100);
const label=(day,monthly)=>(monthly?monthLabel:dayLabel).format(new Date((monthly?day+'-01':day)+'T00:00:00Z'));
const make=(tag,text,klass)=>{
  const node=document.createElement(tag);
  if(text!==undefined) node.textContent=text;
  if(klass) node.className=klass;
  return node;
};
export function dotScale(values,{clipSpikes=false}={}){
  const max=Math.max(0,...values);
  if(!max) return {ceiling:100,ticks:[0]};
  let scaleMax=max;
  if(clipSpikes){
    const sorted=values.toSorted((a,b)=>a-b);
    const percentile=sorted[Math.ceil(sorted.length*.9)-1];
    const next=sorted.at(-2);
    if(percentile>0&&max>4*percentile) scaleMax=next;
  }
  const padded=scaleMax*1.1;
  const quantum=10**Math.max(0,Math.floor(Math.log10(padded))-1);
  const ceiling=Math.ceil(padded/quantum)*quantum;
  const target=ceiling/4,base=10**Math.floor(Math.log10(target));
  const step=Math.max(1,[1,2,2.5,5,10].map(multiplier=>base*multiplier).find(value=>value>=target));
  const ticks=Array.from({length:Math.floor(ceiling/step)+1},(_,i)=>Math.round(i*step));
  if(max>ceiling&&step>=2) ticks.splice(1,0,Math.round(step/2));
  return {ceiling,ticks};
}
export function visibleDates(series,monthly=false){
  const firstSale=series.findIndex(row=>row.salesCents!==0);
  const zeros=firstSale<0?series.length:firstSale;
  const skipped=!monthly&&zeros>7?zeros-1:0;
  return {rows:series.slice(skipped),skipped};
}
export const plotMarkup=()=>`<div class="dot-scroll" tabindex="0" aria-label="กราฟยอดขาย เลื่อนเพื่อดูช่วงทั้งหมด"><div class="plot">
  <ul class="plot-y number" aria-hidden="true"></ul>
  <div class="columns" role="group" aria-label="เลือกช่วงเพื่อดูยอดขาย"></div>
  <div class="chart-value number" aria-live="polite" aria-atomic="true" hidden><span class="tip-current"><span class="tip-date"></span><strong></strong></span><span class="tip-prior">ช่วงก่อน <span></span></span></div>
  <ul class="plot-x number" aria-hidden="true"></ul>
</div></div>`;

export function drawDots(root,series,{compare=false,monthly=false}={}){
  const {rows,skipped}=visibleDates(series,monthly);
  const scroll=root.querySelector('.dot-scroll');
  const plot=root.querySelector('.plot'),columns=plot.querySelector('.columns'),tip=plot.querySelector('.chart-value');
  if(!series.length) return;
  const {ceiling,ticks}=dotScale(series.map(row=>row.salesCents),{clipSpikes:!monthly});
  const pos=i=>(i+.5)/rows.length*100;
  const peak=series.reduce((best,row)=>row.salesCents>=best.salesCents?row:best);
  const last=rows.at(-1);
  let frame=root.querySelector('.chart-plot-frame');
  if(!frame){
    frame=make('div',undefined,'chart-plot-frame');
    const axis=make('ul',undefined,'plot-y fixed-plot-y number');
    axis.setAttribute('aria-hidden','true');
    scroll.before(frame);
    frame.append(axis,scroll);
  }
  let highlights=root.querySelector('.chart-highlights');
  if(!highlights){
    highlights=make('div',undefined,'chart-highlights number');
    frame.before(highlights);
  }
  const highlight=(title,row,className)=>{
    const node=make('div',undefined,className);
    node.append(make('span',title+' · '+label(row.date,monthly)),make('strong',money(row.salesCents)));
    return node;
  };
  const peakLabel=highlight('สูงสุด',peak,'chart-peak');
  if(peak.salesCents>ceiling) peakLabel.append(make('span','เกินสเกลกราฟ','chart-peak-note'));
  highlights.replaceChildren(peakLabel,highlight(monthly?'เดือนสุดท้าย':'วันสุดท้าย',last,'chart-last'));
  plot.style.setProperty('--days',rows.length);
  plot.style.setProperty('--plot-span',Math.max(205,rows.length*12)+'px');
  scroll.classList.toggle('daily-scroll',!monthly);
  let marker=plot.querySelector('.chart-break');
  if(!marker){
    marker=make('p',undefined,'chart-break');
    plot.append(marker);
  }
  marker.hidden=!skipped;
  marker.textContent=skipped?'ไม่มียอด '+skipped+' วัน':'';
  plot.style.setProperty('--first-dot','2%');
  const yTicks=ticks.toReversed().map(value=>{
    const mark=make('li');
    mark.style.setProperty('--y',value/ceiling*100+'%');
    mark.append(make('span','฿'+compact.format(value/100)));
    return mark;
  });
  plot.querySelector('.plot-y').replaceChildren(...yTicks);
  frame.querySelector('.fixed-plot-y').replaceChildren(...yTicks.map(mark=>mark.cloneNode(true)));
  tip.hidden=true;
  const xAxis=plot.querySelector('.plot-x');
  const narrow=matchMedia('(max-width:759px)');
  scroll.onscroll=()=>{
    if(!tip.hidden) positionTip();
    if(!narrow.matches) return;
    const view=scroll.getBoundingClientRect();
    for(const tick of xAxis.children){
      const bounds=tick.getBoundingClientRect();
      tick.toggleAttribute('data-clipped',bounds.left<view.left||bounds.right>view.right);
    }
  };
  const prior=tip.querySelector('.tip-prior');
  prior.hidden=!compare;
  const buttons=rows.map((row,i)=>{
    const button=make('button',undefined,'day');
    const clipped=row.salesCents>ceiling;
    const height=Math.max(0,Math.min(100,row.salesCents/ceiling*100));
    button.type='button';
    button.tabIndex=i===rows.length-1?0:-1;
    button.style.setProperty('--tip',height+'%');
    button.toggleAttribute('data-spike-clipped',clipped);
    button.dataset.tone=height>78?'peak':height>54?'high':height>32?'mid':'low';
    button.setAttribute('aria-pressed','false');
    const day=label(row.date,monthly);
    button.setAttribute('aria-label',day+' ยอดขาย '+money(row.salesCents)+(clipped?' เกินสเกลกราฟ':'')+(compare?' ช่วงก่อน '+money(row.previousSalesCents??0):''));
    const count=Math.max(1,Math.floor(height/8)+1);
    const stack=make('span',undefined,row.salesCents===0?'dot-stack single zero-dot':count===1?'dot-stack single':'dot-stack');
    stack.setAttribute('aria-hidden','true');
    stack.append(...Array.from({length:count},()=>make('span')));
    const guide=make('span',undefined,'guide');
    guide.setAttribute('aria-hidden','true');
    button.append(guide,stack);
    if(clipped){
      const mark=make('span',undefined,'spike-break');
      mark.setAttribute('aria-hidden','true');
      button.append(mark);
    }
    button.addEventListener('click',()=>select(i));
    button.addEventListener('pointerenter',event=>{if(event.pointerType==='mouse') showTip(i);});
    button.addEventListener('pointerleave',event=>{
      if(event.pointerType!=='mouse') return;
      const selected=buttons.findIndex(item=>item.getAttribute('aria-pressed')==='true');
      if(selected<0) tip.hidden=true;
      else showTip(selected);
    });
    button.addEventListener('keydown',event=>{
      const index={Home:0,End:rows.length-1,ArrowLeft:Math.max(0,i-1),ArrowRight:Math.min(rows.length-1,i+1)}[event.key];
      if(index===undefined) return;
      event.preventDefault();
      select(index);
      buttons[index].focus();
    });
    return button;
  });
  function select(i){
    for(const button of columns.querySelectorAll('[tabindex="0"],[aria-pressed=true]')){
      button.tabIndex=-1;
      button.setAttribute('aria-pressed','false');
    }
    buttons[i].tabIndex=0;
    buttons[i].setAttribute('aria-pressed','true');
    showTip(i);
  }
  function showTip(i){
    plot.style.setProperty('--position',pos(i)+'%');
    const row=rows[i];
    tip.querySelector('.tip-date').textContent=label(row.date,monthly);
    tip.querySelector('strong').textContent=money(row.salesCents);
    prior.querySelector('span').textContent=compare?money(row.previousSalesCents??0):'';
    tip.hidden=false;
    positionTip();
  }
  function positionTip(){
    const plotLeft=plot.getBoundingClientRect().left;
    const view=scroll.getBoundingClientRect();
    const start=Math.max(0,view.left-plotLeft);
    const end=Math.min(plot.clientWidth,view.right-plotLeft);
    plot.style.setProperty('--tip-min',start+'px');
    plot.style.setProperty('--tip-max',end+'px');
  }
  columns.replaceChildren(...buttons);
  xAxis.replaceChildren(...[...new Set([0,Math.floor((rows.length-1)/2),rows.length-1])].map(i=>{
    const node=make('li',label(rows[i].date,monthly));
    node.style.setProperty('--x',pos(i)+'%');
    return node;
  }));
  if(!monthly&&narrow.matches) scroll.scrollLeft=scroll.scrollWidth;
  scroll.onscroll();
  document.fonts.ready.then(()=>scroll.onscroll?.());
}
