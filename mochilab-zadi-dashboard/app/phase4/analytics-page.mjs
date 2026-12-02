import {request} from '/polish/api-client.mjs';
import {drawTrend,drawContribution} from '/polish/trends.mjs';
import {render,tabs,trafficMetrics} from './analytics-view.mjs';

export function mount(main,signal) {

  const page=main.dataset.page;
  const root=main.querySelector('#detail-content');
  const status=main.querySelector('#detail-status');
  const form=main.querySelector('#detail-filters');
  const params=new URLSearchParams(location.search);
  const defaults={channels:'performance',marketing:'channels'};
  let tab=Object.hasOwn(tabs[page]??{},params.get('tab'))?params.get('tab'):defaults[page];
  let metric=Object.hasOwn(trafficMetrics,params.get('metric'))?params.get('metric'):'impressions';
  let data,sequence=0,visibleRows=50;
  let monthPreset=page==='marketing'&&params.get('compare')==='calendar-month';

  function draw(focus) {
    if (!data) return;
    const notes=root.querySelector('details')?.open;
    const settingsAvailable=Boolean(document.querySelector('.top-tabs a[href="/settings"]'));
    root.innerHTML=render(page,data,tab,metric,visibleRows,settingsAvailable);
    const chart=root.querySelector('[data-trend-chart]');
    if(chart) drawTrend(chart,data.trend.rows,{compare:!!data.comparison,monthly:data.trend.unit==='month',channel:data.period.channel});
    if(page==='channels') drawContribution(root.querySelector('[data-contribution]'),data.channels);
    if (notes && root.querySelector('details')) root.querySelector('details').open=true;
    if (focus==='tab') root.querySelector('[aria-pressed="true"]')?.focus();
    if (focus==='more') (root.querySelector('[data-more]')??root.querySelector('.table-wrap'))?.focus();
    if (focus==='metric') root.querySelector('#traffic-metric')?.focus();
  }
  function urlState() {
    if (!data) return;
    const query=new URLSearchParams(data.period);
    if (tab) query.set('tab',tab);
    if (page==='marketing') {
      query.set('metric',metric);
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
      visibleRows=50;
      for (const [key,result] of Object.entries(data.period)) {
        const field=form.elements.namedItem(key);
        if (field) field.value=result;
      }
      draw();
      urlState();
      form.dataset.appliedPeriod=new URLSearchParams(data.period).toString();
      form.dispatchEvent(new CustomEvent('zadi:period',{detail:data.period}));
      status.textContent='';
    } catch (error) {
      if (signal.aborted||run!==sequence) return;
      data=null;
      root.replaceChildren();
      status.textContent=error.message||'โหลดรายงานไม่สำเร็จ';
    }
  }
  root.addEventListener('click',event=>{
    const button=event.target.closest('button[data-tab],button[data-more]');
    if (!button) return;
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
  form.elements.namedItem('platform')?.addEventListener('change',event=>{
    if (monthPreset) {
      const query=new URLSearchParams(new FormData(form));
      query.set('compare','calendar-month');
      load(query);
    } else load(new URLSearchParams({platform:event.target.value}));
  });
  for (const [key,value] of params) {
    const field=form.elements.namedItem(key);
    if (field) field.value=value;
  }
  return load(params);
}
