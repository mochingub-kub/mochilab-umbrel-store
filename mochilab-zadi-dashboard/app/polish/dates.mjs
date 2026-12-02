export function thaiDate(iso){
  const m=/^(\d{4})-(\d\d)-(\d\d)(?:$|[T ])/.exec(iso??'');
  return m?m[3]+'/'+m[2]+'/'+(Number(m[1])+543):'';
}
