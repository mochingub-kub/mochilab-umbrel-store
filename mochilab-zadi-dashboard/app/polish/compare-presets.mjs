function shifted(date,years,months) {
  const day=Number(date.slice(-2));
  const first=new Date(date.slice(0,7)+'-01T00:00:00Z');
  first.setUTCFullYear(first.getUTCFullYear()+years,first.getUTCMonth()+months,1);
  const last=new Date(first);
  last.setUTCMonth(last.getUTCMonth()+1,0);
  first.setUTCDate(Math.min(day,last.getUTCDate()));
  return first.toISOString().slice(0,10);
}

export function monthPair(today) {
  const from=today.slice(0,7)+'-01';
  return {a:{from:shifted(from,0,-1),to:shifted(today,0,-1)},b:{from,to:today}};
}

export function yearPair({from,to}) {
  return {a:{from:shifted(from,-1,0),to:shifted(to,-1,0)},b:{from,to}};
}
