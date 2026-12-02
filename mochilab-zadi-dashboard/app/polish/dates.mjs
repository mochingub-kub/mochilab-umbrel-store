const thaiDigits='๐๑๒๓๔๕๖๗๘๙';
const ascii=value=>String(value??'').replace(/[๐-๙]/g,digit=>thaiDigits.indexOf(digit)).trim();
const pad=value=>String(value).padStart(2,'0');
export function thaiDate(iso){
  const m=/^(\d{4})-(\d\d)-(\d\d)(?:$|[T ])/.exec(iso??'');
  return m?m[3]+'/'+m[2]+'/'+(Number(m[1])+543):'';
}
export function isoFromThai(value){
  const match=/^(\d{1,2})\/(\d{1,2})\/(\d{4,5})$/.exec(ascii(value))??
    /^(\d{2})(\d{2})(\d{4,5})$/.exec(ascii(value));
  if(!match) return '';
  const [,d,m,be]=match,year=Number(be)-543;
  if(year<1900||year>9999) return '';
  const iso=year+'-'+pad(m)+'-'+pad(d),parsed=new Date(iso);
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===iso?iso:'';
}

const monthLabel=new Intl.DateTimeFormat('th-TH-u-ca-buddhist',{month:'long',year:'numeric',timeZone:'UTC'});
const dayInMonth=(year,month,day)=>new Date(Date.UTC(year,month,day));
function install(iso,index){
  const label=iso.closest('label');
  if(!label) return;
  const caption=label.textContent.trim(),id='thai-date-'+index;
  const wrap=document.createElement('div');
  wrap.className='be-date';
  label.before(wrap);
  wrap.append(label);
  const input=document.createElement('input');
  input.type='text';
  input.id=id;
  input.required=iso.hasAttribute('data-required');
  input.autocomplete='off';
  input.inputMode='numeric';
  input.placeholder='วว/ดด/ปปปป';
  input.maxLength=11;
  input.setAttribute('aria-describedby',id+'-format');
  label.htmlFor=id;
  label.append(input);
  const help=document.createElement('span');
  help.id=id+'-format';
  help.className='visually-hidden';
  help.textContent='วัน เดือน ปี พ.ศ. เช่น 02/11/2569 หรือพิมพ์ 02112569';
  wrap.append(help);
  const icon=document.querySelector('#i-calendar')?' <svg class="icon" aria-hidden="true"><use href="#i-calendar"/></svg>':'เลือก';
  const opener=document.createElement('button');
  opener.type='button';
  opener.className='be-date-button';
  opener.innerHTML=icon;
  opener.setAttribute('aria-label','เปิดปฏิทิน '+caption);
  opener.setAttribute('aria-haspopup','dialog');
  opener.setAttribute('aria-controls',id+'-calendar');
  wrap.append(opener);
  const dialog=document.createElement('dialog');
  dialog.id=id+'-calendar';
  dialog.className='be-calendar';
  dialog.setAttribute('aria-labelledby',id+'-month');
  dialog.innerHTML=`<div class="be-month">
    <button type="button" data-month="-1" aria-label="เดือนก่อน">‹</button>
    <strong id="${id}-month" aria-live="polite"></strong>
    <button type="button" data-month="1" aria-label="เดือนถัดไป">›</button>
    </div><div class="be-week" aria-hidden="true">${['อา','จ','อ','พ','พฤ','ศ','ส'].map(d=>'<span>'+d+'</span>').join('')}</div>
    <div class="be-days" role="group" aria-label="เลือกวันที่"></div>
    <button class="be-close" type="button">ปิดปฏิทิน</button>`;
  wrap.append(dialog);
  let cursor;
  function sync(){
    input.value=thaiDate(iso.value);
    input.setCustomValidity('');
  }
  function update(){
    const converted=isoFromThai(input.value);
    iso.value=converted;
    input.setCustomValidity(input.value.trim()&&!converted?'กรอกวันที่ พ.ศ. เช่น 02/11/2569':'');
    if(converted) input.value=thaiDate(converted);
  }
  // Existing report scripts write the hidden input after applying an API period.
  const observer=new MutationObserver(()=>{if(iso.value!==isoFromThai(input.value)) sync();});
  observer.observe(iso,{attributes:true,attributeFilter:['value']});
  input.addEventListener('input',()=>{
    const raw=ascii(input.value);
    if(/^\d{2}$/.test(raw)&&input.selectionStart===2) input.value=raw+'/';
    if(/^\d{2}\/\d{2}$/.test(raw)&&input.selectionStart===5) input.value=raw+'/';
    if(isoFromThai(input.value)) update();
    else {iso.value='';input.setCustomValidity(raw?'กรอกวันที่ พ.ศ. เช่น 02/11/2569':'');}
  });
  input.addEventListener('change',update);
  iso.form?.addEventListener('reset',()=>requestAnimationFrame(sync));
  function paint(){
    const year=cursor.getUTCFullYear(),month=cursor.getUTCMonth();
    dialog.querySelector('strong').textContent=monthLabel.format(cursor);
    dialog.querySelector('[data-month="-1"]').disabled=year===1900&&month===0;
    dialog.querySelector('[data-month="1"]').disabled=year===9999&&month===11;
    const buttons=dialog.querySelector('.be-days');
    const count=dayInMonth(year,month+1,0).getUTCDate();
    const offset=cursor.getUTCDay();
    buttons.replaceChildren(...Array.from({length:offset+count},(_,i)=>{
      const day=i-offset+1;
      if(day<1) return document.createElement('span');
      const node=document.createElement('button'),value=year+'-'+pad(month+1)+'-'+pad(day);
      node.type='button';
      node.dataset.date=value;
      node.textContent=day;
      node.setAttribute('aria-label',thaiDate(value));
      node.setAttribute('aria-pressed',String(iso.value===value));
      return node;
    }));
  }
  opener.addEventListener('click',()=>{
    const selected=iso.value?new Date(iso.value):new Date();
    cursor=dayInMonth(selected.getUTCFullYear(),selected.getUTCMonth(),1);
    paint();
    dialog.showModal();
    (dialog.querySelector('[aria-pressed=true]')??dialog.querySelector('[data-date]'))?.focus();
  });
  dialog.addEventListener('click',event=>{
    const nav=event.target.closest('[data-month]'),pick=event.target.closest('[data-date]');
    if(nav){
      cursor=dayInMonth(cursor.getUTCFullYear(),cursor.getUTCMonth()+Number(nav.dataset.month),1);
      paint();
    }
    if(pick){
      iso.value=pick.dataset.date;
      sync();
      dialog.close();
    }
    if(event.target.closest('.be-close')) dialog.close();
  });
  dialog.addEventListener('close',()=>opener.focus());
  dialog.addEventListener('keydown',event=>{
    const offset={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[event.key];
    if(offset===undefined||!event.target.dataset.date) return;
    const buttons=[...dialog.querySelectorAll('[data-date]')];
    const next=buttons[buttons.indexOf(event.target)+offset];
    if(next) {event.preventDefault();next.focus();}
  });
  sync();
}
export function enhanceDates(root=document){
  [...root.querySelectorAll('input[data-date-be]')].forEach(install);
}
if(typeof document!=='undefined') enhanceDates();
