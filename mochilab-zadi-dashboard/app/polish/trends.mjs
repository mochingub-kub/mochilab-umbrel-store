import {trendScale} from './trend-scale.mjs';
import {money} from './money.mjs';

const channelColors={Shopee:'#f97316',TikTok:'#0d9488',Facebook:'#2563eb','EVE AND BOY':'#db2777',Lazada:'#7c3aed',Thaimart:'#ca8a04',Other:'#71717a'};
const channelName=name=>name==='TikTok'?'TikTok Shop':name;
const estimate='EVE AND BOY';
const color=name=>channelColors[name]??'var(--brand)';
const integer=new Intl.NumberFormat('th-TH');
const compact=new Intl.NumberFormat('th-TH',{notation:'compact',maximumFractionDigits:1});
const percentage=new Intl.NumberFormat('th-TH',{style:'percent',maximumFractionDigits:1});
const tipPercent=new Intl.NumberFormat('th-TH',{style:'percent',maximumFractionDigits:0});
const day=new Intl.DateTimeFormat('th-TH',{day:'numeric',month:'short',timeZone:'UTC'});
const fullDay=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'UTC'});
const month=new Intl.DateTimeFormat('th-TH',{month:'short',year:'2-digit',timeZone:'UTC'});
const dateLabel=(iso,monthly)=>(monthly?month:day).format(new Date((monthly?iso+'-01':iso)+'T00:00:00Z'));

function element(tag,className,text){
  const node=document.createElement(tag);
  node.className=className;
  if(text!==undefined) node.textContent=text;
  return node;
}
function svg(tag,attrs={}){
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,value] of Object.entries(attrs)) node.setAttribute(key,value);
  return node;
}
function control(label){
  const button=element('button','trend-button',label);
  button.type='button';
  return button;
}
function swatch(ink,prior=false){
  const mark=element('span',prior?'series-mark series-mark-prior':'series-mark');
  mark.setAttribute('aria-hidden','true');
  mark.style.setProperty('--series',ink);
  return mark;
}
export function linearPath(points){
  return points.map(([x,y],index)=>(index===0?'M':'L')+x+' '+y).join(' ');
}

export function drawTrend(root,rows,{compare=false,monthly=false,channel='all',relativeDays=false,onDay,campaigns=[],campaignLink}={}){
  if(!root||!rows.length) return;
  const area=root.querySelector('.trend-body');
  const toggles=element('div','trend-toggle');
  toggles.setAttribute('role','group');
  toggles.setAttribute('aria-label','ตัวชี้วัดกราฟ');
  const sales=control('ยอดขาย'),orders=control('ออเดอร์');
  toggles.append(sales,orders);
  const legend=element('div','trend-legend');
  legend.setAttribute('role','group');
  legend.setAttribute('aria-label','เส้นในกราฟ');
  const frame=element('div','trend-frame');
  const plot=element('div','trend-plot');
  plot.tabIndex=0;
  plot.setAttribute('aria-label',onDay?'สำรวจกราฟด้วยลูกศรซ้ายและขวา กด Enter เพื่อดูออเดอร์':'สำรวจกราฟด้วยลูกศรซ้ายและขวา');
  if(onDay) plot.dataset.drilldown='';
  const dates=element('div','trend-dates');
  const axis=element('div','trend-axis');
  axis.setAttribute('aria-hidden','true');
  dates.setAttribute('aria-hidden','true');
  const chart=svg('svg',{viewBox:'0 0 1000 200',preserveAspectRatio:'none','aria-hidden':'true'});
  const guide=element('span','trend-guide');
  guide.hidden=true;
  const hit=element('div','trend-tooltip');
  hit.hidden=true;
  const announcement=element('span','visually-hidden');
  announcement.setAttribute('aria-live','polite');
  const cap=element('p','trend-note');
  const empty=element('p','trend-note','ไม่มีข้อมูลออเดอร์สำหรับ EVE AND BOY');
  plot.append(chart,guide);
  frame.append(axis,plot,dates,hit,announcement);
  const campaignList=element('div','trend-campaigns');
  if(campaigns.length){
    campaignList.append(element('strong','','แคมเปญ'));
    for(const campaign of campaigns){
      const link=element('a','trend-campaign-link',campaign.name);
      link.href=campaignLink(campaign);
      link.title=channelName(campaign.channel)+' · '+dateLabel(campaign.from,false)+' – '+dateLabel(campaign.to,false);
      campaignList.append(link);
    }
  }else campaignList.hidden=true;
  area.replaceChildren(toggles,legend,frame,cap,empty,campaignList);

  const names=[...new Set(rows.flatMap(row=>Object.entries(row.byChannel??{})
    .filter(([,value])=>value.salesCents||value.orders).map(([name])=>name)))];
  const total={label:relativeDays?'ช่วง B':'รวม',ink:'var(--brand)',read:(row,key)=>row[key]};
  const prior={label:relativeDays?'ช่วง A':'ช่วงก่อน',ink:'var(--previous-line,#c4c4c8)',read:(row,key)=>row[key==='orders'?'previousOrders':'previousSalesCents'],prior:true};
  const channels=names.map(name=>({name,label:channelName(name)+(name===estimate?' (ประมาณการ)':''),
    ink:color(name),read:(row,key)=>row.byChannel?.[name]?.[key]??(monthly?0:null)}));
  const series=[total,...channels,...(compare?[prior]:[])];
  const hidden=new Set();
  let key=root.dataset.metric==='orders'?'orders':'salesCents',selected=0;
  let ceiling,floor,x,y,visible;

  function conceal(){
    guide.hidden=true;
    hit.hidden=true;
  }
  function legendButtons(){
    legend.replaceChildren();
    for(const line of series.filter(line=>key!=='orders'||line.name!==estimate)){
      const button=control(line.label);
      button.prepend(swatch(line.ink));
      button.setAttribute('aria-pressed',String(!hidden.has(line)));
      button.addEventListener('click',()=>{
        const active=series.filter(item=>key!=='orders'||item.name!==estimate).filter(item=>!hidden.has(item));
        if(!hidden.has(line)&&active.length===1) return;
        if(hidden.has(line)) hidden.delete(line);
        else hidden.add(line);
        button.setAttribute('aria-pressed',String(!hidden.has(line)));
        paint();
      });
      legend.append(button);
    }
  }
  function paint(){
    conceal();
    const missingOrders=key==='orders'&&channel===estimate;
    empty.hidden=!missingOrders;
    legend.hidden=frame.hidden=missingOrders;
    if(missingOrders){cap.hidden=true;return;}
    visible=series.filter(line=>!hidden.has(line)&&(key!=='orders'||line.name!==estimate));
    if(!visible.length){hidden.delete(total);visible=[total];legendButtons();}
    const values=visible.flatMap(line=>rows.map(row=>line.read(row,key))).filter(Number.isFinite);
    const scale=trendScale(rows.map(row=>row[key]??0),{clipSpikes:key==='salesCents'&&!monthly});
    const capped=key==='salesCents'&&rows.some(row=>row[key]>scale.ceiling);
    const domain=capped?scale:trendScale(values);
    ceiling=key==='orders'?Math.max(1,...values):values.some(value=>value>0)?domain.ceiling:100;
    floor=key==='orders'?0:Math.min(0,...values);
    x=i=>rows.length<2?500:i/(rows.length-1)*1000;
    y=value=>200*(ceiling-Math.min(value,ceiling))/(ceiling-floor);
    const ticks=key==='orders'?[...new Set([0,Math.round(ceiling/2),ceiling])]:
      [...new Set([floor,...domain.ticks.filter(value=>value<ceiling-(ceiling-floor)*0.11),ceiling])];
    chart.replaceChildren();
    axis.replaceChildren();
    const halfDay=rows.length>1?500/(rows.length-1):500;
    for(const campaign of campaigns){
      const first=rows.findIndex(row=>row.date>=campaign.from&&row.date<=campaign.to);
      if(first<0) continue;
      const last=rows.findLastIndex(row=>row.date>=campaign.from&&row.date<=campaign.to);
      const left=Math.max(0,x(first)-halfDay),right=Math.min(1000,x(last)+halfDay);
      const band=svg('rect',{x:left,y:0,width:right-left,height:200,class:'trend-campaign-band','data-campaign-band':''});
      const title=svg('title');
      title.textContent=campaign.name;
      band.append(title);
      chart.append(band);
    }
    for(const tick of ticks){
      const height=y(tick);
      chart.append(svg('line',{x1:0,x2:1000,y1:height,y2:height,class:'trend-gridline'}));
      const mark=element('span','',key==='orders'?compact.format(tick):'฿'+compact.format(tick/100));
      mark.style.top=height/2+'%';
      axis.append(mark);
    }
    cap.hidden=!onDay;
    cap.textContent=onDay?'คลิกวันในกราฟเพื่อดูออเดอร์ของวันนั้น':'';
    const renderOrder=visible.toReversed();
    for(const line of renderOrder){
      const segments=[];
      let current=[];
      for(const [i,row] of rows.entries()){
        const value=line.read(row,key);
        if(value==null){
          if(current.length) segments.push(current);
          current=[];
        }else current.push([x(i),y(value)]);
      }
      if(current.length) segments.push(current);
      for(const points of segments){
        const path=linearPath(points);
        if(line===total&&points.length>1){
          const fill=svg('path',{d:`${path} L${points.at(-1)[0]} ${y(0)} H${points[0][0]} Z`,class:'trend-fill'});
          chart.append(fill);
        }
        const stroke=svg('path',{d:path,class:'trend-line',stroke:line.ink});
        if(line.prior) stroke.classList.add('trend-line-prior');
        chart.append(stroke);
        if(points.length===1){
          const [cx,cy]=points[0];
          chart.append(svg('line',{x1:cx-4,x2:cx+4,y1:cy,y2:cy,stroke:line.ink,class:'trend-line'}));
        }
      }
    }
    const step=Math.max(1,Math.ceil((rows.length-1)/4));
    dates.replaceChildren(...rows.flatMap((row,i)=>{
      if(i!==0&&i!==rows.length-1&&(i%step!==0||rows.length-1-i<step*0.75)) return [];
      const label=element('span','',relativeDays?'วันที่ '+row.dayIndex:dateLabel(row.date,monthly));
      label.style.left=x(i)/10+'%';
      if(i===0||i===rows.length-1) label.dataset.edge=i===0?'first':'last';
      return [label];
    }));
  }
  function select(i,keyboard=false){
    if(frame.hidden) return;
    selected=Math.max(0,Math.min(i,rows.length-1));
    const row=rows[selected];
    const title=relativeDays?'วันที่ '+row.dayIndex:dateLabel(row.date,monthly);
    const format=key==='orders'?value=>value==null?'—':integer.format(value):money;
    guide.style.left=x(selected)/10+'%';
    guide.hidden=false;
    const lines=visible.map(line=>{
      const item=element('div','trend-tip-row');
      const actualDate=line.prior?row.previousDate:row.date;
      const label=line.label+(relativeDays&&actualDate?' · '+fullDay.format(new Date(actualDate+'T00:00:00Z')):'');
      item.append(swatch(line.ink),element('span','',label),element('strong','number',format(line.read(row,key))));
      return item;
    });
    const head=element('div','trend-tip-head');
    head.append(element('strong','trend-tip-date',title));
    const nowValue=total.read(row,key),priorValue=compare?prior.read(row,key):null;
    if(compare&&Number.isFinite(nowValue)&&Number.isFinite(priorValue)&&priorValue!==0){
      const ratio=(nowValue-priorValue)/priorValue;
      head.append(element('span',ratio>=0?'trend-tip-change':'trend-tip-change down',(ratio>=0?'↑ ':'↓ ')+tipPercent.format(Math.abs(ratio))));
    }
    hit.replaceChildren(head,...lines);
    if(key==='salesCents'&&channel===estimate&&compare) hit.append(element('small','','ยอดขายเป็นประมาณการ'));
    hit.hidden=false;
    const bounds=plot.getBoundingClientRect();
    const frameBox=frame.getBoundingClientRect();
    const anchor=bounds.left+bounds.width*x(selected)/1000;
    const point=bounds.top+bounds.height*y(row[key]??0)/200;
    hit.classList.remove('trend-tooltip-row');
    const height=hit.offsetHeight,width=hit.offsetWidth,pad=8;
    const leftEdge=Math.max(bounds.left,pad),rightEdge=Math.min(bounds.right,document.documentElement.clientWidth-pad);
    const topEdge=Math.max(bounds.top,pad),bottomEdge=Math.min(bounds.bottom,document.documentElement.clientHeight-pad);
    const room=rightEdge-leftEdge>=width+2*pad&&bottomEdge-topEdge>=height+2*pad;
    if(!room||matchMedia('(max-width:759px)').matches){
      hit.classList.add('trend-tooltip-row');
    }else{
      const left=anchor+12+width<=rightEdge-pad?anchor+12:
        anchor-12-width>=leftEdge+pad?anchor-12-width:Math.min(rightEdge-width-pad,Math.max(leftEdge+pad,anchor-width/2));
      const top=anchor>left&&anchor<left+width&&point+12+height<=bottomEdge-pad?point+12:
        Math.min(bottomEdge-height-pad,Math.max(topEdge+pad,point-height/2));
      hit.style.left=left-frameBox.left+'px';
      hit.style.top=top-frameBox.top+'px';
    }
    if(keyboard) announcement.textContent=[title,...lines.map(item=>[...item.children].slice(1).map(child=>child.textContent).join(' '))].join(' · ');
  }
  function metric(next){
    key=root.dataset.metric=next;
    sales.setAttribute('aria-pressed',String(key==='salesCents'));
    orders.setAttribute('aria-pressed',String(key==='orders'));
    legendButtons();
    paint();
  }
  sales.addEventListener('click',()=>metric('salesCents'));
  orders.addEventListener('click',()=>metric('orders'));
  plot.addEventListener('pointermove',event=>{
    if(event.pointerType==='touch') return;
    const rect=plot.getBoundingClientRect();
    select(Math.round((event.clientX-rect.left)/rect.width*(rows.length-1)));
  });
  function drill(position){
    const row=rows[selected];
    let usePrior=false;
    if(relativeDays&&position!==undefined&&visible.includes(prior)){
      const before=prior.read(row,key),after=total.read(row,key);
      usePrior=before!=null&&(after==null||!visible.includes(total)||Math.abs(position-y(before))<Math.abs(position-y(after)));
    }
    const destination=onDay?.(row,{prior:usePrior});
    if(destination) location.assign(destination);
  }
  plot.addEventListener('click',event=>{
    if(!event.detail) return;
    const rect=plot.getBoundingClientRect();
    select(Math.round((event.clientX-rect.left)/rect.width*(rows.length-1)));
    drill((event.clientY-rect.top)/rect.height*200);
  });
  plot.addEventListener('pointerleave',event=>{if(event.pointerType!=='touch') conceal();});
  plot.addEventListener('blur',conceal);
  plot.addEventListener('keydown',event=>{
    if(event.key==='Escape'){conceal();return;}
    if(event.key==='Enter'&&onDay){event.preventDefault();drill();return;}
    const index={ArrowLeft:selected-1,ArrowRight:selected+1,Home:0,End:rows.length-1}[event.key];
    if(index===undefined) return;
    event.preventDefault();
    select(index,true);
  });
  metric(key);
}

export function drawContribution(root,rows,channelHref,{showUnits=false,label=channelName,
  groupColor=row=>color(row.channel),group='ช่องทาง'}={}){
  if(!root) return;
  const active=rows.filter(row=>row.salesCents!==0).toSorted((a,b)=>b.salesCents-a.salesCents);
  if(!active.length){
    root.replaceChildren(element('p','trend-note','ไม่มียอดขายในช่วงนี้'));
    return;
  }
  const total=active.reduce((sum,item)=>sum+item.salesCents,0);
  const signed=active.some(row=>row.salesCents<0);
  const list=element('ul','contribution-legend number');
  const wheel=element('div','contribution-wheel');
  wheel.setAttribute('aria-hidden','true');
  let start=0;
  const stops=[],segments=[];
  for(const row of active){
    const share=total?row.salesCents/total:null;
    const name=element(channelHref?'a':'span','contribution-name',label(row.channel));
    if(channelHref){name.href=channelHref(row.channel);name.classList.add('drill-link');}
    if(row.channel===estimate) name.append(element('small','channel-source-note','ประมาณการ'));
    const entry=element('li','');
    entry.append(swatch(groupColor(row)),name,element('strong','',money(row.salesCents)),
      element('span','contribution-percent',share===null?'—':percentage.format(share)));
    if(showUnits) entry.append(element('small','contribution-units',integer.format(row.units)+' ชิ้น'));
    list.append(entry);
    if(!signed){
      const end=start+share*100;
      stops.push(`${groupColor(row)} ${start}% ${end}%`);
      segments.push({end,channel:row.channel});
      if(share>=0.04){
        const angle=(start+end)/100*Math.PI;
        const label=element('span','contribution-slice',percentage.format(share));
        label.style.left=50+38*Math.sin(angle)+'%';
        label.style.top=50-38*Math.cos(angle)+'%';
        wheel.append(label);
      }
      start=end;
    }
  }
  if(signed){
    root.replaceChildren(list,element('p','trend-note',`แสดงสัดส่วนยอดสุทธิเป็นตัวเลขเมื่อมี${group}ติดลบ`));
  }else{
    wheel.style.background='conic-gradient('+stops.join(',')+')';
    if(channelHref){
      wheel.dataset.drilldown='';
      wheel.addEventListener('click',event=>{
        const box=wheel.getBoundingClientRect(),radius=box.width/2;
        const dx=event.clientX-box.left-radius,dy=event.clientY-box.top-radius;
        const offset=Math.hypot(dx,dy);
        if(offset>radius||offset<radius*.52) return;
        const position=(Math.atan2(dx,-dy)*50/Math.PI+100)%100;
        const selected=segments.find(segment=>position<segment.end)??segments.at(-1);
        if(selected) location.assign(channelHref(selected.channel));
      });
    }
    root.replaceChildren(wheel,list);
  }
}
