// A report yields its SQL reads so the same calculations can run on SQLite and D1.
export const allRows = (sql,...args) => ({sql,args,first:false});
export const firstRow = (sql,...args) => ({sql,args,first:true});

export function readSync(db,report) {
  let result;
  for (;;) {
    const step=report.next(result);
    if (step.done) return step.value;
    const {sql,args,first}=step.value;
    const query=db.prepare(sql);
    result=first?query.get(...args):query.all(...args);
  }
}
