import {channelLabel} from '/polish/dropdown.mjs';
import {monthPair,yearPair} from '/polish/compare-presets.mjs';
import {ordersLink} from '/polish/drilldown.mjs';
import {request} from '/polish/api-client.mjs';
import {presetRange} from '/polish/controls.mjs';
import {installRange} from '/polish/range-picker.mjs';
import {drawTrend} from '/polish/trends.mjs';
import {deltaIndicator} from '/polish/delta.mjs';
import {money,moneyFormatter} from '/polish/money.mjs';
import {categoryLabel} from '/polish/categories.mjs';
import {reportIcon} from '/polish/report-icons.mjs';
import {esc} from '/phase3/data-view.mjs';

const numeral=new Intl.NumberFormat('th-TH',{maximumFractionDigits:2});
const formatNumber=value=>value==null?'—':numeral.format(value);
const signed=(value,format)=>value==null?'—':value===0?format(value):(value>0?'+':'−')+format(Math.abs(value));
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

const wholeBaht=moneyFormatter({decimals:0});
const growthCell=(point,partial)=>point==null?'<span class="meta">—</span>':
  '<span class="compare-growth">'+deltaIndicator(point)+(partial?'<sup class="compare-star" aria-label="ดูหมายเหตุ">*</sup>':'')+'</span>';
const ratioOf=(a,b)=>a>0?(b-a)/a:null;
// Shorter product names for the driver tables: drop promotion tags and the brand prefix.
// The full name stays in the title attribute.
const shortName=name=>String(name??'').replace(/^\s*(?:\[[^\]]*\]|\([^)]*\))\s*/g,'').replace(/^\s*(?:\[[^\]]*\]|\([^)]*\))\s*/g,'')
  .replace(/^zadi\s*&\s*jo\s*/i,'').replace(/^[\s|·:–-]+/,'').trim()||String(name??'');
const appearsTag=appears=>appears==='b'?'<span class="compare-tag new">ใหม่</span>':appears==='a'?'<span class="compare-tag gone">ไม่มีในช่วง B</span>':'';

function driverTable(title,rows,format) {
  return `<section class="panel detail-panel compare-list"><h2>${title}</h2>
    ${rows.length?`<div class="table-wrap"><table aria-label="${title}"><thead><tr><th scope="col">สินค้า</th>
    <th scope="col">A</th><th scope="col">B</th><th scope="col">ผลต่าง</th></tr></thead><tbody>
    ${rows.map(row=>`<tr><td class="compare-product" title="${esc(row.name)}"><span class="compare-name" translate="no">${esc(shortName(row.name))}</span>
    <small class="compare-sku" translate="no">${esc(row.sku)}</small>${appearsTag(row.appears)}</td>
    <td>${format(row.a)}</td><td>${format(row.b)}</td><td class="${row.diff>0?'compare-up':'compare-down'}">${signed(row.diff,format)}</td></tr>`).join('')}
    </tbody></table></div>`:'<p class="trend-note">ไม่มีสินค้าที่เข้าเงื่อนไข</p>'}</section>`;
}

function breakdownTable(title,icon,rows,field,format,label) {
  const visible=rows.filter(row=>row.a[field]||row.b[field]);
  const total=side=>visible.reduce((n,row)=>n+row[side][field],0);
  const max=Math.max(1,...visible.map(row=>Math.max(row.a[field],row.b[field])));
  return `<section class="panel detail-panel compare-list"><h2>${reportIcon(icon)}${title}</h2>
    ${visible.length?`<div class="table-wrap"><table aria-label="${title}"><thead><tr><th scope="col">${title.replace('แยกตาม','')}</th>
    <th scope="col">A</th><th scope="col">B</th><th scope="col">เปลี่ยนแปลง</th></tr></thead><tbody>
    ${visible.map(row=>`<tr><th scope="row"><span class="compare-name">${esc(label(row.key))}</span>
      <span class="compare-bars" aria-hidden="true"><i class="a" style="width:${(row.a[field]/max*100).toFixed(1)}%"></i><i class="b" style="width:${(row.b[field]/max*100).toFixed(1)}%"></i></span></th>
      <td>${format(row.a[field])}</td><td>${format(row.b[field])}</td><td>${growthCell(ratioOf(row.a[field],row.b[field]))}</td></tr>`).join('')}
    </tbody><tfoot><tr><th scope="row">รวม</th><td>${format(total('a'))}</td><td>${format(total('b'))}</td>
      <td>${growthCell(ratioOf(total('a'),total('b')))}</td></tr></tfoot></table></div>`:'<p class="trend-note">ไม่มีข้อมูลในสองช่วงนี้</p>'}</section>`;
}

function renderDrivers(root,data,unitMode){
  const {drivers,breakdowns}=data;
  const format=unitMode?formatNumber:wholeBaht;
  const field=unitMode?'units':'salesCents';
  const channels=breakdowns?.channels??[];
  const showChannels=channels.filter(row=>row.a[field]||row.b[field]).length>1;
  const parts=[];
  if(breakdowns) parts.push(`<div class="compare-breakdowns${showChannels?'':' single'}">
    ${showChannels?breakdownTable('แยกตามช่องทาง','share',channels,field,format,key=>channelLabel(key)):''}
    ${breakdownTable('แยกตามหมวดหมู่','units',breakdowns.categories,field,format,categoryLabel)}</div>`);
  if(drivers){
    const {increase,decrease}=unitMode?drivers.units:drivers;
    parts.push(`<div class="compare-drivers">
    ${driverTable(unitMode?'สินค้าที่ขายได้มากขึ้น':'สินค้าที่ยอดขายเพิ่ม',increase,format)}
    ${driverTable(unitMode?'สินค้าที่ขายได้น้อยลง':'สินค้าที่ยอดขายลด',decrease,format)}</div>
    ${!unitMode&&drivers.unmatchedCents?`<p class="shared-scope">ส่วนต่างที่ระบุสินค้าไม่ได้ ${signed(drivers.unmatchedCents,wholeBaht)}</p>`:''}`);
  }
  root.innerHTML=parts.join('');
}

function render(main,root,data,unitMode){
  const {a,b,metrics,drivers,breakdowns,equivalentCoverage,calendarMonths,calendarComparison,overlap}=data;
  const rows=definitions.filter(([key])=>Object.hasOwn(metrics,key)).map(([key,label,format])=>{
    const point=metrics[key];
    return {key,label,ratio:point.growth,partial:!!point.partial,before:format(point.a),after:format(point.b),diff:signed(point.diff,format)};
  });
  const sameYear=new Set([a.period.from,a.period.to,b.period.from,b.period.to].map(day=>day.slice(0,4))).size===1;
  const dateFormat=sameYear?shortDate:datedRange;
  const rangeA=dates(a.period,dateFormat),rangeB=dates(b.period,dateFormat);
  main.querySelector('[data-compare-caption]').textContent=`A ${rangeA} → B ${rangeB} · ${b.period.channel==='all'?'ทุกช่องทาง':channelLabel(b.period.channel)}`;
  const anyPartial=rows.some(row=>row.partial);
  const notes=[
    coverage('ฐาน A',a),coverage('ที่เทียบ B',b),
    overlap?'สองช่วงมีวันซ้อนกัน':'',
    calendarMonths?'ค่าเฉลี่ยต่อวันหารด้วยจำนวนวันปฏิทิน':'',
    a.estimate||b.estimate?'EVE AND BOY เป็นประมาณการ ค่าเฉลี่ยต่อออเดอร์ใช้เฉพาะออเดอร์จริง':''
  ].filter(Boolean);
  const partialNote=[a.days!==b.days&&!calendarMonths?`สองช่วงยาวไม่เท่ากัน (A ${a.days} วัน, B ${b.days} วัน) ยอดรวมเทียบกันตรง ๆ ไม่ได้ ให้ดูค่าเฉลี่ยต่อวันประกอบ`:'',
    !equivalentCoverage&&!calendarComparison?'บางช่องทางมีข้อมูลไม่ครบทุกวัน ใช้ % ดูทิศทางเท่านั้น':''].filter(Boolean).map(text=>'* '+text).join('<br>');
  const info=main.querySelector('[data-compare-info]');
  info.querySelector('span').textContent=notes.join(' · ');
  info.hidden=false;
  const tag=(side,range)=>`<span class="compare-side ${side}">${side.toUpperCase()}</span><span class="compare-range">${range}</span>`;
  root.innerHTML=`<div class="detail-metrics">${rows.slice(0,4).map(row=>`<article class="panel detail-kpi compare-kpi">
      <div class="compare-kpi-head"><h2>${reportIcon(icons[row.key])}${row.label}</h2>${growthCell(row.ratio,row.partial)}</div>
      <dl class="compare-pair"><div class="a"><dt>${tag('a',rangeA)}</dt><dd class="number">${row.before}</dd></div>
        <div class="b"><dt>${tag('b',rangeB)}</dt><dd><strong class="number">${row.after}</strong></dd></div></dl></article>`).join('')}</div>
    <section class="panel detail-panel" data-trend-chart><h2>${reportIcon('trend')}เทียบตามลำดับวัน</h2><div class="trend-body"></div></section>
    <section class="panel detail-panel"><h2>${reportIcon('table')}รายละเอียดตัวชี้วัด</h2>
      <div class="table-wrap"><table aria-label="รายละเอียดตัวชี้วัด"><thead><tr>
      <th scope="col">ตัวชี้วัด</th><th scope="col">${tag('a',rangeA)}</th><th scope="col">${tag('b',rangeB)}</th><th scope="col">ผลต่าง</th><th scope="col">เปลี่ยนแปลง</th></tr></thead>
      <tbody>${rows.map(row=>`<tr><th scope="row">${row.label}</th><td>${row.before}</td><td>${row.after}</td><td>${row.diff}</td><td>${growthCell(row.ratio,row.partial)}</td></tr>`).join('')}</tbody>
      </table></div>${anyPartial&&partialNote?`<p class="compare-footnote">${partialNote}</p>`:''}</section>
    ${drivers||breakdowns?`<div class="driver-title"><h2>${reportIcon('rate')}อะไรทำให้ยอดเปลี่ยน</h2>
      <div class="detail-tabs" role="group" aria-label="ดูตาม">
        <button type="button" data-driver="sales" aria-pressed="${!unitMode}">ยอดขาย</button>
        <button type="button" data-driver="units" aria-pressed="${unitMode}">จำนวนชิ้น</button>
      </div></div><div data-driver-tables></div>`:''}`;
  if(drivers||breakdowns) renderDrivers(root.querySelector('[data-driver-tables]'),data,unitMode);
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
  let sequence=0,unitMode=false,current=null;
  root.addEventListener('click',event=>{
    const button=event.target.closest('[data-driver]');
    if(!button||!current) return;
    unitMode=button.dataset.driver==='units';
    for(const option of root.querySelectorAll('[data-driver]')){
      option.setAttribute('aria-pressed',String(option===button));
    }
    renderDrivers(root.querySelector('[data-driver-tables]'),current,unitMode);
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
      current=data;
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
