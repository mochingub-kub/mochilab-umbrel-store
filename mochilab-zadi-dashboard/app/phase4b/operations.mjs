import {focusControl} from '/polish/dropdown.mjs';
import {request} from '/polish/api-client.mjs';
import {thaiDate} from '/polish/dates.mjs';
import {moneyColumn,moneyFormatter} from '/polish/money.mjs';

export function mount(main,signal) {
  const output=main.querySelector('#operations-status');
  const escaped=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money=moneyFormatter({symbol:false});
  const date=value=>thaiDate(value)||'—';
  const listTable=(headers,rows)=>`<table><thead><tr>${headers.map(header=>`<th scope="col">${header}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>
    `<tr>${row.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const queryFrom=form=>new URLSearchParams([...new FormData(form)].filter(([,value])=>value));
  const button=(title,attrs='')=>`<button class="action" type="button" ${attrs}>${title}</button>`;
  const statusLabels={
    completed:'สำเร็จ',delivered:'ส่งถึงแล้ว',shipped:'จัดส่งแล้ว','in transit':'กำลังจัดส่ง',
    'to ship':'รอจัดส่ง','ready to ship':'พร้อมจัดส่ง','awaiting shipment':'รอจัดส่ง',
    processing:'กำลังดำเนินการ',cancelled:'ยกเลิก',canceled:'ยกเลิก',
    unpaid:'รอชำระเงิน','pending payment':'รอชำระเงิน','sales active':'เข้าเกณฑ์ขาย',
    'lost shipment':'สินค้าสูญหาย','credit note':'ใบลดหนี้','unknown':'รอตรวจสถานะ'
  };
  function statusLabel(value){
    const raw=String(value??'').trim();
    if(/[ก-๙]/.test(raw)) return raw;
    return raw?(statusLabels[raw.toLowerCase()]??'รอตรวจสถานะ'):'—';
  }
  function statusPill(value){
    const text=statusLabel(value);
    const tone=/ยกเลิก|สูญหาย/.test(text)?'cancel':/สำเร็จ|ส่งถึงแล้ว|จัดส่งแล้ว/.test(text)?'closed':
      /รอชำระ|ค้างชำระ|รอตรวจ/.test(text)?'warn':'active';
    return `<span class="status-pill" data-tone="${tone}">${escaped(text)}</span>`;
  }
  const orderTypes={affiliate_sample:'ตัวอย่าง affiliate',has_free_gift:'มีของแถม'};
  function ordersPage(){
    const form=main.querySelector('#filters'),rows=main.querySelector('#order-rows'),detail=main.querySelector('#order-detail');
    const counter=main.querySelector('#order-count'),pager=main.querySelector('#order-pager'),exportLink=main.querySelector('#order-export');
    const sheet=main.querySelector('#order-sheet'),expand=main.querySelector('#order-show-all');
    let expanded=false,requestId=0,detailId=0,current=new URLSearchParams(location.search);
    sheet.append(detail);
    function setExpanded(value){
      expanded=value;
      rows.toggleAttribute('data-preview',!value);
      pager.toggleAttribute('data-preview',!value);
      expand.hidden=value||(!rows.querySelector('tr:nth-child(6)')&&!pager.childElementCount);
      expand.setAttribute('aria-expanded',String(value));
    }
    sheet.querySelector('button').addEventListener('click',()=>sheet.close());
    sheet.addEventListener('close',()=>rows.querySelector('[aria-current=true]')?.focus({preventScroll:true}));
    expand.addEventListener('click',()=>{
      setExpanded(true);
      (rows.querySelector('tr:nth-child(6) button')??pager.querySelector('button'))?.focus({preventScroll:true});
    });
    async function load(params){
      const id=++requestId;
      detailId++;
      if(sheet.open) sheet.close();
      detail.innerHTML='<h2>รายละเอียดออเดอร์</h2><p class="meta">เลือกเลขออเดอร์เพื่อดูรายละเอียด</p>';
      rows.replaceChildren(); pager.replaceChildren(); counter.replaceChildren();
      expand.hidden=true;
      exportLink.setAttribute('aria-disabled','true');
      output.textContent='กำลังค้นหาออเดอร์';
      try {
        const result=await request('/api/orders?'+params);
        if(signal.aborted||id!==requestId) return;
        const {period,terms,statuses,total,page,pageSize}=result;
        for(const [key,value] of Object.entries({...period,...terms})) {
          const field=form.elements.namedItem(key);
          if(field&&key!=='status') field.value=value;
        }
        const state=form.elements.namedItem('status');
        state.replaceChildren(new Option('ทุกสถานะ',''),...[...new Set([...statuses,...(terms.status?[terms.status]:[])])].map(status=>new Option(statusLabel(status),status)));
        state.value=terms.status;
        current=new URLSearchParams({...period,...Object.fromEntries(Object.entries(terms).filter(([,value])=>value))});
        exportLink.href='/api/exports/orders.xlsx?'+current;
        exportLink.removeAttribute('aria-disabled');
        const browserQuery=new URLSearchParams(current);
        if(page>1) browserQuery.set('page',page);
        history.replaceState(history.state,'',location.pathname+'?'+browserQuery);
        form.dataset.appliedPeriod=current.toString();
        form.dispatchEvent(new CustomEvent('zadi:period',{detail:period}));
        const salesMoney=moneyFormatter({decimals:2,symbol:false});
        rows.innerHTML=result.orders.map(o=>`<tr><td><button class="order-link" data-order="${escaped(o.id.map(encodeURIComponent).join('/'))}">${escaped(o.orderId)}</button>${o.orderType?`<small class="channel-source-note">${escaped(orderTypes[o.orderType])}</small>`:''}</td>
          <td class="phone-hide-order">${date(o.date)}</td><td>${escaped(o.channel)}</td><td class="phone-hide-order">${statusPill(o.status||o.canonical)}</td>
          <td class="number">${salesMoney(o.salesCents)}</td></tr>`).join('')||'<tr><td colspan="5">ไม่พบออเดอร์ ลองเปลี่ยนตัวกรองหรือช่วงวันที่</td></tr>';
        counter.textContent=total.toLocaleString('th-TH')+' รายการที่พบ';
        const last=Math.max(1,Math.ceil(total/pageSize));
        pager.innerHTML=(page>1?button('ก่อนหน้า',`data-page="${page-1}"`):'')+
          (last>1?`<span>หน้า ${page} / ${last}</span>`:'')+(page<last?button('ถัดไป',`data-page="${page+1}"`):'');
        setExpanded(expanded);
        output.textContent='';
      }catch(error){
        if(id===requestId) output.textContent=error.message;
      }
    }
    exportLink.addEventListener('click',event=>{if(exportLink.hasAttribute('aria-disabled')) event.preventDefault();});
    form.addEventListener('submit',event=>{event.preventDefault();expanded=false;load(queryFrom(form));});
    form.addEventListener('reset',()=>queueMicrotask(()=>{expanded=false;load(new URLSearchParams());}));
    pager.addEventListener('click',event=>{
      const page=event.target.dataset.page;
      if(page){const params=new URLSearchParams(current);params.set('page',page);load(params);}
    });
    detail.addEventListener('click',async event=>{
      const copy=event.target.closest('[data-copy-job]');
      if(copy) {
        const id=copy.dataset.copyJob;
        const message=detail.querySelector('.copy-status');
        try {
          await navigator.clipboard.writeText(id);
          message.textContent='คัดลอกเลขงานแล้ว';
        } catch {
          const field=document.createElement('input');
          field.readOnly=true;
          field.value=id;
          field.setAttribute('aria-label','เลขงานนำเข้าเต็ม');
          message.textContent='เลือกและคัดลอกเลขงาน';
          message.after(field);
          field.select();
        }
      }
    });
    rows.addEventListener('click',async event=>{
      const link=event.target.closest('[data-order]')??event.target.closest('tr')?.querySelector('[data-order]');
      if(!link) return;
      rows.querySelector('[aria-current=true]')?.removeAttribute('aria-current');
      link.setAttribute('aria-current','true');
      const id=++detailId;
      detail.innerHTML='<h2>รายละเอียดออเดอร์</h2><p role="status">กำลังโหลด</p>';
      if(!sheet.open) sheet.showModal();
      try{
        const o=await request('/api/orders/'+link.dataset.order);
        if(signal.aborted||id!==detailId) return;
        const job=o.source?.job?.id;
        const jobCell=job?`<div class="job-copy"><code>${escaped(job.slice(0,8))}</code><button class="action" type="button" data-copy-job="${escaped(job)}">คัดลอก</button></div><p class="copy-status meta" role="status"></p>`:'—';
        const items=[['วันที่',escaped(date(o.date))],['ช่องทาง',escaped(o.channel)],['สถานะต้นทาง',statusPill(o.status)],['สถานะคำนวณ',statusPill(o.canonical)],
          ...(o.orderType?[['ประเภทออเดอร์',escaped(orderTypes[o.orderType])]]:[]),
          ['ยอดขาย (บาท)',money(o.salesCents)],['ยอดเอกสารต้นทาง (บาท)',money(o.sourceAmountCents)],['ยอดคืนที่แจ้ง (บาท)',money(o.refundCents)],
          ['ไฟล์ต้นทาง',escaped(o.source?.filename)],['งานนำเข้า',jobCell],['รุ่นกติกา',escaped(o.revision)]];
        const lineMoney=moneyColumn(o.lines.map(line=>line.valueCents),{symbol:false});
        detail.innerHTML=`<div class="ops-card-head"><h2>${escaped(o.orderId)}</h2></div><dl>${items.map(([key,value])=>
          `<div><dt>${key}</dt><dd>${value||'—'}</dd></div>`).join('')}</dl>
          <h3>รายการสินค้า</h3>${o.lines.length?listTable(['สินค้า','จำนวน','คืน','มูลค่า (บาท)'],o.lines.map(l=>
            ['<span translate="no">'+escaped((l.product??'')+(l.sku?' · '+l.sku:''))+'</span>'+(l.lineType==='free_gift'?' · ของแถม':''),escaped(l.qty??'—'),escaped(l.returned??'—'),lineMoney(l.valueCents)])):
            '<p class="meta">ไม่มีรายละเอียดรายบรรทัดในข้อมูลที่เก็บไว้</p>'}
          <h3>ประวัติสถานะจากไฟล์</h3><ul class="ops-hist">${o.revisionHistory.map(h=>`<li>${escaped(statusLabel(h.status))} · ${h.observedAt?'นำเข้า '+date(h.observedAt):'วันที่ออเดอร์ '+date(h.day)}${h.filename?' · '+escaped(h.filename):''}</li>`).join('')||'<li>ไม่มีสถานะในหลักฐานที่เก็บไว้</li>'}</ul>`;
      }catch(error){
        if(id===detailId) detail.innerHTML='<h2>รายละเอียดออเดอร์</h2><p role="status">'+escaped(error.message)+'</p>';
      }
    });
    return load(current);
  }

  const channels=['Shopee','TikTok','Facebook','Lazada','Thaimart','LINE','Other'];
  const mappingTypes=['Direct SKU','Gift SKU','Gift Alias','Bundle Component','Stock Adjustment'];
  const names={sku:'SKU',category:'หมวดหมู่',name:'ชื่อสินค้า',channel:'ช่องทาง',status:'สถานะต้นทาง',group:'กลุ่มสถานะ',
    gross:'นับทั้งหมด',sales:'นับยอดขาย',cancelled:'นับยกเลิก',stock:'ตัดสต็อก',parent:'SKU ต้นทาง',component:'SKU ปลายทาง',
    multiplier:'ตัวคูณ',type:'ประเภท',active:'เปิดใช้',source:'รูปแบบไฟล์',alias:'หัวคอลัมน์ในไฟล์',field:'หัวคอลัมน์มาตรฐาน'};
  const keys={sku:['sku','name','category'],statuses:['channel','status','group','gross','sales','cancelled','stock'],
    mappings:['channel','parent','component','multiplier','type','active'],fields:['source','alias','field'],channels:['alias','channel']};
  const flags=['gross','sales','cancelled','stock','active'];
  const blank={statuses:{channel:'Shopee',status:'',group:'Sales Active',gross:1,sales:1,cancelled:0,stock:0},mappings:{channel:'Shopee',type:'Direct SKU',multiplier:1,active:true},
    fields:{source:'shopee'},channels:{channel:'Lazada'}};
  const options=(items,value)=>items.map(item=>`<option${item===value?' selected':''}>${escaped(item)}</option>`).join('');
  function settingsPage(){
    const forms=[...main.querySelectorAll('form[data-settings]')];
    let state;
    const root=form=>form.querySelector('[data-settings-table]');
    const table=form=>root(form).querySelector('tbody');
    function cells(kind,row){
      return keys[kind].map(key=>{
        const value=row[key],aria=escaped((kind==='channels'&&key==='alias'?'ชื่อช่องทางต้นทาง':names[key])+(kind==='sku'?' '+row.sku:''));
        if(kind==='sku'&&key!=='category') return key==='name'?'<span translate="no">'+escaped(value)+'</span>'+(row.mixedCategory?' · ชุดผสม':''):escaped(value);
        if(kind==='sku'&&key==='category'&&state.categoryOptions){
          return `<select name="category" aria-label="${aria}"><option value="">ยังไม่ระบุหมวด</option>${Object.entries(state.categoryOptions)
            .map(([key,label])=>`<option value="${escaped(key)}"${key===value?' selected':''}>${escaped(label)}</option>`).join('')}</select>`;
        }
        if(flags.includes(key)) return `<input name="${key}" type="checkbox" aria-label="${aria}"${value?' checked':''}>`;
        const choices=key==='channel'?(kind==='channels'?[...channels,'EVE AND BOY']:channels.filter(channel=>kind!=='mappings'||channel!=='Other')):
          key==='type'?mappingTypes:key==='source'?Object.keys(state.fieldOptions):key==='field'?state.fieldOptions[row.source]:null;
        if(choices) return `<select name="${key}" aria-label="${aria}">${options(choices,value)}</select>`;
        const category=key==='category',multiplier=key==='multiplier';
        return `<input name="${key}" aria-label="${aria}" value="${escaped(value)}" ${category?'placeholder="ยังไม่ระบุหมวด" maxlength="100"':
          multiplier?'type="number" min="1" max="100" required':'maxlength="150" required'}>`;
      }).concat(kind==='sku'?[]:[button('ลบ','data-remove')]);
    }
    function draw(form){
      const kind=form.dataset.settings,items=state[kind==='sku'?'catalog':kind];
      root(form).innerHTML=listTable([...keys[kind].map(key=>kind==='channels'&&key==='alias'?'ชื่อช่องทางต้นทาง':names[key]),...(kind==='sku'?[]:['จัดการ'])],items.map(row=>cells(kind,row)));
      [...table(form).rows].forEach((tr,index)=>{if(kind==='sku'){
        tr.dataset.sku=items[index].sku;
        tr.dataset.observed=String(items[index].observed||(state.categoryOptions&&!items[index].category));
      }});
      if(kind==='sku'){
        const more=form.querySelector('[data-more-sku]')??document.createElement('button');
        more.type='button';
        more.className='action';
        more.dataset.moreSku='';
        more.textContent='แสดงเพิ่ม';
        root(form).after(more);
        showCatalog(form);
      }
      showEmpty(form);
    }
    function showEmpty(form){
      root(form).querySelector('.settings-empty')?.remove();
      if(!table(form).rows.length){
        const note=document.createElement('p');
        note.className='meta settings-empty';
        note.textContent='ยังไม่มีรายการที่ตั้งค่าไว้';
        root(form).append(note);
      }
    }
    let catalogLimit=16;
    function showCatalog(form){
      const all=form.querySelector('[data-show-all]').checked||!state.catalog.some(item=>item.observed);
      let count=0;
      for(const row of table(form).rows){
        const included=all||row.dataset.observed==='true';
        row.hidden=!included||++count>catalogLimit;
      }
      form.querySelector('[data-more-sku]').hidden=count<=catalogLimit;
    }
    function serialize(form){
      const kind=form.dataset.settings;
      return [...table(form).rows].map(tr=>{
        if(kind==='sku') return {sku:tr.dataset.sku,category:tr.querySelector('[name="category"]').value.trim()||null};
        return Object.fromEntries([...tr.querySelectorAll('input,select')].map(field=>[field.name,
          field.type==='checkbox'?(field.name==='active'?field.checked:Number(field.checked)):
            field.name==='multiplier'?Number(field.value):field.value.trim()]));
      }).filter(row=>kind!=='sku'||row.category!==state.catalog.find(item=>item.sku===row.sku).category);
    }
    const upload=main.querySelector('form[data-catalog]');
    const picker=upload.querySelector('#catalog-files'),review=upload.querySelector('[data-catalog-preview]');
    const changedFields={name:'ชื่อสินค้า',type:'ประเภท',price:'ราคาขาย',cost:'ราคาซื้อ',category:'หมวดหมู่',components:'ของในชุด'};
    const raw=value=>`<span translate="no">${escaped(value)}</span>`;
    const codes=rows=>rows.map(row=>raw(row.sku??row)).join(', ');
    let picked=0;
    function drawMissing(){
      const note=upload.querySelector('[data-catalog-missing]'),rows=state.missingSkus??[];
      note.hidden=!rows.length;
      note.innerHTML=rows.length?`<b>SKU ที่ขายแล้วแต่ยังไม่อยู่ในทะเบียน</b>: ${codes(rows)}`:'';
    }
    const encode=file=>new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.slice(reader.result.indexOf(',')+1));
      reader.onerror=()=>reject(new Error('เปิดไฟล์ไม่ได้ กรุณาเลือกไฟล์อีกครั้ง'));
      reader.readAsDataURL(file);
    });
    const send=(files,revision,apply)=>request('/api/settings/catalog',{method:'POST',headers:{'Content-Type':'application/json','X-Zadi-Settings':'1'},
      body:JSON.stringify({revision,files,apply})});
    function reviewTable({added,changed,uncategorized,resolved,stillMissing}){
      const lines=[];
      if(resolved.length) lines.push(`<p><b>SKU ที่หายไปและจะพบแล้ว</b>: ${codes(resolved)}</p>`);
      if(stillMissing.length) lines.push(`<p><b>SKU ที่ยังไม่มีในไฟล์ ZORT นี้</b>: ${codes(stillMissing)}</p>`);
      if(uncategorized.length) lines.push(`<p><b>ต้องเลือกหมวดหมู่เองหลังเพิ่ม</b>: ${codes(uncategorized)}</p>`);
      if(added.length) lines.push('<p><b>รายการใหม่</b></p><div class="table-scroll">'+listTable(['SKU','ชื่อสินค้า','ของในชุด'],added.map(row=>[raw(row.sku),raw(row.name),
        row.bundle?raw(row.components.map(part=>part.sku+' × '+part.quantity).join(', ')):'—']))+'</div>');
      if(changed.length) lines.push('<p><b>รายการที่ข้อมูลเปลี่ยน</b></p><div class="table-scroll">'+listTable(['SKU','ชื่อสินค้า','สิ่งที่เปลี่ยน'],changed.map(row=>[raw(row.sku),raw(row.name),
        row.fields.map(field=>changedFields[field]).join(', ')]))+'</div>');
      return lines.join('');
    }
    picker.addEventListener('change',async()=>{
      const id=++picked,chosen=[...picker.files];
      review.textContent='';
      if(!chosen.length||!state) return;
      if(chosen.length>2||chosen.some(file=>file.size>2*1024*1024)){
        review.textContent='เลือกไฟล์สินค้าและไฟล์สินค้าเป็นชุดจาก ZORT รวม 2 ไฟล์ ไฟล์ละไม่เกิน 2 MB';
        return;
      }
      review.textContent='กำลังตรวจไฟล์';
      try{
        const files=await Promise.all(chosen.map(encode)),revision=state.revision;
        const {preview}=await send(files,revision,false);
        if(signal.aborted||id!==picked) return;
        if(!preview.added.length&&!preview.changed.length){
          review.innerHTML='<p>ทะเบียนตรงกับ ZORT แล้ว ไม่มีอะไรต้องเพิ่ม</p>'+reviewTable(preview);
          return;
        }
        review.innerHTML=reviewTable(preview)+`<p class="meta">ยอดขายไม่เปลี่ยน และ SKU เดิมที่ไม่มีในไฟล์จะยังอยู่</p><div class="ops-tools"><button class="action primary" type="button" data-catalog-apply>บันทึกเข้าทะเบียน</button>${button('ยกเลิก','data-catalog-cancel')}</div>`;
        const buttons=[...review.querySelectorAll('button')];
        review.querySelector('[data-catalog-cancel]').addEventListener('click',()=>{picked++;picker.value='';review.textContent='';});
        review.querySelector('[data-catalog-apply]').addEventListener('click',async()=>{
          if(serialize(forms.find(form=>form.dataset.settings==='sku')).length){
            output.textContent='มีหมวดหมู่ที่เลือกไว้แต่ยังไม่ได้บันทึก กดบันทึกหมวดหมู่ก่อน แล้วเลือกไฟล์อีกครั้ง';
            return;
          }
          buttons.forEach(item=>{item.disabled=true;});
          picker.disabled=true;
          output.textContent='กำลังบันทึกการตั้งค่า';
          try{
            const result=await send(files,revision,true);
            if(signal.aborted) return;
            state=result.settings;
            draw(forms.find(form=>form.dataset.settings==='sku'));
            drawMissing();
            picker.value='';
            review.innerHTML='<p>เพิ่มเข้าทะเบียนแล้ว</p>'+(preview.uncategorized.length?`<p><b>ต้องเลือกหมวดหมู่เองในตารางด้านล่าง</b>: ${codes(preview.uncategorized)}</p>`:'');
            output.textContent='บันทึกแล้ว · รุ่น '+state.revision;
          }catch(error){
            output.textContent=error.message;
            buttons.forEach(item=>{item.disabled=false;});
          }finally{picker.disabled=false;}
        });
      }catch(error){if(id===picked) review.textContent=error.message;}
    });
    upload.addEventListener('submit',event=>event.preventDefault());
    async function initialize(){
      output.textContent='กำลังโหลดการตั้งค่า';
      try{
        state=await request('/api/settings');
        forms.forEach(draw);
        drawMissing();
        output.textContent='';
      }catch(error){output.textContent=error.message;}
    }
    for(const form of forms){
      const kind=form.dataset.settings;
      form.addEventListener('click',event=>{
        if(!state) return;
        if(event.target.hasAttribute('data-remove')){
          event.target.closest('tr').remove();
          showEmpty(form);
        }
        if(kind==='sku'&&event.target.hasAttribute('data-more-sku')){
          const rows=[...table(form).rows];
          const last=rows.findLastIndex(row=>!row.hidden);
          catalogLimit+=16;
          showCatalog(form);
          const firstNew=rows.slice(last+1).find(row=>!row.hidden);
          if(firstNew) focusControl(firstNew.querySelector('input,select'));
        }
        if(event.target.hasAttribute('data-add')){
          const row=table(form).insertRow();
          for(const cell of cells(kind,blank[kind])) row.insertCell().innerHTML=cell;
          showEmpty(form);
          queueMicrotask(()=>focusControl(row.querySelector('input,select')));
        }
      });
      form.addEventListener('change',event=>{
        if(kind==='sku'&&event.target.hasAttribute('data-show-all')){
          catalogLimit=16;
          showCatalog(form);
        }
        if(kind==='fields'&&event.target.name==='source') event.target.closest('tr').querySelector('[name=field]').innerHTML=
          options(state.fieldOptions[event.target.value]);
      });
      form.addEventListener('submit',async event=>{
        event.preventDefault();
        if(!state) return;
        const entries=serialize(form);
        if(kind==='sku'&&!entries.length){output.textContent='ไม่มีหมวดหมู่ที่เปลี่ยน';return;}
        const actions=forms.flatMap(section=>[...section.querySelectorAll('button')]);
        actions.forEach(item=>{item.disabled=true;});
        output.textContent='กำลังบันทึกการตั้งค่า';
        try{
          state=await request('/api/settings/'+kind,{method:'PUT',headers:{'Content-Type':'application/json','X-Zadi-Settings':'1'},
            body:JSON.stringify({revision:state.revision,entries})});
          draw(form);
          output.textContent='บันทึกแล้ว · รุ่น '+state.revision;
        }catch(error){output.textContent=error.message;}
        finally{actions.forEach(item=>{item.disabled=false;});}
      });
    }
    return initialize();
  }
  return main.dataset.page==='orders'?ordersPage():settingsPage();
}
