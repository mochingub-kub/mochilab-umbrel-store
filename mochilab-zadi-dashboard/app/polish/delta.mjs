import {controlIcon} from './report-icons.mjs';

export const change=(now,prior)=>Number.isFinite(now)&&Number.isFinite(prior)&&prior!==0?(now-prior)/prior:null;

export function displayChange(now,prior,{money=false}={}){
  const ratio=change(now,prior);
  return ratio===null||Math.abs(prior)<(money?100:2)||Math.abs(ratio)<.0005?null:ratio;
}


const oneDecimalPercent=new Intl.NumberFormat('th-TH',{style:'percent',maximumFractionDigits:1});
export const changeLabel=ratio=>ratio===null?'—':(ratio>0?'+':'')+oneDecimalPercent.format(ratio);
export const changeClass=ratio=>ratio===null||ratio===0?'comparison':ratio>0?'delta':'delta down';


export function deltaIndicator(ratio) {
  const direction=ratio>0?'up':ratio<0?'down':'';
  const accessible=direction==='up'?'เพิ่มขึ้น ':direction==='down'?'ลดลง ':'';
  const label=ratio==null?'—':oneDecimalPercent.format(Math.abs(ratio));
  return `<span class="delta-indicator ${direction}">${controlIcon(direction)}<span class="visually-hidden">${accessible}</span>${label}</span>`;
}

export function comparisonScopeNote(comparable) {
  if(!comparable?.excluded.length) return '';
  const labels={TikTok:'TikTok Shop','EVE AND BOY':'EVE AND BOY (ประมาณการจากราคาที่ลูกค้าจ่ายหน้าร้าน)'};
  const channels=comparable.excluded.map(channel=>labels[channel]??channel).join(', ');
  return comparable.current?`เทียบช่องทางที่มีข้อมูลทั้งสองช่วง · ไม่รวม ${channels}`:
    `ไม่มีช่องทางที่มีข้อมูลทั้งสองช่วง · ไม่รวม ${channels}`;
}
