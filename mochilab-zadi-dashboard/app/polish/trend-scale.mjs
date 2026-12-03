export function trendScale(values,{clipSpikes=false}={}){
  const max=Math.max(0,...values);
  if(!max) return {ceiling:100,ticks:[0]};
  let scaleMax=max;
  if(clipSpikes){
    const sorted=values.toSorted((a,b)=>a-b);
    const percentile=sorted[Math.ceil(sorted.length*.9)-1];
    const next=sorted.at(-2);
    if(percentile>0&&max>4*percentile) scaleMax=next;
  }
  const padded=scaleMax*1.1;
  const quantum=10**Math.max(0,Math.floor(Math.log10(padded))-1);
  const ceiling=Math.ceil(padded/quantum)*quantum;
  const target=ceiling/4,base=10**Math.floor(Math.log10(target));
  const step=Math.max(1,[1,2,2.5,5,10].map(multiplier=>base*multiplier).find(value=>value>=target));
  const ticks=Array.from({length:Math.floor(ceiling/step)+1},(_,i)=>Math.round(i*step));
  if(max>ceiling&&step>=2) ticks.splice(1,0,Math.round(step/2));
  return {ceiling,ticks};
}

export function trendAxis(values,{cap=Infinity,currency=false}={}){
  const min=Math.min(0,...values), max=Math.min(cap,Math.max(0,...values));
  const target=(max-min)/4||1;
  const base=10**Math.floor(Math.log10(target));
  const step=Math.max(currency?100:1,Math.ceil([1,2,2.5,5,10].map(size=>size*base).find(size=>size>=target)));
  const floor=Math.floor(min/step)*step;
  const ceiling=Math.max(step,Math.ceil(max/step)*step);
  return {floor,ceiling,ticks:Array.from({length:Math.round((ceiling-floor)/step)+1},(_,i)=>floor+i*step)};
}
