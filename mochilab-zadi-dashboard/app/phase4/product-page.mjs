import {request} from '/polish/api-client.mjs';
import {drawTrend,drawContribution} from '/polish/trends.mjs';
import {routes} from '/polish/routes.mjs';
import {ordersLink} from '/polish/drilldown.mjs';
import {thaiDate} from '/polish/dates.mjs';
import {esc} from '/phase3/data-view.mjs';

export async function mountProductDetail(root,period,sku,active) {
  root.hidden=!sku;
  if(!sku) return;
  root.textContent='กำลังโหลดรายละเอียดสินค้า';
  try {
    const data=await request('/api/product-detail?'+new URLSearchParams({...period,sku}));
    if(!active()) return;
    root.innerHTML=`<div class="product-detail-head"><div><p class="product-sku">${esc(data.sku)}</p><h2 translate="no">${esc(data.name)}</h2></div>
      <a class="drill-link" href="${esc(routes.products+'?'+new URLSearchParams(period))}">ปิดรายละเอียด</a></div>
      <p class="meta">${thaiDate(period.from)} – ${thaiDate(period.to)}</p>
      <div data-trend-chart><div class="trend-body"></div></div><h3>ยอดขายสินค้าตามช่องทาง</h3><div class="contribution" data-contribution></div>
      ${data.estimate?`<p class="meta">${esc(data.estimate)}</p>`:''}`;
    if(data.daily.some(row=>row.salesCents!=null)) drawTrend(root.querySelector('[data-trend-chart]'),data.daily,{
      channel:period.channel,onDay:row=>ordersLink(row.date,period.channel,sku)
    });
    else root.querySelector('.trend-body').textContent='ยังไม่มีข้อมูลรายวันในช่วงนี้';
    drawContribution(root.querySelector('[data-contribution]'),data.channels);
  } catch(error) {
    if(active()) root.textContent=error.message;
  }
}
