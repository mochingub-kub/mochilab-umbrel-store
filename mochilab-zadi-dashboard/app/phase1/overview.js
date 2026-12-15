import {reportIcon} from '../polish/report-icons.mjs';
import {campaignLink,channelLink,ordersLink,productLink} from '../polish/drilldown.mjs';
import {routes} from '../polish/routes.mjs';
import {request} from './polish/api-client.mjs';
import {change as delta,comparisonScopeNote,deltaIndicator,displayChange} from '../polish/delta.mjs';
import {money} from '../polish/money.mjs';
import {drawTrend,drawContribution} from '../polish/trends.mjs';

export function mount(main,signal) {
  const form = main.querySelector('.live-filters');
  const labels=main.querySelectorAll('.metric-label');
  ['sales','orders','average','units','rate'].forEach((icon,i)=>labels[i].insertAdjacentHTML('afterbegin',reportIcon(icon)));
  for(const [id,icon] of [['daily-title','trend'],['products-title','table'],['channel-title','share']]){
    main.querySelector('#'+id).insertAdjacentHTML('afterbegin',reportIcon(icon));
  }
  const status = main.querySelector('#load-status');
  const integer = new Intl.NumberFormat('th-TH');
  const percent = new Intl.NumberFormat('th-TH',{style:'percent',maximumFractionDigits:1});
  const make = (tag, text, className) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const channelLabel = name=>name==='TikTok'?'TikTok Shop':name;

  const monthLabel=new Intl.DateTimeFormat('th-TH',{month:'short',timeZone:'UTC'});
  function appendDelta(parent,ratio){
    parent.insertAdjacentHTML('beforeend',deltaIndicator(ratio));
  }

  function render(data,context) {
    const prior=data.hasPreviousSalesRows?data.kpis.previous:null;
    const previous=data.previousPeriod;
    const calendar=previous?.calendarMonth;
    const previousDays=previous?(Date.parse(previous.to)-Date.parse(previous.from))/86400000+1:null;
    const base=calendar?monthLabel.format(new Date(previous.from+'T00:00:00Z')):previousDays+' วันก่อน';
    const estimateNote=data.channels.find(item=>item.note)?.note;
    const info=main.querySelector('[data-estimate-note]');
    info.hidden=!estimateNote;
    info.querySelector('span').textContent=estimateNote??'';
    main.querySelector('.definitions').hidden=true;
    const coverage=main.querySelector('[data-sales-state]');
    coverage.hidden=data.hasSalesRows;
    const keys=['salesCents','orders','aovCents','units'];
    main.querySelectorAll('.metric:not(:has([data-units-per-order]))').forEach((metric,i)=>{
      const key=keys[i], format=i%2===0?money:val=>val==null?'—':integer.format(val);
      const noOrderData=(i===1&&data.period.channel==='EVE AND BOY')||(i===2&&!data.kpis.current.orders);
      const now=noOrderData||!data.hasSalesRows?null:data.kpis.current[key];
      const scope=!calendar&&(key==='salesCents'||key==='units')?data.comparable:null;
      const deltaNow=scope?scope.current?.[key]:now;
      const before=!prior||(i===2&&!prior.orders)?null:scope?scope.previous?.[key]:prior[key];
      const value=metric.querySelector('.metric-value');
      value.replaceChildren();
      const chunks=format(now).split(',');
      chunks.forEach((part,index)=>{
        value.append(part);
        if (index<chunks.length-1) value.append(',',make('wbr'));
      });
      const foot=metric.querySelector('.metric-foot');
      foot.replaceChildren();
      if(before!=null&&now!=null) {
        const ratio=displayChange(deltaNow,before,{money:i%2===0});
        if(ratio!==null) appendDelta(foot,ratio);
        foot.append(make('span',`${ratio===null&&deltaNow===before?'คงที่ · ':''}เทียบ ${base} · ${format(before)}`,'comparison kpi-baseline'));
      }
    });
    const scopeNote=calendar?'':comparisonScopeNote(data.comparable);
    main.querySelector('[data-sales-scope]').hidden=true;
    const scope=main.querySelector('[data-scope-note]');
    scope.querySelector('span').textContent=scopeNote??'';
    scope.hidden=!scopeNote;
    const units=new Intl.NumberFormat('th-TH',{maximumFractionDigits:2});
    const unitValue=main.querySelector('[data-units-per-order]');
    unitValue.textContent=data.unitsPerOrder===null?'—':units.format(data.unitsPerOrder);
    const unitFoot=unitValue.nextElementSibling;
    unitFoot.replaceChildren();
    if(data.previousUnitsPerOrder!=null){
      const change=delta(data.unitsPerOrder,data.previousUnitsPerOrder);
      if(change!==null) appendDelta(unitFoot,change);
      unitFoot.append(make('span',`เทียบ ${base} · ${units.format(data.previousUnitsPerOrder)}`,'comparison kpi-baseline'));
    }
    const trend=main.querySelector('[data-trend-chart]');
    trend.hidden=!data.daily.some(row=>row.salesCents!=null);
    if(!trend.hidden) drawTrend(trend,data.daily,{compare:!!prior,channel:data.period.channel,
      onDay:row=>ordersLink(row.date,data.period.channel),campaigns:context?.campaigns??[],campaignLink});
    drawContribution(main.querySelector('[data-contribution]'),data.channels,channel=>channelLink(data.period,channel));
    const {pendingReturns,unknownSkuIssues,missingZortMatches,channelDrops,channelDropThreshold}=data.attention;
    const period=new URLSearchParams(data.period);
    const orders=check=>routes.orders+'?'+new URLSearchParams({...data.period,check});
    const attention=[
      ['รายการคืนสินค้ารอตรวจ',pendingReturns,'รายการ','returns'],
      ['รายการที่ไม่พบ SKU',unknownSkuIssues,'รายการ','sku'],
      ['ออเดอร์ที่ไม่พบใน ZORT',missingZortMatches,'ออเดอร์','zort']
    ].filter(([,count])=>count>0).map(([title,count,unit,check])=>[title,`${integer.format(count)} ${unit}`,orders(check)]);
    for (const item of channelDrops){
      period.set('channel',item.channel);
      attention.push([`${channelLabel(item.channel)} ลดเกิน ${percent.format(channelDropThreshold)}`,percent.format(item.change),routes.channels+'?'+period]);
    }
    if (!attention.length) attention.push(['ไม่มีรายการรอตรวจ','']);
    main.querySelector('.attention-list').replaceChildren(...attention.map(([title,value,link])=>{
      if (!value) return make('li',title,'empty');
      const item=make('li'),row=make(link?'a':'div',undefined,'issue-row');
      row.append(make('span',title,'issue-title'),make('span',value,'issue-value'));
      if(link){
        row.href=link;
        const mark=make('span','›','issue-link-mark');
        mark.setAttribute('aria-hidden','true');
        row.append(mark);
      }
      item.append(row);
      return item;
    }));
    const query=new URLSearchParams(data.period).toString();
    for(const link of main.querySelectorAll('[data-more]')){
      link.href=(link.dataset.more==='compare'?routes.compare:routes[link.dataset.more])+'?'+query;
    }
    const bars=main.querySelector('.top-bars');
    const peak=Math.max(1,...data.topProducts.flatMap(item=>[item.salesCents,item.previousSalesCents??0]));
    bars.replaceChildren(...data.topProducts.map(item=>{
      const row=make('li');
      const head=make('div',undefined,'top-bar-head');
      const product=make('a',item.product||item.sku,'item-name drill-link');
      product.href=productLink(data.period,item.sku);
      product.title=item.product||item.sku;
      product.setAttribute('translate','no');
      const figures=make('span',undefined,'top-bar-figures');
      figures.append(make('strong',money(item.salesCents)),make('small',integer.format(item.units)+' ชิ้น'));
      appendDelta(figures,delta(item.salesCents,item.previousSalesCents));
      head.append(product,figures);
      const now=make('span',undefined,'top-bar now'),before=make('span',undefined,'top-bar before');
      now.style.setProperty('--size',Math.max(0,item.salesCents)/peak*100+'%');
      before.style.setProperty('--size',Math.max(0,item.previousSalesCents??0)/peak*100+'%');
      now.setAttribute('aria-hidden','true');before.setAttribute('aria-hidden','true');
      row.append(head,now,before);
      return row;
    }));
    if (!data.topProducts.length) bars.replaceChildren(make('li','ไม่มีสินค้าในช่วงนี้','empty'));

  }

  let requestId=0;
  async function load(params='') {
    const id=++requestId;
    status.textContent='กำลังโหลดยอดขาย';
    try {
      const data=await request('/api/overview'+params);
      if (signal.aborted||id!==requestId) return;
      for (const key of ['from','to','channel']) form.elements.namedItem(key).value=data.period[key];
      form.elements.namedItem('compare').value=data.previousPeriod?'previous':'none';
      const context=await request('/api/overview-context?'+new URLSearchParams(data.period)).catch(()=>null);
      if(signal.aborted||id!==requestId) return;
      render(data,context);
      history.replaceState(history.state,'','/?'+new URLSearchParams({...data.period,compare:data.previousPeriod?'previous':'none'}));
      form.dataset.appliedPeriod=new URLSearchParams(data.period).toString();
      form.dispatchEvent(new CustomEvent('zadi:period',{detail:data.period}));
      status.textContent='';
    } catch (error) {
      if (signal.aborted||id!==requestId) return;
      status.textContent=error.status===400?'เลือกช่วงวันที่ไม่เกิน 31 วัน':'โหลดยอดขายไม่สำเร็จ ลองอีกครั้ง';
    }
  }
  form.addEventListener('submit',event=>{
    event.preventDefault();
    load('?'+new URLSearchParams(new FormData(form)));
  });
  return load(location.search);
}
