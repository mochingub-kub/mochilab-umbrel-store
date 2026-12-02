export function moneyFormatter({decimals=2,symbol=true}={}){
  const formatter=new Intl.NumberFormat('th-TH',{minimumFractionDigits:decimals,maximumFractionDigits:decimals,
    ...(symbol?{style:'currency',currency:'THB'}:{})});
  return cents=>cents===null||cents===undefined?'—':formatter.format(cents/100);
}

export const money=moneyFormatter();

export function moneyColumn(values,{symbol=true}={}){
  return moneyFormatter({decimals:values.some(value=>Number.isFinite(value)&&value%100!==0)?2:0,symbol});
}
