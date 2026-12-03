import {channelLabel} from '/polish/dropdown.mjs';
import {monthPair,yearPair} from '/polish/compare-presets.mjs';
import {ordersLink} from '/polish/drilldown.mjs';
import {request} from '/polish/api-client.mjs';
import {presetRange} from '/polish/controls.mjs';
import {installRange} from '/polish/range-picker.mjs';
import {drawTrend} from '/polish/trends.mjs';
import {money} from '/polish/money.mjs';
import {reportIcon} from '/polish/report-icons.mjs';
import {esc} from '/phase3/data-view.mjs';

const numeral=new Intl.NumberFormat('th-TH',{maximumFractionDigits:2});
const formatNumber=value=>value==null?'—':numeral.format(value);
const signed=(value,format)=>value==null?'—':value===0?format(value):(value>0?'+':'−')+format(Math.abs(value));
const percent=new Intl.NumberFormat('th-TH',{style:'percent',maximumFractionDigits:1});
const definitions=[
  ['salesCents','ยอดขาย',money],['orders','ออเดอร์',formatNumber],['aovCents','ยอดเฉลี่ยต่อออเดอร์',money],
  ['unitsPerOrder','ชิ้นต่อออเดอร์',formatNumber],['units','ชิ้นที่ขาย',formatNumber],
  ['salesPerDay','ยอดขายเฉลี่ยต่อวัน',money],['ordersPerDay','ออเดอร์เฉลี่ยต่อวัน',formatNumber]
];
const presets=[['7','7 วัน'],['30','30 วัน'],['month','เดือนนี้'],['previous','เดือนก่อน']];
const shortDate=new Intl.DateTimeFormat('th-TH',{day:'numeric',month:'short',timeZone:'UTC'});
const datedRange=new Intl.DateTimeFormat('th-TH',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const date=iso=>new Date(iso+'T00:00:00Z');
const dates=(period,format)=>format.formatRange(date(period.from),date(period.to));
const icons={salesCents:'sales',orders:'orders',aovCents:'average',unitsPerOrder:'rate'};
const coverage=(label,window)=>`ช่วง ${label} พบข้อมูล ${window.coveredDays}/${window.days} วัน`;

function driverTable(title,rows,format) {
  return `<section class="panel detail-panel"><h2>${title}</h2>
    ${rows.length?`<div class="table-wrap"><table aria-label="${title}"><thead><tr><th scope="col">สินค้า / SKU</th>
    <th scope="col">A</th><th scope="col">B</th><th scope="col">ผลต่าง</th></tr></thead><tbody>
    ${rows.map(row=>`<tr><td>${esc(row.name)} <small class="channel-source-note">${esc(row.sku)}
    ${row.appears==='both'?'':' · พบเฉพาะช่วง '+row.appears.toUpperCase()}</small></td>
    <td>${format(row.a)}</td><td>${format(row.b)}</td><td>${signed(row.diff,format)}</td></tr>`).join('')}
    </tbody></table></div>`:'<p class="trend-note">ไม่มีสินค้าที่เข้าเงื่อนไข</p>'}</section>`;
}

function renderDrivers(root,drivers,unitMode){
  const format=unitMode?formatNumber:money;
  const {increase,decrease}=unitMode?drivers.units:drivers;
  root.innerHTML=`<div class="compare-drivers">
    ${driverTable(unitMode?'จำนวนชิ้นเพิ่ม':'ยอดขายเพิ่ม',increase,format)}
    ${driverTable(unitMode?'จำนวนชิ้นลด':'ยอดขายลด',decrease,format)}</div>
    ${!unitMode&&drivers.unmatchedCents?`<p class="shared-scope">ส่วนต่างที่อธิบายด้วย SKU ไม่ได้ ${signed(drivers.unmatchedCents,money)}</p>`:''}`;
}

function render(main,root,data,unitMode){
  const {a,b,metrics,drivers,equivalentCoverage,calendarMonths,calendarComparison,overlap}=data;
  const rows=definitions.filter(([key])=>Object.hasOwn(metrics,key)).map(([key,label,format])=>{
    const point=metrics[key];
    return {key,label,ratio:point.growth,before:format(point.a),after:format(point.b),diff:signed(point.diff,format),
      growth:signed(point.growth,v=>percent.format(v))};
  });
  const sameYear=new Set([a.period.from,a.period.to,b.period.from,b.period.to].map(day=>day.slice(0,4))).size===1;
  const dateFormat=sameYear?shortDate:datedRange;
  main.querySelector('[data-compare-caption]').textContent=`เทียบ ${dates(b.period,dateFormat)} กับ ${dates(a.period,dateFormat)} · ${b.period.channel==='all'?'ทุกช่องทาง':channelLabel(b.period.channel)}`;
  const notes=[
    coverage('ฐาน A',a),coverage('ที่เทียบ B',b),
    overlap?'สองช่วงมีวันซ้อนกัน':'',
    !equivalentCoverage?(calendarComparison?'% เทียบยอดตามข้อมูลที่พบ · ช่องทางหรือวันที่มีข้อมูลอาจต่างกัน':
      'แสดงยอดตามข้อมูลที่พบ งด % เมื่อยืนยันขอบเขตข้อมูลไม่ได้'):'',
    calendarMonths?'ค่าเฉลี่ยต่อวันหารด้วยจำนวนวันปฏิทิน':'',
    a.days!==b.days&&!calendarComparison?'สองช่วงยาวไม่เท่ากัน งด % ของยอดรวม':'',
    a.estimate||b.estimate?'EVE AND BOY เป็นประมาณการ ค่าเฉลี่ยต่อออเดอร์ใช้เฉพาะออเดอร์จริง':''
  ].filter(Boolean);
  const info=main.querySelector('[data-compare-info]');
  info.querySelector('span').textContent=notes.join(' · ');
  info.hidden=false;
  root.innerHTML=`<div class="detail-metrics">${rows.slice(0,4).map(row=>`<article class="panel detail-kpi">
      <h2>${reportIcon(icons[row.key])}${row.label}</h2><strong class="number">${row.after}</strong>
      <p class="compare-baseline meta">${row.ratio===null?'':`<span class="compare-pill ${row.ratio>0?'up':row.ratio<0?'down':''}">
        ${reportIcon(row.ratio>0?'up':row.ratio<0?'down':'')}${row.growth}</span>`}
        <span>เทียบ ${row.before}</span></p></article>`).join('')}</div>
    <section class="panel detail-panel" data-trend-chart><h2>${reportIcon('trend')}เทียบตามลำดับวัน</h2><div class="trend-body"></div></section>
    <section class="panel detail-panel"><h2>${reportIcon('table')}รายละเอียดตัวชี้วัด</h2>
      <div class="table-wrap"><table aria-label="รายละเอียดตัวชี้วัด"><thead><tr>
      ${['ตัวชี้วัด','ช่วงฐาน A','ช่วงที่เทียบ B','ผลต่าง','เปลี่ยนแปลง'].map(title=>`<th scope="col">${title}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(row=>`<tr><th scope="row">${row.label}</th><td>${row.before}</td><td>${row.after}</td><td>${row.diff}</td><td>${row.growth}</td></tr>`).join('')}</tbody>
      </table></div></section>
    ${drivers?`<div class="driver-title"><h2>${reportIcon('rate')}สินค้าที่ทำให้ยอดเปลี่ยน</h2>
      <div class="detail-tabs" role="group" aria-label="หน่วยจัดอันดับสินค้า">
        <button type="button" data-driver="sales" aria-pressed="${!unitMode}">ยอดขาย</button>
        <button type="button" data-driver="units" aria-pressed="${unitMode}">จำนวนชิ้น</button>
      </div></div><div data-driver-tables></div>`:''}`;
  if(drivers) renderDrivers(root.querySelector('[data-driver-tables]'),drivers,unitMode);
  const trend=root.querySelector('[data-trend-chart]');
  if(!a.coveredDays&&!b.coveredDays){
    trend.querySelector('.trend-body').textContent='ยังไม่มีข้อมูลทั้งสองช่วง ลองเปลี่ยนตัวกรอง';
    return;
  }
  drawTrend(trend,data.days.map(({dayIndex,a,b})=>({
    dayIndex,date:b?.date,previousDate:a?.date,salesCents:b?.salesCents,orders:b?.orders,
    previousSalesCents:a?.salesCents,previousOrders:a?.orders
  })),{compare:true,relativeDays:true,channel:a.period.channel,
    onDay:(row,{prior})=>{
      const date=prior?row.previousDate??row.date:row.date??row.previousDate;
      return date?ordersLink(date,a.period.channel):null;
    }});
}

export function mount(main,signal){
  const root=main.querySelector('[data-compare-content]');
  const status=main.querySelector('[data-compare-status]');
  const channel=main.querySelector('[data-channel]');
  channel.value=new URLSearchParams(location.search).get('channel')??'all';
  const forms=Object.fromEntries([...main.querySelectorAll('[data-compare-period]')].map(form=>[form.dataset.comparePeriod,form]));
  const pickers={};
  let sequence=0,unitMode=false,drivers=null;
  root.addEventListener('click',event=>{
    const button=event.target.closest('[data-driver]');
    if(!button||!drivers) return;
    unitMode=button.dataset.driver==='units';
    for(const option of root.querySelectorAll('[data-driver]')){
      option.setAttribute('aria-pressed',String(option===button));
    }
    renderDrivers(root.querySelector('[data-driver-tables]'),drivers,unitMode);
  },{signal});
  const get=()=>Object.fromEntries(Object.entries(forms).flatMap(([key,form])=>[
    [key+'From',form.elements.from.value],[key+'To',form.elements.to.value]
  ]));
  function set(key,period){
    for(const field of ['from','to']) forms[key].elements[field].value=period[field];
    pickers[key].sync(period);
  }
  for(const [key,form] of Object.entries(forms)) {
    const label=key==='a'?'ช่วงฐาน A':'ช่วงที่เทียบ B';
    pickers[key]=installRange(form,{presets,presetRange,today:()=>presetRange('7').to,signal,
      id:'compare-'+key,label,maximum:366,onApply:period=>{pickers[key].sync(period);apply();}});
  }
  async function load(params){
    const id=++sequence;
    status.textContent='กำลังโหลดช่วงเปรียบเทียบ';
    try{
      const data=await request('/api/compare?'+params);
      if(signal.aborted||id!==sequence) return;
      for(const key of ['a','b']) set(key,data[key].period);
      channel.value=data.a.period.channel;
      drivers=data.drivers;
      render(main,root,data,unitMode);
      history.replaceState(history.state,'',location.pathname+'?'+new URLSearchParams({...get(),channel:channel.value}));
      status.textContent='';
    }catch(error){
      if(!signal.aborted&&id===sequence){
        root.replaceChildren();
        main.querySelector('[data-compare-caption]').textContent='';
        main.querySelector('[data-compare-info]').hidden=true;
        status.textContent=error.message||'โหลดช่วงเปรียบเทียบไม่สำเร็จ';
      }
    }
  }
  function apply(){
    const ranges=get();
    if(Object.values(ranges).every(Boolean)) return load(new URLSearchParams({...ranges,channel:channel.value}));
  }
  main.querySelector('[data-swap]').addEventListener('click',()=>{
    const {aFrom,aTo,bFrom,bTo}=get();
    set('a',{from:bFrom,to:bTo});
    set('b',{from:aFrom,to:aTo});
    apply();
  });
  channel.addEventListener('zadi:dropdown-close',apply);
  const presetMenu=main.querySelector('.compare-presets-menu');
  document.addEventListener('pointerdown',event=>{
    if(!presetMenu.contains(event.target)) presetMenu.open=false;
  },{signal});
  presetMenu.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||!presetMenu.open) return;
    presetMenu.open=false;
    presetMenu.querySelector('summary').focus();
  },{signal});
  for(const button of main.querySelectorAll('[data-pair]')) button.addEventListener('click',()=>{
    presetMenu.open=false;
    presetMenu.querySelector('summary').focus();
    const {bFrom,bTo}=get();
    const today=presetRange('month').to;
    const pair=button.dataset.pair==='month'?monthPair(today):yearPair(bFrom&&bTo?{from:bFrom,to:bTo}:presetRange('month'));
    set('a',pair.a);
    set('b',pair.b);
    apply();
  });
  const desktop=matchMedia('(min-width:760px)');
  desktop.addEventListener('change',event=>{
    if(event.matches&&!sequence) void load(new URLSearchParams(location.search));
  },{signal});
  if(desktop.matches) return load(new URLSearchParams(location.search));
}
