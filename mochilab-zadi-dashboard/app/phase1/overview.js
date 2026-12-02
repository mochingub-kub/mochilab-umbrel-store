import {request} from './polish/api-client.mjs';
import {categoryLabel} from '../polish/categories.mjs';
import {change as delta,changeClass,changeLabel,comparisonScopeNote,displayChange} from '../polish/delta.mjs';
import {money,moneyColumn} from '../polish/money.mjs';
import {drawDots} from '../polish/dots.mjs';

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

  function render(data) {
    const prior=data.kpis.previous;
    const estimateNote=data.channels.find(item=>item.note)?.note;
    main.querySelector('.definitions').textContent=estimateNote
      ? `* ยอดเฉลี่ยต่อออเดอร์ใช้เฉพาะยอดที่มีออเดอร์จริง · ${estimateNote}`
      : '* ยอดเฉลี่ยต่อออเดอร์ = ยอดขาย ÷ ออเดอร์ · ยอดขายสินค้าหลังส่วนลดร้าน · ยังไม่ได้ตั้งเป้ารายเดือน';
    const keys=['salesCents','orders','aovCents','units'];
    main.querySelectorAll('.metric').forEach((metric,i)=>{
      const key=keys[i], format=i%2===0?money:val=>integer.format(val);
      const noOrderData=i===2&&data.period.channel==='EVE AND BOY';
      const now=noOrderData?null:data.kpis.current[key];
      const scope=(key==='salesCents'||key==='units')?data.comparable:null;
      const deltaNow=scope?scope.current?.[key]:now;
      const before=scope?scope.previous?.[key]:prior?.[key];
      const value=metric.querySelector('.metric-value');
      value.replaceChildren();
      const chunks=format(now).split(',');
      chunks.forEach((part,index)=>{
        value.append(part);
        if (index<chunks.length-1) value.append(',',make('wbr'));
      });
      const foot=metric.querySelector('.metric-foot');
      foot.replaceChildren();
      if(before!=null&&!noOrderData) {
        const ratio=displayChange(deltaNow,before,{money:i%2===0});
        if(ratio!==null) foot.append(deltaNode(ratio));
        foot.append(make('span',`${ratio===null?'คงที่ · ':''}จาก ${format(before)} ช่วงก่อน`,'comparison kpi-baseline'));
      }
      const scopeNote=comparisonScopeNote(scope);
      if(scopeNote) foot.append(make('span',scopeNote,'kpi-scope'));
    });
    drawDots(main.querySelector("[data-dot-chart]"),data.daily,{compare:!!data.previousPeriod});
    const {pendingReturns,unknownSkuIssues,missingZortMatches,channelDrops,channelDropThreshold}=data.attention;
    const period=new URLSearchParams(data.period);
    const active=path=>document.querySelector(`.site-head a[href="${path}"]`)!==null;
    const orders=check=>active('/orders')?'/orders?'+new URLSearchParams({...data.period,check}):null;
    const attention=[
      ['รายการคืนสินค้ารอตรวจ',pendingReturns,'รายการ','returns'],
      ['รายการที่ไม่พบ SKU',unknownSkuIssues,'รายการ','sku'],
      ['ออเดอร์ที่ไม่พบใน ZORT',missingZortMatches,'ออเดอร์','zort']
    ].filter(([,count])=>count>0).map(([title,count,unit,check])=>[title,`${integer.format(count)} ${unit}`,orders(check)]);
    for (const item of channelDrops){
      period.set('channel',item.channel);
      attention.push([`${channelLabel(item.channel)} ลดเกิน ${percent.format(channelDropThreshold)}`,percent.format(item.change),active('/channels')?'/channels?'+period:null]);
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
      name.append(make('span',item.product||item.sku,'item-name'));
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
    const channelMoney=moneyColumn(data.channels.map(item=>item.salesCents));
    main.querySelector('.channels').replaceChildren(...data.channels.map(item=>{
      const row=make('li');
      row.style.setProperty('--share',item.share*100+'%');
      const value=make('span',channelMoney(item.salesCents),'channel-amount');
      value.append(make('span',percent.format(item.share),'channel-share'));
      const track=make('span',undefined,'share-track');
      track.setAttribute('aria-hidden','true');
      const name=make('span',channelLabel(item.channel),'channel-name');
      if(item.note) name.append(make('small',item.note,'channel-source-note'));
      row.append(name,value,track);
      return row;
    }));
    if (!data.channels.length) main.querySelector('.channels').append(make('li','ไม่มียอดขายในช่วงนี้'));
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
      render(data);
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
