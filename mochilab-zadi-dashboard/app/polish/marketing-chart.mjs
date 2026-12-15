import {esc} from '../phase3/data-view.mjs';
import {trendScale} from './trend-scale.mjs';
import {reportIcon} from './report-icons.mjs';

const metricNames={visitors:'ผู้เข้าชม',impressions:'การแสดงผล',clicks:'คลิก',orders:'ออเดอร์'};
const monthDate=new Intl.DateTimeFormat('th-TH',{month:'short',year:'2-digit',timeZone:'UTC'});
const fullDate=new Intl.DateTimeFormat('th-TH',{day:'numeric',month:'short',timeZone:'UTC'});
const compact=new Intl.NumberFormat('th-TH',{notation:'compact',maximumFractionDigits:1});
const quantity=new Intl.NumberFormat('th-TH',{maximumFractionDigits:2});
const value=n=>n==null?'—':quantity.format(n);
const monthIndex=month=>Number(month.slice(0,4))*12+Number(month.slice(5,7));
const date=iso=>new Date(iso+'T00:00:00Z');
const seriesClass=key=>key==='orders'?'traffic-orders':key==='clicks'?'traffic-clicks':'traffic-reach';
function axis(values){
  const {ticks}=trendScale(values);
  if(ticks.length===1) return {ceiling:1,ticks:[0]};
  const step=ticks[1];
  return {ceiling:step*4,ticks:[0,step,step*2,step*3,step*4]};
}

function plot(points,traffic,interval,{mobile=false}={}){
  const width=mobile?360:1000,left=mobile?39:66,right=width-left;
  const top=30,bottom=mobile?166:235,height=bottom+34;
  const step=(right-left)/points.length,count=mobile?4:12;
  const stride=Math.ceil(points.length/count);
  const x=i=>left+step*(i+.5);
  const trafficScale=axis(points.flatMap(point=>traffic.map(key=>point[key]??0)));
  const ordersScale=axis(points.map(point=>point.orders??0));
  const y=(n,scale)=>bottom-n/scale.ceiling*(bottom-top);
  const text=(x,y,label,anchor='middle')=>`<text x="${x}" y="${y}" text-anchor="${anchor}">${esc(label)}</text>`;
  const keys=[...traffic,'orders'];
  const tip=point=>[point.label+(point.partial?' *':''),...keys.map(key=>metricNames[key]+'\t'+value(point[key]))].join('\n');
  const bars=points.map((point,i)=>{
    if(point.orders==null) return '';
    const barWidth=Math.min(34,step*.62),barTop=y(point.orders,ordersScale);
    return `<rect class="traffic-orders" x="${x(i)-barWidth/2}" y="${barTop}" width="${barWidth}" height="${bottom-barTop}" rx="${Math.min(3,barWidth/3)}"/>`;
  }).join('');
  const lines=traffic.map(key=>{
    let path='',previous=null;
    const dots=[];
    for(const [i,point] of points.entries()){
      if(point[key]==null){previous=null;continue;}
      const position=y(point[key],trafficScale);
      const contiguous=previous!==null&&point.index===previous+1;
      path+=`${contiguous?'L':'M'}${x(i)} ${position} `;
      if(step>=3) dots.push(`<circle cx="${x(i)}" cy="${position}" r="${Math.min(mobile?2.4:4,step*.33)}"/>`);
      previous=point.index;
    }
    return `<g class="${seriesClass(key)}"><path fill="none" d="${path}"/>${dots.join('')}</g>`;
  }).join('');
  return `<svg class="marketing-traffic-chart${mobile?' traffic-chart-mobile':' traffic-chart-wide'}" viewBox="0 0 ${width} ${height}" role="img"
    aria-label="การเข้าชมและออเดอร์${interval} ดูค่าจริงในตารางใต้กราฟ">
    ${text(left,16,traffic.length===1?metricNames[traffic[0]]:'การเข้าชม (ครั้ง)','start')}${text(right,16,'ออเดอร์','end')}
    ${trafficScale.ticks.map(tick=>`<path class="traffic-grid" d="M${left} ${y(tick,trafficScale)}H${right}"/>${text(left-7,y(tick,trafficScale)+4,compact.format(tick),'end')}`).join('')}
    ${ordersScale.ticks.map(tick=>text(right+7,y(tick,ordersScale)+4,compact.format(tick),'start')).join('')}
    ${bars}${lines}
    ${points.map((point,i)=>`${i%stride===0?text(x(i),bottom+21,point.label+(point.partial?'*':'')):''}
      <rect class="traffic-hit" x="${x(i)-step/2}" y="${top}" width="${step}" height="${bottom-top}" fill="transparent" data-x="${x(i)}" data-tip="${esc(tip(point))}"/>`).join('')}
    <path class="traffic-guide" d="M0 ${top}V${bottom}" hidden/>
  </svg>`;
}

export function marketingTrafficChart(data,metric='all'){
  const daily=data.period.platform==='Shopee';
  const interval=daily?'รายวัน':'รายเดือน';
  const traffic=[daily?'visitors':'impressions','clicks'];
  const selected=traffic.includes(metric)?[metric]:traffic;
  const keys=[...selected,'orders'];
  const subtitle=daily?`Shopee · ${fullDate.formatRange(date(data.period.from),date(data.period.to))}`:'TikTok Shop · ทุกเดือนที่มีไฟล์';
  const picker=`<label class="range-field"><span class="filter-label">การเข้าชม</span>
    <select id="traffic-chart-metric" aria-label="ตัวชี้วัดการเข้าชม${interval}">
      ${['all',...traffic].map(key=>`<option value="${key}"${key===metric?' selected':''}>${metricNames[key]??'ทั้งหมด'}</option>`).join('')}
    </select></label>`;
  const panel=(body,pickerMarkup='')=>`<section class="panel detail-panel marketing-traffic${daily?'':' desktop-detail'}"${daily?' data-shopee-daily':''}>
    <div class="marketing-traffic-head"><div><h2>${reportIcon('trend')}การเข้าชมและออเดอร์${interval}</h2><p class="meta">${esc(subtitle)}</p></div>${pickerMarkup}</div>${body}</section>`;
  const points=daily?(data.daily?.series??[]).map(point=>({...point,index:Date.parse(point.date)/86400000,label:fullDate.format(date(point.date))})):
    (data.monthly??[]).map(point=>({...point,index:monthIndex(point.month),label:monthDate.format(date(point.month+'-01'))}));
  if(!points.some(point=>[...traffic,'orders'].some(key=>point[key]!=null))){
    return panel(`<p class="trend-note">ยังไม่มีข้อมูล${interval}จากไฟล์ในช่วงนี้</p>`);
  }

  const legend=`<ul class="traffic-legend">${keys.map(key=>`<li><i class="${seriesClass(key)}"></i>${metricNames[key]}</li>`).join('')}</ul>`;
  const details=`<details class="traffic-values"><summary>ดูค่า${interval}</summary><div class="table-wrap"><table aria-label="ค่าการเข้าชมและออเดอร์${interval}">
    <thead><tr><th scope="col">${daily?'วันที่':'เดือน'}</th>${daily?'':'<th scope="col">ช่วงข้อมูล</th>'}${keys.map(key=>`<th scope="col">${metricNames[key]}</th>`).join('')}</tr></thead>
    <tbody>${points.map(point=>`<tr><th scope="row">${esc(point.label)}</th>${daily?'':`<td>${point.periods.map(({from,to})=>
      esc(fullDate.formatRange(date(from),date(to)))).join(' · ')}</td>`}${keys.map(key=>`<td>${value(point[key])}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div></details>`;
  const note=daily?[
    points.some(point=>keys.some(key=>point[key]==null))?'ช่องว่าง = ไม่มีข้อมูล':'',
    (data.daily?.unavailable?.length??0)>0?'อ่านข้อมูลรายวันจากบางไฟล์ไม่ได้':'',
    'ผู้เข้าชมรายวันอาจซ้ำข้ามวัน'
  ].filter(Boolean).join(' · '):points.some(point=>point.partial)?'* ไฟล์มีข้อมูลไม่ครบเดือน':'';
  return panel(plot(points,selected,interval)+(daily?plot(points,selected,interval,{mobile:true}):'')+legend+
    (note?`<p class="meta traffic-coverage">${esc(note)}</p>`:'')+details,picker);
}

// Hover and touch tooltip for the traffic charts. The SVG <title> tooltip was slow and did not show in every browser.
export function installTrafficTooltips(root){
  for(const svg of root.querySelectorAll('.marketing-traffic-chart')){
    const panel=svg.closest('.marketing-traffic');
    if(!panel) continue;
    panel.style.position='relative';
    let tooltip=panel.querySelector('.traffic-tooltip');
    if(!tooltip){
      tooltip=document.createElement('div');
      tooltip.className='traffic-tooltip';
      tooltip.setAttribute('role','status');
      tooltip.hidden=true;
      panel.append(tooltip);
    }
    const guide=svg.querySelector('.traffic-guide');
    let active=null;
    const show=hit=>{
      if(hit===active) return;
      active=hit;
      const [title,...rows]=hit.dataset.tip.split('\n');
      tooltip.replaceChildren();
      const head=document.createElement('strong');
      head.textContent=title;
      tooltip.append(head);
      for(const row of rows){
        const [name,amount]=row.split('\t');
        const line=document.createElement('span');
        const label=document.createElement('span');
        label.textContent=name;
        const number=document.createElement('b');
        number.textContent=amount;
        line.append(label,number);
        tooltip.append(line);
      }
      tooltip.hidden=false;
      guide.setAttribute('d',`M${hit.dataset.x} ${hit.getAttribute('y')}V${Number(hit.getAttribute('y'))+Number(hit.getAttribute('height'))}`);
      guide.hidden=false;
      const box=hit.getBoundingClientRect(),frame=panel.getBoundingClientRect(),chart=svg.getBoundingClientRect();
      const center=box.left+box.width/2-frame.left;
      const width=tooltip.offsetWidth;
      const left=Math.min(Math.max(8,center+12),frame.width-width-8);
      tooltip.style.left=(center+12+width>frame.width-8?Math.max(8,center-12-width):left)+'px';
      tooltip.style.top=(chart.top-frame.top+chart.height*.12)+'px';
    };
    const hide=()=>{active=null;tooltip.hidden=true;guide.hidden=true;};
    svg.addEventListener('pointermove',event=>{
      const hit=event.target.closest?.('.traffic-hit');
      if(hit) show(hit);
    });
    svg.addEventListener('pointerdown',event=>{
      const hit=event.target.closest?.('.traffic-hit');
      if(hit) show(hit);
    });
    svg.addEventListener('pointerleave',hide);
  }
}
