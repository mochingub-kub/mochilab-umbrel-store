export const routes={
  overview:'/',products:'/insights/products',channels:'/insights/channels',orders:'/insights/orders',
  compare:'/compare',marketing:'/growth/analytics',campaigns:'/growth/campaigns',
  data:'/manage/data',settings:'/manage/settings'
};
export const aliases=new Map(['products','channels','orders','marketing','data','settings'].map(key=>['/'+key,routes[key]]));
export const pageKeys=new Map(Object.entries(routes).map(([key,path])=>[path,key]));
export const section=path=>path.startsWith('/insights/')?'insights':path.startsWith('/growth/')?'growth':
  path.startsWith('/manage/')?'manage':pageKeys.get(path);
