import {createHash,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {salesTotals} from '../phase1/report.mjs';

const bangkokDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok'});

function validToken(header,hashPath) {
  const token=/^Bearer ([A-Za-z0-9._~+/=-]+)$/i.exec(header??'')?.[1];
  if(!token) return false;
  let hash;
  try {
    hash=readFileSync(hashPath,'utf8').trim();
  } catch {
    return false;
  }
  if(!/^[a-f0-9]{64}$/i.test(hash)) return false;
  return timingSafeEqual(createHash('sha256').update(token).digest(),Buffer.from(hash,'hex'));
}

export function createSalesSummaryRoute(db,hashPath) {
  const lastUpload=db.prepare("SELECT MAX(created) AS timestamp FROM upload_jobs WHERE status='complete'");
  return (req,res,json)=>{
    if(req.method!=='GET') return json(res,405,{error:'GET required'},{Allow:'GET'});
    if(!validToken(req.headers.authorization,hashPath)) {
      return json(res,401,{error:'Bearer authorization required'},{'WWW-Authenticate':'Bearer'});
    }
    const today=bangkokDate.format(new Date());
    const monthStart=today.slice(0,7)+'-01';
    return json(res,200,{
      today:salesTotals(db,today,today),
      month_to_date:salesTotals(db,monthStart,today),
      data_updated_at:lastUpload.get().timestamp,
    });
  };
}
