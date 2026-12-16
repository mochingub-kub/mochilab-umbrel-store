import {controlIcon,reportIcon} from '../polish/report-icons.mjs';
import {marketingTrafficChart} from '../polish/marketing-chart.mjs';
import {productLink} from '../polish/drilldown.mjs';
import {thaiDate} from '../polish/dates.mjs';
import {categoryLabel} from '../polish/categories.mjs';
import {money,moneyColumn} from '../polish/money.mjs';
import {change,deltaIndicator,displayChange} from '../polish/delta.mjs';
import {esc} from '../phase3/data-view.mjs';

const numeral=new Intl.NumberFormat('th-TH',{maximumFractionDigits:2});
export const number=n=>n===null||n===undefined?'—':numeral.format(n);
export {money};
const formatPercent=new Intl.NumberFormat('th-TH',{style:'percent',maximumFractionDigits:1});
const percent=n=>n==null?'—':formatPercent.format(n);
export const names={products:'สินค้า',channels:'ช่องทาง',marketing:'การตลาด'};
export const tabs={marketing:{channels:'ช่องทาง',products:'สินค้า',traffic:'แหล่งเข้าชม'}};
export const trafficMetrics={impressions:'การเห็น / การชม',clicks:'คลิก',orders:'ออเดอร์',gmvCents:'ยอดตามแพลตฟอร์ม'};
const ranges=['Shopee','TikTok','Facebook','Lazada','Thaimart','LINE','EVE AND BOY','Other'];
const channelLabel=c=>c==='TikTok'?'TikTok Shop':c;
const h=esc;
const shortMonth=new Intl.DateTimeFormat('th-TH',{month:'short',timeZone:'UTC'});
const empty='ยังไม่มีข้อมูลในช่วงนี้';
const productTypes={Single:'สินค้าปกติ',Bundle:'ชุดสินค้า',Gift:'ของแถม',Tester:'สินค้าทดลอง',Unverified:'ยังไม่ยืนยัน'};
const deltaMarkup=deltaIndicator;
const metricIcons={
  'ยอดขาย':'sales','ยอดตามแพลตฟอร์ม':'sales','ออเดอร์':'orders','ออเดอร์ตามไฟล์':'orders',
  'ยอดเฉลี่ยต่อออเดอร์':'average','ชิ้นต่อออเดอร์':'rate','คลิก':'clicks'
};
const metrics=values=>`<div class="detail-metrics">${values.map(([label,value,before,format=number,deltaNow=value,note,showChange=true,priorLabel='ช่วงก่อน'])=>{
  const ratio=showChange?displayChange(deltaNow,before,{money:format===money}):null;
  const base=before===null||before===undefined?'ไม่มีข้อมูลเทียบช่วงก่อน':
    (showChange&&ratio===null&&deltaNow===before?'คงที่ · ':'')+'จาก '+format(before)+' '+priorLabel;
  return `<article class="panel detail-kpi"><h2>${reportIcon(metricIcons[label])}${h(label)}</h2><strong class="number">${h(format(value))}</strong>
    <p class="meta">${ratio===null?'':deltaMarkup(ratio)}<span class="kpi-baseline">${h(base)}</span>${note?`<span class="kpi-scope">${h(note)}</span>`:''}</p></article>`;
}).join('')}</div>`;
const numeric=heading=>/^(?:ชิ้น|จำนวน|ยอด|ออเดอร์|เฉลี่ย|มัธยฐาน|สัดส่วน|หน่วย|CTR|คลิก|การเห็น|อัตรา|เปลี่ยนแปลง)/.test(heading);
const table=(heads,rows,description,{limit=Infinity,formatLastCell=h,formatFirstCell=h,moneyColumns=[],headerTips={}}={})=>{
  const currency=new Map(moneyColumns.map(column=>[column,moneyColumn(rows.map(row=>row[column]))]));
  const isNumeric=(key,i)=>numeric(key)||currency.has(i);
  const headers=heads.map((key,i)=>{
    const tip=headerTips[key];
    return `<th scope="col"${isNumeric(key,i)?' class="numeric"':''}${tip?` title="${h(tip)}" aria-description="${h(tip)}"`:''}>${h(key)}</th>`;
  });
  return `<div class="table-wrap" tabindex="0"><table aria-label="${h(description)}"><thead><tr>${headers.join('')}</tr></thead><tbody>${rows.length?rows.slice(0,limit).map(row=>`<tr>${row.map((v,i)=>`<td${isNumeric(heads[i],i)?' class="numeric"':''}>${currency.has(i)?h(currency.get(i)(v)):i===heads.length-1?formatLastCell(v):i===0?formatFirstCell(v):h(v)}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${heads.length}">${empty}</td></tr>`}</tbody></table></div>${rows.length>limit?`<button class="plain" type="button" data-more>แสดงเพิ่ม (ตอนนี้ ${number(limit)} จาก ${number(rows.length)} แถว)</button>`:''}`;
};
const info=text=>text?`<details class="info-note"><summary aria-label="ข้อมูลเพิ่มเติม">${controlIcon('info')}</summary><span>${h(text)}</span></details>`:'';
const panel=(title,body,{id='',note='',icon='table'}={})=>`<section class="panel detail-panel"${id?` id="${id}"`:''}><div class="report-panel-heading"><h2>${reportIcon(icon)}${h(title)}</h2>${info(note)}</div>${body}</section>`;
const options=(entries,current)=>Object.entries(entries).map(([key,name])=>`<option value="${h(key)}" ${key===current?'selected':''}>${h(name)}</option>`).join('');
export function controls(page,period={}) {
  const market=page==='marketing';
  return `<form id="detail-filters" class="live-filters" aria-label="ตัวกรองรายงาน">
    <label>ตั้งแต่ <input name="from" type="hidden" data-date-be value="${h(period.from)}" data-required></label>
    <label>ถึง <input name="to" type="hidden" data-date-be value="${h(period.to)}" data-required></label>
    <label>${market?'แพลตฟอร์ม':'ช่องทาง'} <select name="${market?'platform':'channel'}"${market?'':' data-multi-channel'}>${market?
      options({TikTok:'TikTok Shop',Shopee:'Shopee'},period.platform):
      options({all:'ทุกช่องทาง',...Object.fromEntries(ranges.map(c=>[c,channelLabel(c)]))},period.channel)}</select></label>
    </form>`;
}
function tabBar(page,active) {
  return `<nav class="detail-tabs" aria-label="มุมมองรายงาน">${Object.entries(tabs[page]).map(([key,name])=>
    `<button type="button" data-tab="${key}" aria-pressed="${key===active}">${name}</button>`).join('')}</nav>`;
}
function productView(data,limit,settingsAvailable) {
  const {products,categoryRollups=[]}=data;
  const visible=products.filter(row=>row.salesCents!==0||row.previousSalesCents!==0);
  const hasCategories=visible.some(row=>Boolean(row.category));
  const chart=table(['สินค้า / SKU',...(hasCategories?['หมวดหมู่']:[]),'ประเภท','ชิ้น','ชิ้นช่วงก่อน','ยอดขาย','ยอดช่วงก่อน','เปลี่ยนแปลง'],
    visible.map(p=>[[p.product||p.sku,p.sku],...(hasCategories?[categoryLabel(p.category)+(p.mixedCategory?' · ชุดผสม':'')]:[]),
      productTypes[p.type]??p.type??'—',number(p.units),number(p.previousUnits),p.salesCents,
      p.previousSalesCents,change(p.salesCents,p.previousSalesCents)]),'ยอดขายรายสินค้า',{limit,formatLastCell:deltaMarkup,
      formatFirstCell:([name,sku])=>`<a class="product-name drill-link" translate="no" href="${h(productLink(data.period,sku))}" title="${h(name)}">${h(name)}</a><small class="channel-source-note">${h(sku)}</small>`,
      moneyColumns:hasCategories?[5,6]:[4,5]});
  const categoryPanel=hasCategories&&categoryRollups.some(row=>row.salesCents!==0)?
    panel('ยอดขายตามหมวดหมู่','<div class="contribution category-contribution" data-category-contribution></div>',{icon:'share'}):'';
  const categoryLink=!hasCategories&&visible.length>0&&settingsAvailable?
    '<p class="category-settings"><a href="/manage/settings">ตั้งหมวด</a></p>':'';
  return (visible.length?'':'<p class="report-empty">ยังไม่มีข้อมูลสินค้าในช่วงนี้ ลองเปลี่ยนตัวกรอง</p>')+
    categoryPanel+categoryLink+
    `<div class="desktop-detail">${panel('ยอดขายรายสินค้า','<p class="meta">เทียบกับช่วงก่อนหน้าที่มีจำนวนวันเท่ากัน</p>'+chart)}</div>`;
}
function channelView(data,showZero) {
  const {summary,channels,baskets,monthly,zeroValue=[]}=data;
  const visible=channels.filter(row=>showZero||row.salesCents!==0);
  const toggle=channels.some(row=>row.salesCents===0)?
    `<button class="channel-zero-toggle" type="button" role="switch" data-show-zero aria-checked="${showZero}">แสดงช่องทางที่ไม่มียอด</button>`:'';
  const samples=zeroValue.filter(row=>row.samples||row.freeGiftLines).map(row=>
    [channelLabel(row.channel),...(row.samples?[`ตัวอย่าง affiliate ${number(row.samples)} ออเดอร์`]:[]),
      ...(row.freeGiftLines?[`ของแถม ${number(row.freeGiftLines)} บรรทัด`]:[])].join(' · '));
  const estimate=channels.find(row=>row.note)?.note;
  const notes=[estimate,...samples].filter(Boolean).join('\n');
  const performance=table(['ช่องทาง','ยอดขาย','ออเดอร์','ชิ้น','เฉลี่ย/ออเดอร์','มัธยฐาน','ชิ้น/ออเดอร์','สัดส่วนยอด'],
    visible.map(r=>[channelLabel(r.channel)+(r.note?' · ประมาณการ':''),r.salesCents,number(r.note?null:r.orders),number(r.units),r.orders?r.aovCents:null,
      r.orders?r.medianCents:null,number(r.orders?r.unitsPerOrder:null),percent(summary.salesCents?r.contribution:null)]),'ประสิทธิภาพช่องทาง',{moneyColumns:[1,4,5]});
  const basket=table(['ช่วงมูลค่า','ออเดอร์','ยอดขาย','สัดส่วนออเดอร์','สัดส่วนยอด'],
    baskets.map(b=>[b.label,number(b.orders),b.salesCents,percent(b.orderShare),percent(b.salesShare)]),'ช่วงมูลค่าตะกร้า',{moneyColumns:[2]});
  const months=table(['เดือน','ยอดขาย','ออเดอร์','ชิ้น',...visible.map(c=>channelLabel(c.channel))],
    monthly.map(r=>[r.date.slice(5)+'/'+(Number(r.date.slice(0,4))+543),r.salesCents,number(r.orders),number(r.units),
      ...visible.map(c=>r.channels[c.channel]??0)]),'ยอดขายรายเดือน',{moneyColumns:[1,...visible.map((_,i)=>i+4)]});
  return (summary.units===0&&summary.salesCents===0?'<p class="report-empty">ยังไม่มีข้อมูลยอดขายในช่วงนี้ ลองเปลี่ยนตัวกรอง</p>':'')+
    `<div class="desktop-detail channel-sections">${panel('ประสิทธิภาพแต่ละช่องทาง',toggle+performance,{id:'channel-performance',note:notes})}
      ${panel('มูลค่าต่อออเดอร์',basket,{id:'channel-basket'})}${data.period.from.slice(0,7)!==data.period.to.slice(0,7)?panel('ยอดขายรายเดือน',months,{id:'channel-monthly'}):''}</div>`;
}
const barList=(rows,{value,label,detail,max})=>`<ul class="mk-bars">${rows.map(row=>`<li>
  <span class="mk-name">${h(row.label??row.id)}</span>
  <span class="mk-track" aria-hidden="true"><i style="--size:${max>0?Math.max(0,value(row))/max*100:0}%"></i></span>
  <b class="number">${h(label(row))}</b><small class="number">${h(detail(row))}</small></li>`).join('')}</ul>`;
function marketingVisuals(channels){
  const selling=channels.filter(row=>row.gmvCents>0).toSorted((a,b)=>b.gmvCents-a.gmvCents);
  if(!selling.length) return '';
  const total=selling.reduce((sum,row)=>sum+row.gmvCents,0);
  const top=selling[0];
  const share=row=>total?row.gmvCents/total:0;
  const sales=barList(selling,{value:share,max:share(top),label:row=>percent(share(row)),detail:row=>money(row.gmvCents)});
  const efficient=channels.filter(row=>row.clicks>0&&row.orders!=null)
    .map(row=>({...row,per100:row.orders/row.clicks*100})).toSorted((a,b)=>b.per100-a.per100);
  const best=efficient[0];
  const perClick=new Intl.NumberFormat('th-TH',{maximumFractionDigits:1});
  const perSmall=new Intl.NumberFormat('th-TH',{maximumFractionDigits:2});
  const conversion=efficient.length?barList(efficient,{value:row=>row.per100,max:best.per100,
    label:row=>(row.per100<1?perSmall:perClick).format(row.per100)+' ออเดอร์',detail:row=>number(row.clicks)+' คลิก'}):'';
  return `<div class="mk-visuals">
    <section class="panel mk-card"><h2>${reportIcon('share')}ยอดขายมาจากไหน</h2>
      <p class="mk-headline">${h(top.label??top.id)} ทำยอดมากที่สุด <strong>${h(percent(share(top)))}</strong> ของยอดทั้งหมด</p>${sales}</section>
    ${conversion?`<section class="panel mk-card"><h2>${reportIcon('clicks')}ทุก 100 คลิก ได้กี่ออเดอร์</h2>
      <p class="mk-headline">${h(best.label??best.id)} เปลี่ยนคลิกเป็นออเดอร์ได้ดีที่สุด</p>${conversion}</section>`:''}
  </div>`;
}
function marketing(data,tab,metric,limit,chartMetric) {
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
    const warning=metric==='impressions'&&!comparable&&basisRows.length&&tab!=='traffic'?
      '<p class="notice">ฐานการเห็นและการชมอาจต่างกันระหว่างช่องทาง จึงแสดงแยกตามฐานของแต่ละแถว</p>':'';
    const sourceCtr=data.period?.platform==='Shopee'&&basisRows.some(row=>row.ctrBasis==='อัตราการคลิกตามต้นทาง');
    const ctrLabel=sourceCtr?'CTR ตามไฟล์ Shopee':'CTR';
    const ctrNote=sourceCtr?'CTR ของ LIVE ในไฟล์ Shopee คือจำนวนคลิก ÷ จำนวนการเข้าชม LIVE คลิกอาจมากกว่ายอดชม จึงเกิน 100% ได้':'';
    const groups=new Map();
    for(const row of sourceRows){
      const key=tab==='traffic'?JSON.stringify([row.reachBasis,row.from,row.to]):'all';
      if(!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(row);
    }
    if(!groups.size) groups.set('all',[]);
    const tables=[...groups].map(([key,items])=>{
      const dataColumns=[
        [trafficMetrics[metric],r=>field(metric)(r[metric]),metric],
        ...(metric!=='gmvCents'?[['ยอดตามแพลตฟอร์ม',r=>r.gmvCents,'gmvCents']]:[]),
        ['สัดส่วน',r=>percent(r.share),'share'],
        ...(metric!=='clicks'?[['คลิก',r=>number(r.clicks),'clicks']]:[]),
        [ctrLabel,r=>percent(r.ctr),'ctr'],['อัตราซื้อ',r=>percent(r.conversion),'conversion']
      ].filter(([, ,name])=>items.length?items.some(r=>r[name]!=null):name!=='share');
      const scope=key==='all'?'':(()=>{
        const [basis,from,to]=JSON.parse(key);
        return `<h3 class="traffic-group">${h([basis,from&&to?thaiDate(from)+' – '+thaiDate(to):''].filter(Boolean).join(' · '))}</h3>`;
      })();
      const bases=tab==='traffic'?[]:['ฐานการเข้าชม'];
      const rows=items.map(r=>[r.label??r.source??r.name??r.id,...(bases.length?[r.reachBasis??'—']:[]),
        ...dataColumns.map(([,display])=>display(r))]);
      const moneyIndex=dataColumns.findIndex(([, ,name])=>name==='gmvCents');
      return scope+table(['แหล่งข้อมูล',...bases,...dataColumns.map(([name])=>name)],rows,'ตัวเลขการตลาด',{limit,moneyColumns:moneyIndex<0?[]:[1+bases.length+moneyIndex]});
    });
    body=panel(tab==='traffic'?'แหล่งเข้าชมภายในช่องทาง':'ผลตามช่องทาง',
      picker+tables.join(''),{note:[tab==='traffic'?'ข้อมูลแหล่งเข้าชมเป็นส่วนหนึ่งของยอดช่องทาง':null,warning?'ฐานการเห็นและการชมอาจต่างกันระหว่างช่องทาง จึงแสดงแยกตามฐานของแต่ละแถว':null,ctrNote].filter(Boolean).join(' · ')});

  }
  const covered=`มีข้อมูล ${number(coverage.coveredDays)} จาก ${number(coverage.requestedDays)} วัน`;
  const previousCoverage=previousRequestedDays?
    ` · ${priorLabel} มีข้อมูล ${number(previousCoveredDays)}/${number(previousRequestedDays)} วัน`:'';
  const basis=[...new Set([...coverage.periods.map(p=>p.basis),data.ordersBasis,data.buyersBasis].filter(Boolean))];
  const notes=`<details class="panel detail-panel" data-marketing-notes><summary>ฐานข้อมูลและช่วงที่ครอบคลุม</summary>
    <ul>${[...basis,...data.warnings].map(note=>`<li>${h(note)}</li>`).join('')}</ul>
    <p class="meta">${h(covered+previousCoverage)}</p>
    ${data.sources?.length?`<h3>ไฟล์ที่ใช้</h3><ul>${data.sources.map(r=>`<li>${h(r.filename)} · ${h(thaiDate(r.from))} ถึง ${h(thaiDate(r.to))}</li>`).join('')}</ul>`:''}</details>`;
  const metricCard=(label,key,format=number)=>[
    label,summary[key],previousSummary?.[key],format,summary[key],null,Boolean(comparison),priorLabel
  ];
  return '<div class="marketing-summary">'+metrics([metricCard('ยอดตามแพลตฟอร์ม','gmvCents',money),metricCard('ออเดอร์ตามไฟล์','orders'),
    metricCard('คลิก','clicks')])+
    (coverage.missingDays>0?`<p class="notice">${h(covered+previousCoverage)} · วันที่ขาดยังไม่ทราบยอด</p>`:'')+
    '</div>'+marketingTrafficChart(data,chartMetric)+'<div class="marketing-breakdown">'+marketingVisuals(channels)+
    `<div class="desktop-detail">${tabBar('marketing',tab)}${body}</div>`+notes+'</div>';
}
export function render(page,data,tab,metric='impressions',limit=50,settingsAvailable=false,showZero=false,chartMetric='all') {
  if (page==='products') return productView(data,limit,settingsAvailable);
  if (page==='channels') return channelView(data,showZero);
  return marketing(data,tab??'channels',metric,limit,chartMetric);
}
