import {esc} from '../phase3/data-view.mjs';
import {trendScale} from './trend-scale.mjs';
import {reportIcon} from './report-icons.mjs';

const metricNames={visitors:'ผู้เข้าชม',impressions:'การแสดงผล',clicks:'คลิก',orders:'ออเดอร์'};
const monthDate=new Intl.DateTimeFormat('th-TH',{month:'short',year:'2-digit',timeZone:'UTC'});
const fullDate=new Intl.DateTimeFormat('th-TH',{day:'numeric',month:'short',timeZone:'UTC'});
const compact=new Intl.NumberFormat('th-TH',{notation:'compact',maximumFractionDigits:1});
const quantity=new Intl.NumberFormat('th-TH',{maximumFractionDigits:2});
const value=n=>n==null?'—':quantity.format(n);
const index=month=>Number(month.slice(0,4))*12+Number(month.slice(5,7));
const date=iso=>new Date(iso+'T00:00:00Z');
function axis(values){
  const scale=trendScale(values);
  if(scale.ticks.length===1) return {ceiling:1,ticks:[0]};
  const step=scale.ticks[1];
  return {ceiling:step*4,ticks:[0,step,step*2,step*3,step*4]};
}

export function monthlyTrafficChart(months=[],platform,metric='all'){
  const traffic=[platform==='Shopee'?'visitors':'impressions','clicks'];
  const selected=traffic.includes(metric)?[metric]:traffic;
  const keys=[...selected,'orders'];
  const platformName=platform==='Shopee'?'Shopee':'TikTok Shop';
  const picker=`<label class="range-field"><span class="filter-label">การเข้าชม</span>
    <select id="monthly-traffic-metric" aria-label="ตัวชี้วัดการเข้าชมรายเดือน">
      ${['all',...traffic].map(key=>`<option value="${key}"${key===metric?' selected':''}>${metricNames[key]??'ทั้งหมด'}</option>`).join('')}
    </select></label>`;
  const panel=(body,pickerMarkup='')=>`<section class="panel detail-panel desktop-detail monthly-traffic">
    <div class="monthly-traffic-head"><div><h2>${reportIcon('trend')}การเข้าชมและออเดอร์รายเดือน</h2><p class="meta">${platformName} · ทุกเดือนที่มีไฟล์</p></div>${pickerMarkup}</div>${body}</section>`;
  if(!months.length) return panel('<p class="trend-note">ยังไม่มีไฟล์ที่ใช้ทำกราฟรายเดือน</p>');

  const left=66,right=934,top=30,bottom=235;
  const step=(right-left)/months.length;
  const points=months.map((month,i)=>({...month,x:left+step*(i+.5),label:monthDate.format(date(month.month+'-01'))}));
  const trafficScale=axis(points.flatMap(point=>selected.map(key=>point[key]??0)));
  const ordersScale=axis(points.map(point=>point.orders??0));
  const y=(n,scale)=>bottom-n/scale.ceiling*(bottom-top);
  const text=(x,y,label,anchor='middle')=>`<text x="${x}" y="${y}" text-anchor="${anchor}">${esc(label)}</text>`;
  const description=point=>point.label+' · '+keys.map(key=>metricNames[key]+' '+value(point[key])).join(' · ');
  const bars=points.filter(point=>point.orders!==null).map(point=>{
    const width=Math.min(34,step*.55), height=bottom-y(point.orders,ordersScale);
    return `<rect class="monthly-orders" x="${point.x-width/2}" y="${bottom-height}" width="${width}" height="${height}" rx="3"/>`;
  }).join('');
  const lines=selected.map(key=>{
    const className=key==='clicks'?'monthly-clicks':'monthly-reach';
    let path='',previous=null;
    const dots=[];
    for(const point of points){
      if(point[key]===null){previous=null;continue;}
      const position=y(point[key],trafficScale);
      const contiguous=previous&&index(point.month)===index(previous.month)+1;
      path+=`${contiguous?'L':'M'}${point.x} ${position} `;
      dots.push(`<circle cx="${point.x}" cy="${position}" r="4"/>`);
      previous=point;
    }
    return `<g class="${className}"><path fill="none" d="${path}"/>${dots.join('')}</g>`;
  }).join('');
  const chart=`<svg class="monthly-traffic-chart" viewBox="0 0 1000 269" role="img" aria-label="การเข้าชมและออเดอร์ตามเดือน ดูค่าจริงในตารางใต้กราฟ">
    ${text(left,16,selected.length===1?metricNames[selected[0]]:'การเข้าชม (ครั้ง)','start')}${text(right,16,'ออเดอร์','end')}
    ${trafficScale.ticks.map(tick=>`<path class="monthly-grid" d="M${left} ${y(tick,trafficScale)}H${right}"/>${text(left-9,y(tick,trafficScale)+4,compact.format(tick),'end')}`).join('')}
    ${ordersScale.ticks.map(tick=>text(right+9,y(tick,ordersScale)+4,compact.format(tick),'start')).join('')}
    ${bars}${lines}
    ${points.map((point,i)=>`${(points.length<=12||i%Math.ceil(points.length/12)===0)?text(point.x,257,point.label+(point.partial?'*':'')):''}
      <rect x="${point.x-step/2}" y="${top}" width="${step}" height="${bottom-top}" fill="transparent"><title>${esc(description(point))}</title></rect>`).join('')}
  </svg>`;
  const legend=`<ul class="monthly-legend">${keys.map(key=>`<li><i class="${key==='orders'?'monthly-orders':key==='clicks'?'monthly-clicks':'monthly-reach'}"></i>${metricNames[key]}</li>`).join('')}</ul>`;
  const details=`<details class="monthly-values"><summary>ดูค่ารายเดือน</summary><div class="table-wrap"><table>
    <thead><tr><th scope="col">เดือน</th><th scope="col">ช่วงข้อมูล</th>${keys.map(key=>`<th scope="col">${metricNames[key]}</th>`).join('')}</tr></thead>
    <tbody>${points.map(point=>`<tr><th scope="row">${esc(point.label)}</th><td>${point.periods.map(({from,to})=>
      esc(fullDate.formatRange(date(from),date(to)))).join(' · ')}</td>${keys.map(key=>`<td>${value(point[key])}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div></details>`;
  const partial=points.some(point=>point.partial)?'<p class="meta monthly-coverage">* ไฟล์มีข้อมูลไม่ครบเดือน</p>':'';
  return panel(chart+legend+partial+details,picker);
}
