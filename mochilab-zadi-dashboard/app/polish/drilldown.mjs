import {routes} from './routes.mjs';

export const ordersLink=(date,channel,sku)=>routes.orders+'?'+new URLSearchParams({
  from:date,to:date,channel,...(sku?{sku}:{})
});
export const productLink=(period,sku)=>routes.products+'?'+new URLSearchParams({...period,sku});
export const channelLink=(period,channel)=>routes.channels+'?'+new URLSearchParams({...period,channel});
export const campaignLink=campaign=>routes.campaigns+'?'+new URLSearchParams({
  month:campaign.from.slice(0,7),campaign:campaign.id
});
