export function fullCalendarMonth({from,to}) {
  if(!from.endsWith('-01')||from.slice(0,7)!==to.slice(0,7)) return false;
  const next=new Date(to+'T00:00:00Z');
  next.setUTCDate(next.getUTCDate()+1);
  return next.getUTCDate()===1;
}

export function thaiDate(iso){
  const m=/^(\d{4})-(\d\d)-(\d\d)(?:$|[T ])/.exec(iso??'');
  return m?m[3]+'/'+m[2]+'/'+(Number(m[1])+543):'';
}
