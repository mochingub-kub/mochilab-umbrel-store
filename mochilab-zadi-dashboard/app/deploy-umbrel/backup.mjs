import {mkdirSync,readdirSync,rmSync,statSync} from 'node:fs';
import {resolve,basename} from 'node:path';
import {DatabaseSync} from 'node:sqlite';

export function runOnlineBackup(dbPath,backupDir,{keepDays=30,now=new Date()}={}) {
  const src=resolve(dbPath);
  const dir=resolve(backupDir);
  mkdirSync(dir,{recursive:true,mode:0o700});
  const stamp=now.toISOString().replace(/[:.]/g,'-');
  const dest=resolve(dir,`zadi-${stamp}.sqlite`);
  const db=new DatabaseSync(src,{readOnly:true});
  try {
    db.exec(`VACUUM INTO '${dest.replace(/'/g,"''")}'`);
  } finally {
    db.close();
  }
  const check=new DatabaseSync(dest,{readOnly:true});
  try {
    const row=check.prepare('PRAGMA integrity_check').get();
    if(row?.integrity_check!=='ok') throw new Error('Backup integrity_check failed: '+JSON.stringify(row));
  } finally {
    check.close();
  }
  const cutoff=now.getTime()-keepDays*86400000;
  const pruned=[];
  for(const name of readdirSync(dir)) {
    if(!/^zadi-.*\.sqlite$/.test(name)||name===basename(dest)) continue;
    const full=resolve(dir,name);
    if(statSync(full).mtimeMs<cutoff) {
      rmSync(full,{force:true});
      pruned.push(name);
    }
  }
  return {dest,size:statSync(dest).size,pruned};
}

export function scheduleNightlyBackup(dbPath,backupDir,{keepDays=30,hourUtc=20}={}) {
  // Default 20:00 UTC = 03:00 Asia/Bangkok.
  let timer=null;
  const arm=()=>{
    const now=new Date();
    const next=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate(),hourUtc,0,0,0));
    if(next.getTime()<=now.getTime()) next.setUTCDate(next.getUTCDate()+1);
    timer=setTimeout(()=>{
      try { runOnlineBackup(dbPath,backupDir,{keepDays}); }
      catch(error) { console.error('Nightly SQLite backup failed:',error.message); }
      arm();
    },next.getTime()-now.getTime());
    timer.unref?.();
  };
  arm();
  return ()=>clearTimeout(timer);
}

if(import.meta.url==='file://'+process.argv[1]) {
  const [dbPath,backupDir,keep]=process.argv.slice(2);
  if(!dbPath||!backupDir) {
    console.error('Usage: node deploy-umbrel/backup.mjs <dbPath> <backupDir> [keepDays]');
    process.exit(2);
  }
  console.log(JSON.stringify(runOnlineBackup(dbPath,backupDir,{keepDays:Number(keep??30)})));
}
