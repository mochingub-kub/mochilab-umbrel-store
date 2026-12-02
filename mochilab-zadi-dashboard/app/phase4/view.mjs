import {thaiDate} from '../polish/dates.mjs';
import {categoryLabel} from '../polish/categories.mjs';
import {money,moneyColumn} from '../polish/money.mjs';
import {change,changeClass,changeLabel,comparisonScopeNote,displayChange} from '../polish/delta.mjs';
import {esc} from '../phase3/data-view.mjs';

const numeral=new Intl.NumberFormat('th-TH',{maximumFractionDigits:2});
export const number=n=>n===null||n===undefined?'—':numeral.format(n);
export {money};
const percent=n=>n===null||n===undefined?'—':number(n*100)+'%';
export const names={products:'สินค้า',channels:'ช่องทาง',marketing:'การตลาด'};
export const tabs={channels:{performance:'ประสิทธิภาพ',basket:'ตะกร้า',monthly:'รายเดือน'},
  marketing:{channels:'ช่องทาง',products:'สินค้า',traffic:'แหล่งเข้าชม'}};
export const trafficMetrics={impressions:'การเห็น / การชม',clicks:'คลิก',orders:'ออเดอร์',gmvCents:'ยอดตามแพลตฟอร์ม'};
const ranges=['Shopee','TikTok','Facebook','Lazada','Thaimart','EVE AND BOY','Other'];
const channelLabel=c=>c==='TikTok'?'TikTok Shop':c;
const h=esc;
const shortMonth=new Intl.DateTimeFormat('th-TH',{month:'short',timeZone:'UTC'});
const empty='ยังไม่มีข้อมูลในช่วงนี้';
const productTypes={Single:'สินค้าปกติ',Bundle:'ชุดสินค้า',Gift:'ของแถม',Tester:'สินค้าทดลอง',Unverified:'ยังไม่ยืนยัน'};
const deltaMarkup=ratio=>`<span class="${changeClass(ratio)}">${h(changeLabel(ratio))}</span>`;
function comparableMetric(label,key,data,format=number) {
  const scope=data.comparable;
  return [label,data.summary[key],scope?scope.previous?.[key]:data.comparison?.[key],format,
    scope?scope.current?.[key]:data.summary[key],comparisonScopeNote(scope)];
}
const metrics=values=>`<div class="detail-metrics">${values.map(([label,value,before,format=number,deltaNow=value,note,showChange=true,priorLabel='ช่วงก่อน'])=>{
  const ratio=showChange?displayChange(deltaNow,before,{money:format===money}):null;
  const base=before===null||before===undefined?'ไม่มีข้อมูลเทียบช่วงก่อน':
    (showChange&&ratio===null?'คงที่ · ':'')+'จาก '+format(before)+' '+priorLabel;
  return `<article class="panel detail-kpi"><h2>${h(label)}</h2><strong class="number">${h(format(value))}</strong>
    <p class="meta">${ratio===null?'':deltaMarkup(ratio)}<span class="kpi-baseline">${h(base)}</span>${note?`<span class="kpi-scope">${h(note)}</span>`:''}</p></article>`;
}).join('')}</div>`;
const numeric=heading=>/^(?:ชิ้น|จำนวน|ยอด|ออเดอร์|เฉลี่ย|มัธยฐาน|สัดส่วน|หน่วย|CTR|คลิก|การเห็น|อัตรา|เปลี่ยนแปลง)/.test(heading);
const table=(heads,rows,description,{limit=Infinity,formatLastCell=h,formatFirstCell=h,moneyColumns=[],headerTips={}}={})=>{
  const currency=new Map(moneyColumns.map(column=>[column,moneyColumn(rows.map(row=>row[column]))]));
  const headers=heads.map(key=>{
    const tip=headerTips[key];
    return `<th scope="col"${numeric(key)?' class="numeric"':''}${tip?` title="${h(tip)}" aria-description="${h(tip)}"`:''}>${h(key)}</th>`;
  });
  return `<div class="table-wrap" tabindex="0"><table aria-label="${h(description)}"><thead><tr>${headers.join('')}</tr></thead><tbody>${rows.length?rows.slice(0,limit).map(row=>`<tr>${row.map((v,i)=>`<td${numeric(heads[i])?' class="numeric"':''}>${currency.has(i)?h(currency.get(i)(v)):i===heads.length-1?formatLastCell(v):i===0?formatFirstCell(v):h(v)}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${heads.length}">${empty}</td></tr>`}</tbody></table></div>${rows.length>limit?`<button class="plain" type="button" data-more>แสดงเพิ่ม (ตอนนี้ ${number(limit)} จาก ${number(rows.length)} แถว)</button>`:''}`;
};
const trendPanel=(title,trend)=>trend?.rows.length?`<section class="panel detail-panel detail-chart" data-trend-chart><div class="panel-head"><h2>${title}</h2></div><div class="trend-body"></div></section>`:'';
const panel=(title,body)=>`<section class="panel detail-panel"><h2>${h(title)}</h2>${body}</section>`;
const options=(entries,current)=>Object.entries(entries).map(([key,name])=>`<option value="${h(key)}" ${key===current?'selected':''}>${h(name)}</option>`).join('');
export function controls(page,period={}) {
  const market=page==='marketing';
  return `<form id="detail-filters" class="live-filters" aria-label="ตัวกรองรายงาน">
    <label>ตั้งแต่ <input name="from" type="hidden" data-date-be value="${h(period.from)}" data-required></label>
    <label>ถึง <input name="to" type="hidden" data-date-be value="${h(period.to)}" data-required></label>
    <label>${market?'แพลตฟอร์ม':'ช่องทาง'} <select name="${market?'platform':'channel'}">${market?
      options({TikTok:'TikTok Shop',Shopee:'Shopee'},period.platform):
      options({all:'ทั้งหมด',...Object.fromEntries(ranges.map(c=>[c,channelLabel(c)]))},period.channel)}</select></label>
    <button type="submit">แสดง</button></form>`;
}
function tabBar(page,active) {
  return `<nav class="detail-tabs" aria-label="มุมมองรายงาน">${Object.entries(tabs[page]).map(([key,name])=>
    `<button type="button" data-tab="${key}" aria-pressed="${key===active}">${name}</button>`).join('')}</nav>`;
}
function productView(data,limit,settingsAvailable) {
  const {summary,comparison,products,categoryRollups=[],trend}=data;
  const hasCategories=products.some(product=>Boolean(product.category));
  const chart=table(['สินค้า / SKU',...(hasCategories?['หมวดหมู่']:[]),'ประเภท','ชิ้น','ชิ้นช่วงก่อน','ยอดขาย','ยอดช่วงก่อน','เปลี่ยนแปลง'],
    products.map(p=>[p.product+' · '+p.sku,...(hasCategories?[categoryLabel(p.category)+(p.mixedCategory?' · ชุดผสม':'')]:[]),
      productTypes[p.type]??p.type??'—',number(p.units),number(p.previousUnits),p.salesCents,
      p.previousSalesCents,change(p.salesCents,p.previousSalesCents)]),'ยอดขายรายสินค้า',{limit,formatLastCell:deltaMarkup,moneyColumns:hasCategories?[5,6]:[4,5]});
  const categoryPanel=hasCategories?panel('ยอดขายตามหมวดหมู่',table(['หมวดหมู่','ยอดขาย','ชิ้น'],categoryRollups.map(row=>
    [categoryLabel(row.category),row.salesCents,number(row.units)]),'ยอดขายตามหมวดหมู่',{moneyColumns:[1]})):'';
  const categoryLink=!hasCategories&&products.length>0&&settingsAvailable?
    '<p class="category-settings"><a href="/settings">ตั้งหมวด</a></p>':'';
  return metrics([comparableMetric('ยอดขายสินค้า','salesCents',data,money),
    comparableMetric('ชิ้นที่ขาย','units',data),['SKU ที่มียอด',summary.skus,comparison.skus]])+
    (summary.units===0&&summary.salesCents===0?'<p class="notice">ไม่มียอดขายในช่วงนี้</p>':'')+
    trendPanel(trend?.unit==='month'?'แนวโน้มสินค้ารายเดือน':'แนวโน้มสินค้ารายวัน',trend)+
    categoryPanel+categoryLink+
    `<div class="desktop-detail">${panel('ยอดขายรายสินค้า','<p class="meta">เทียบกับช่วงก่อนหน้าที่มีจำนวนวันเท่ากัน</p>'+chart)}</div>`;
}
function channelView(data,tab) {
  const {summary,comparison={},channels,baskets,monthly,trend,zeroValue=[]}=data;
  let body;
  if (tab==='basket') body=panel('มูลค่าต่อออเดอร์',table(['ช่วงมูลค่า','ออเดอร์','ยอดขาย','สัดส่วนออเดอร์','สัดส่วนยอด'],
    baskets.map(b=>[b.label,number(b.orders),b.salesCents,percent(b.orderShare),percent(b.salesShare)]),'ช่วงมูลค่าตะกร้า',{moneyColumns:[2]}));
  else if (tab==='monthly') body=panel('ยอดขายรายเดือน',table(['เดือน','ยอดขาย','ออเดอร์','ชิ้น',...channels.map(c=>channelLabel(c.channel))],
    monthly.map(r=>[r.date.slice(5)+'/'+(Number(r.date.slice(0,4))+543),r.salesCents,number(r.orders),number(r.units),
      ...channels.map(c=>r.channels[c.channel]??0)]),'ยอดขายรายเดือน',{moneyColumns:[1,...channels.map((_,i)=>i+4)]}));
  else body=panel('ประสิทธิภาพแต่ละช่องทาง',table(['ช่องทาง','ยอดขาย','ออเดอร์','ชิ้น','เฉลี่ย/ออเดอร์','มัธยฐาน','ชิ้น/ออเดอร์','สัดส่วนยอด'],
    channels.map(r=>[[channelLabel(r.channel),r.note],r.salesCents,number(r.note?null:r.orders),number(r.units),r.aovCents,
      r.medianCents,number(r.unitsPerOrder),percent(r.contribution)]),'ประสิทธิภาพช่องทาง',{moneyColumns:[1,4,5],
      formatFirstCell:([name,note])=>h(name)+(note?`<small class="channel-source-note">${h(note)}</small>`:'')}));
  const sampleNotes=zeroValue.filter(row=>row.samples||row.freeGiftLines).map(row=>
    `<p class="meta">${h(channelLabel(row.channel))} · ตัวอย่าง affiliate ${number(row.samples)} ออเดอร์ · ของแถม ${number(row.freeGiftLines)} บรรทัด</p>`).join('');
  const sourceNote=channels.find(row=>row.note)?.note;
  const estimateNote=sourceNote?`<p class="meta">${h(sourceNote)} · ค่าเฉลี่ยต่อออเดอร์ใช้เฉพาะออเดอร์จริง</p>`:'';
  return metrics([comparableMetric('ยอดขาย','salesCents',data,money),['ออเดอร์',summary.orders,comparison.orders],
    comparableMetric('ชิ้นที่ขาย','units',data),
    ['เฉลี่ย/ออเดอร์',data.period?.channel==='EVE AND BOY'?null:summary.aovCents,comparison.aovCents,money],
    ['มัธยฐานออเดอร์',data.period?.channel==='EVE AND BOY'?null:summary.medianCents,comparison.medianCents,money]])+
    (estimateNote||sampleNotes?`<div class="channel-context">${estimateNote+sampleNotes}</div>`:'')+
    (summary.units===0&&summary.salesCents===0?'<p class="notice">ไม่มียอดขายในช่วงนี้</p>':'')+
    trendPanel(trend.unit==='month'?'แนวโน้มรายเดือน':'แนวโน้มรายวัน',trend)+
    panel('ยอดขายตามช่องทาง','<div class="contribution" data-contribution></div>')+`<div class="desktop-detail">${tabBar('channels',tab)}${body}</div>`;
}
function marketing(data,tab,metric,limit) {
  const {summary,channels,products,trafficSources,coverage,comparison,previousCoveredDays,
    previousRequestedDays,previousSummary=comparison,calendarComparison,previous}=data;
  const priorLabel=calendarComparison&&previous?shortMonth.format(new Date(previous.from)):'ช่วงก่อน';
  const basisRows=tab==='traffic'?trafficSources:channels;
  const reach=basisRows.filter(row=>row.impressions!==null);
  const comparable=reach.length===basisRows.length&&new Set(reach.map(row=>row.reachBasis)).size<=1;
  const field=k=>k==='gmvCents'?value=>value:number;
  let body;
  if (tab==='products') body=panel('สินค้าและการเข้าชม',table(['สินค้า','Product ID','ช่องทาง','ยอดตามแพลตฟอร์ม','ออเดอร์','จำนวนชิ้น','การเห็น','คลิก'],
    products.map(p=>[p.product,p.productId,p.channel==='all'?'ทุกช่องทาง':channels.find(c=>c.id===p.channel)?.label??p.channel,
      p.gmvCents,number(p.orders),number(p.units),number(p.impressions),number(p.clicks)]),'สินค้าและการเข้าชม',{limit,moneyColumns:[3]}));
  else {
    const sourceRows=tab==='traffic'?trafficSources:channels;
    const picker=`<label class="metric-select">เลือกตัวเลข <select id="traffic-metric">${options(trafficMetrics,metric)}</select></label>`;
    const scoped=tab==='traffic'?'ข้อมูลแหล่งเข้าชมอยู่ภายในช่องทาง จึงอาจซ้ำกับยอดช่องทาง':'';
    const warning=metric==='impressions'&&!comparable&&basisRows.length?
      '<p class="notice">ฐานการเห็นและการชมอาจต่างกันระหว่างช่องทาง จึงแสดงแยกตามฐานของแต่ละแถว</p>':'';
    const sourceCtr=data.period?.platform==='Shopee'&&basisRows.some(row=>row.ctrBasis==='อัตราการคลิกตามต้นทาง');
    const ctrLabel=sourceCtr?'CTR ตามไฟล์ Shopee':'CTR';
    const headerTips=sourceCtr?{[ctrLabel]:'สำหรับ LIVE จำนวนคลิกตามไฟล์อาจมากกว่ายอดชม จึงมี CTR เกิน 100% ได้'}:{};
    const dataColumns=[
      [trafficMetrics[metric],r=>field(metric)(r[metric])],
      ...(metric!=='gmvCents'?[['ยอดตามแพลตฟอร์ม',r=>r.gmvCents]]:[]),
      ['สัดส่วน',r=>percent(r.share)],
      ...(metric!=='clicks'?[['คลิก',r=>number(r.clicks)]]:[]),
      [ctrLabel,r=>percent(r.ctr)],['อัตราซื้อ',r=>percent(r.conversion)]
    ];
    const rows=sourceRows.map(r=>[r.label??r.source??r.name??r.id,
      r.from?[thaiDate(r.from)+' – '+thaiDate(r.to),r.reachBasis].filter(Boolean).join(' · '):r.reachBasis??'—',
      ...dataColumns.map(([,display])=>display(r))]);
    body=panel(tab==='traffic'?'แหล่งเข้าชมภายในช่องทาง':'ผลตามช่องทาง',
      picker+warning+(scoped?`<p class="meta">${scoped}</p>`:'')+
      table(['แหล่งข้อมูล',tab==='traffic'?'ช่วง / ฐาน':'ฐานการเข้าชม',...dataColumns.map(([label])=>label)],rows,'ตัวเลขการตลาด',{limit,moneyColumns:[metric==='gmvCents'?2:3],headerTips}));
  }
  const covered=`มีข้อมูล ${number(coverage.coveredDays)} จาก ${number(coverage.requestedDays)} วัน`;
  const basis=[...new Set([...coverage.periods.map(p=>p.basis),data.ordersBasis,data.buyersBasis].filter(Boolean))];
  const notes=`<details class="panel detail-panel"><summary>ฐานข้อมูลและช่วงที่ครอบคลุม</summary>
    <ul>${[...basis,...data.warnings].map(note=>`<li>${h(note)}</li>`).join('')}</ul>
    <p class="meta">${h(covered)}</p>
    ${data.sources?.length?`<h3>ไฟล์ที่ใช้</h3><ul>${data.sources.map(r=>`<li>${h(r.filename)} · ${h(thaiDate(r.from))} ถึง ${h(thaiDate(r.to))}</li>`).join('')}</ul>`:''}</details>`;
  const previousCoverage=previousRequestedDays?
    ` · ${priorLabel} มีข้อมูล ${number(previousCoveredDays)}/${number(previousRequestedDays)} วัน`:'';
  const metricCard=(label,key,format=number)=>[
    label,summary[key],previousSummary?.[key],format,summary[key],null,Boolean(comparison),priorLabel
  ];
  return metrics([metricCard('ยอดตามแพลตฟอร์ม','gmvCents',money),metricCard('ออเดอร์ตามไฟล์','orders'),
    metricCard('คลิก','clicks')])+
    `<p class="meta coverage-note">${h(covered+previousCoverage)}</p>`+
    (coverage.missingDays>0?`<p class="notice">${h(covered)} · วันที่ขาดยังไม่ทราบยอด</p>`:'')+
    `<div class="desktop-detail">${tabBar('marketing',tab)}${body}</div>`+notes;
}
export function render(page,data,tab,metric='impressions',limit=50,settingsAvailable=false) {
  if (page==='products') return productView(data,limit,settingsAvailable);
  if (page==='channels') return channelView(data,tab??'performance');
  return marketing(data,tab??'channels',metric,limit);
}
