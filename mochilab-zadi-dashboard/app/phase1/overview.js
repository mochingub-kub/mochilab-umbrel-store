import {campaignLink,channelLink,ordersLink,productLink} from '../polish/drilldown.mjs';
import {thaiDate} from '../polish/dates.mjs';
import {routes} from '../polish/routes.mjs';
import {request} from './polish/api-client.mjs';
import {categoryLabel} from '../polish/categories.mjs';
import {change as delta,changeClass,changeLabel,comparisonScopeNote,displayChange} from '../polish/delta.mjs';
import {money,moneyColumn} from '../polish/money.mjs';
import {drawTrend,drawContribution} from '../polish/trends.mjs';

export function mount(main,signal) {
  const form = main.querySelector('.live-filters');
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

  function deltaNode(change) {
    return make('span',changeLabel(change),changeClass(change));
  }

  function render(data,context) {
    const freshness=main.querySelector('.overview-freshness');
    const entries=context?.freshness??[];
    freshness.hidden=!entries.length;
    freshness.querySelector('ul').replaceChildren(...entries.map(({channel,day,daysBehind})=>{
      const row=make('li');
      row.append(make('span',channelLabel(channel)),make('strong',thaiDate(day)));
      if(daysBehind>3){
        row.dataset.stale='';
        row.append(make('span','ห่างจากวันสิ้นสุด '+integer.format(daysBehind)+' วัน','freshness-gap'));
      }
      return row;
    }));
    const prior=data.hasPreviousSalesRows?data.kpis.previous:null;
    const estimateNote=data.channels.find(item=>item.note)?.note;
    const info=main.querySelector('[data-estimate-note]');
    info.hidden=!estimateNote;
    info.querySelector('span').textContent=estimateNote??'';
    main.querySelector('.definitions').textContent='* ค่าเฉลี่ยต่อออเดอร์ใช้ยอดขายจากออเดอร์ที่นับได้';
    const coverage=main.querySelector('[data-sales-state]');
    coverage.hidden=data.hasSalesRows;
    const keys=['salesCents','orders','aovCents','units'];
    main.querySelectorAll('.metric:not(:has([data-units-per-order]))').forEach((metric,i)=>{
      const key=keys[i], format=i%2===0?money:val=>val==null?'—':integer.format(val);
      const noOrderData=(i===1&&data.period.channel==='EVE AND BOY')||(i===2&&!data.kpis.current.orders);
      const now=noOrderData||!data.hasSalesRows?null:data.kpis.current[key];
      const scope=(key==='salesCents'||key==='units')?data.comparable:null;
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
        if(ratio!==null) foot.append(deltaNode(ratio));
        foot.append(make('span',`${ratio===null&&deltaNow===before?'คงที่ · ':''}จาก ${format(before)} ช่วงก่อน`,'comparison kpi-baseline'));
      }
    });
    const scopeNote=comparisonScopeNote(data.comparable);
    const scope=main.querySelector('[data-sales-scope]');
    scope.textContent=scopeNote??'';
    scope.hidden=!scopeNote;
    const units=new Intl.NumberFormat('th-TH',{maximumFractionDigits:2});
    main.querySelector('[data-units-per-order]').textContent=data.unitsPerOrder===null?'—':units.format(data.unitsPerOrder);
    const trend=main.querySelector('[data-trend-chart]');
    trend.hidden=!data.hasSalesRows;
    if(data.hasSalesRows) drawTrend(trend,data.daily,{compare:!!prior,channel:data.period.channel,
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
    const tbody=main.querySelector('.products tbody');
    const productMoney=moneyColumn(data.topProducts.map(item=>item.salesCents));
    tbody.replaceChildren(...data.topProducts.map(item=>{
      const row=make('tr');
      const name=make('td');
      const product=make('a',item.product||item.sku,'item-name drill-link');
      product.href=productLink(data.period,item.sku);
      name.append(product);
      if(item.category) name.append(make('span',categoryLabel(item.category)+(item.mixedCategory?' · ชุดผสม':''),'product-category'));
      const change=make('td');
      change.append(deltaNode(delta(item.salesCents,item.previousSalesCents)));
      row.append(name,make('td',integer.format(item.units)),make('td',productMoney(item.salesCents)),change);
      return row;
    }));
    if (!data.topProducts.length) {
      const row=make('tr'), empty=make('td','ไม่มีสินค้าในช่วงนี้');
      empty.colSpan=4;
      row.append(empty);
      tbody.append(row);
    }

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
