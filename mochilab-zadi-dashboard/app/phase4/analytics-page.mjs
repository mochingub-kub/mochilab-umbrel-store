import {drawContribution} from '/polish/trends.mjs';
import {categoryLabel} from '/polish/categories.mjs';
import {mountProductDetail} from './product-page.mjs';
import {focusControl,syncDropdown} from '/polish/dropdown.mjs';
import {request} from '/polish/api-client.mjs';
import {render,tabs,trafficMetrics} from './analytics-view.mjs';

const categoryColors={skincare:'#c2410c',makeup:'#0f766e',perfume:'#6d28d9',free_gift:'#1d4ed8'};

export function mount(main,signal) {

  const page=main.dataset.page;
  const root=main.querySelector('#detail-content');
  const status=main.querySelector('#detail-status');
  const form=main.querySelector('#detail-filters');
  const params=new URLSearchParams(location.search);
  const defaults={marketing:'channels'};
  const product=main.querySelector('[data-product-detail]');
  const sku=page==='products'?params.get('sku'):null;
  let tab=Object.hasOwn(tabs[page]??{},params.get('tab'))?params.get('tab'):defaults[page];
  const oldTab=page==='channels'&&params.get('tab');
  const legacySection={performance:'channel-performance',basket:'channel-basket',monthly:'channel-monthly'}[oldTab];
  let metric=Object.hasOwn(trafficMetrics,params.get('metric'))?params.get('metric'):'impressions';
  let chartMetric=params.get('chartMetric')??params.get('monthlyMetric')??'all';
  let data,sequence=0,visibleRows=50,showZero=false;
  let monthPreset=page==='marketing'&&params.get('compare')==='calendar-month';

  function draw(focus) {
    if (!data) return;
    const openDetails=['.traffic-values','[data-marketing-notes]'].filter(selector=>root.querySelector(selector)?.open);
    const settingsAvailable=true;
    root.innerHTML=render(page,data,tab,metric,visibleRows,settingsAvailable,showZero,chartMetric);
    const category=root.querySelector('[data-category-contribution]');
    if(category){
      const groups=data.categoryRollups.filter(row=>row.salesCents!==0).map(row=>({...row,channel:row.category}));
      drawContribution(category,groups,null,{showUnits:true,label:categoryLabel,groupColor:row=>categoryColors[row.channel]??'#52525b',group:'หมวดหมู่'});
    }
    for(const selector of openDetails){
      const details=root.querySelector(selector);
      if(details) details.open=true;
    }
    if(focus==='zero') root.querySelector('[data-show-zero]')?.focus();
    if (focus==='tab') root.querySelector('[aria-pressed="true"]')?.focus();
    if (focus==='more') (root.querySelector('[data-more]')??root.querySelector('.table-wrap'))?.focus();
    if(focus==='metric'||focus==='chart') queueMicrotask(()=>focusControl(root.querySelector(focus==='metric'?'#traffic-metric':'#traffic-chart-metric')));
  }
  function urlState() {
    if (!data) return;
    const query=new URLSearchParams(data.period);
    if (tab) query.set('tab',tab);
    if(sku) query.set('sku',sku);
    if (page==='marketing') {
      query.set('metric',metric);
      if(chartMetric!=='all') query.set('chartMetric',chartMetric);
      if (monthPreset) query.set('compare','calendar-month');
    }
    history.replaceState(history.state,'',location.pathname+'?'+query);
  }
  async function load(query) {
    const run=++sequence;
    status.textContent='กำลังโหลดรายงาน';
    try {
      const value=await request('/api/'+page+'?'+query);
      if (signal.aborted||run!==sequence) return;
      data=value;
      if(page==='marketing'&&!['all','clicks',data.period.platform==='Shopee'?'visitors':'impressions'].includes(chartMetric)) chartMetric='all';
      visibleRows=50;
      for (const [key,result] of Object.entries(data.period)) {
        const field=form.elements.namedItem(key);
        if (field) field.value=result;
      }
      draw();
      urlState();
      if(run===1&&legacySection&&oldTab!=='performance') root.querySelector('#'+legacySection)?.scrollIntoView();
      form.dataset.appliedPeriod=new URLSearchParams(data.period).toString();
      form.dispatchEvent(new CustomEvent('zadi:period',{detail:data.period}));
      status.textContent='';
      if(product) await mountProductDetail(product,data.period,sku,()=>!signal.aborted&&run===sequence);
    } catch (error) {
      if (signal.aborted||run!==sequence) return;
      data=null;
      root.replaceChildren();
      status.textContent=error.message||'โหลดรายงานไม่สำเร็จ';
    }
  }
  root.addEventListener('click',event=>{
    const button=event.target.closest('button[data-tab],button[data-more],button[data-show-zero]');
    if (!button) return;
    if(button.hasAttribute('data-show-zero')){
      showZero=!showZero;
      draw('zero');
      return;
    }
    if (button.hasAttribute('data-more')) {
      visibleRows+=50;
      draw('more');
      return;
    }
    tab=button.dataset.tab;
    visibleRows=50;
    draw('tab');
    urlState();
  });
  root.addEventListener('change',event=>{
    if(event.target.id==='traffic-chart-metric'){
      chartMetric=event.target.value;
      draw('chart');
      urlState();
      return;
    }
    if (event.target.id!=='traffic-metric') return;
    metric=event.target.value;
    draw('metric');
    urlState();
  });
  if(page==='marketing') form.addEventListener('zadi:range',event=>{
    monthPreset=event.detail.preset==='month'||event.detail.preset==='previous';
  });
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const query=new URLSearchParams(new FormData(form));
    if (monthPreset) query.set('compare','calendar-month');
    load(query);
  });
  for (const [key,value] of params) {
    const field=form.elements.namedItem(key);
    if(field){field.value=value;syncDropdown(field);}
  }
  return load(params);
}
