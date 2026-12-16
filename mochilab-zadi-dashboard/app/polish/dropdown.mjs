import {controlIcon} from './report-icons.mjs';
import {CHANNELS} from './channel-options.mjs';

const channelOptions=['all',...CHANNELS,'EVE AND BOY','Other'];
const channelName=value=>({all:'ทุกช่องทาง',TikTok:'TikTok Shop'})[value]??value;
const controls=new WeakMap();
let serial=0;

export function channelLabel(value) {
  const keys=(value??'').split(',');
  return channelName(keys[0])+(keys.length>1?' +'+(keys.length-1):'');
}

function make(tag,klass) {
  const node=document.createElement(tag);
  node.className=klass;
  return node;
}

export function focusControl(field) {
  (controls.get(field)?.trigger??field)?.focus();
}

export function syncDropdown(field) {
  controls.get(field)?.sync();
}

function attach(source,session) {
  const multi=source.hasAttribute('data-multi-channel');
  const label=source.closest('label')??source.labels?.[0];
  const field=multi?document.createElement('input'):source;
  if(multi) {
    for(const {name,value} of source.attributes) field.setAttribute(name,value);
    field.type='hidden';
    field.value=source.value||'all';
    source.replaceWith(field);
  }
  const id='zadi-dropdown-'+ ++serial;
  const trigger=make('button','dropdown-trigger');
  trigger.type='button';
  trigger.id=id;
  trigger.setAttribute('role','combobox');
  trigger.setAttribute('aria-haspopup','listbox');
  trigger.setAttribute('aria-expanded','false');
  const title=field.getAttribute('aria-label')??[...(label?.childNodes??[])]
    .filter(node=>node.nodeType===Node.TEXT_NODE).map(node=>node.textContent.trim()).join(' ').trim();
  const caption=label?.querySelector('.filter-label');
  if(caption) {
    caption.id||=id+'-label';
    trigger.setAttribute('aria-labelledby',caption.id);
  } else {
    const name=title||source.name||'เลือก';
    trigger.setAttribute('aria-label',name);
  }
  if(label) {
    label.htmlFor=id;
    if(label.contains(field)) label.after(field);
  }
  field.classList.add('dropdown-source');
  const icon=field.dataset.icon||(multi||field.name==='channel'?'filter':field.name==='platform'?'platform':field.name==='compare'?'swap':null);
  if(icon){
    trigger.classList.add('has-control-icon');
    trigger.insertAdjacentHTML('afterbegin',controlIcon(icon));
  }
  const text=make('span','dropdown-value');
  trigger.append(text);
  if(label) label.append(trigger);
  else field.before(trigger);

  const list=make('div','dropdown-list');
  list.id=id+'-list';
  list.hidden=true;
  list.setAttribute('popover','manual');
  list.setAttribute('role','listbox');
  if(multi) list.setAttribute('aria-multiselectable','true');
  if(caption) list.setAttribute('aria-labelledby',caption.id);
  else list.setAttribute('aria-label',trigger.getAttribute('aria-label'));
  let active=-1,typed='',typedAt=0,openedValue='';
  const items=()=>multi?channelOptions.map(value=>({value,label:channelName(value)})):
    [...field.options].map(o=>({value:o.value,label:o.label,disabled:o.disabled||o.parentElement.disabled}));
  const checked=item=>multi?field.value.split(',').includes(item.value):field.value===item.value;
  function sync() {
    if(!trigger.isConnected) return;
    trigger.disabled=field.disabled;
    const display=multi?channelLabel(field.value):field.selectedOptions[0]?.label??'';
    if(text.textContent!==display) text.textContent=display;
    trigger.title=multi?field.value.split(',').map(channelName).join(', '):display;
    if(list.hidden) return;
    for(const [index,option] of [...list.children].entries()){
      const item=items()[index];
      if(item) option.setAttribute('aria-selected',String(checked(item)));
    }
  }
  function place() {
    if(list.hidden) return;
    const box=trigger.getBoundingClientRect(),viewport=document.documentElement;
    if(!trigger.isConnected||!box.width||box.bottom<=0||box.top>=viewport.clientHeight) return close();
    const width=Math.min(viewport.clientWidth-16,Math.max(184,box.width));
    const top=Math.max(0,box.top-12),bottom=Math.max(0,viewport.clientHeight-box.bottom-12);
    const height=Math.min(384,list.scrollHeight+2,Math.max(top,bottom));
    const above=bottom<height&&top>bottom;
    list.style.cssText='width:'+width+'px;max-height:'+height+'px;left:'+
      Math.max(8,Math.min(box.left,viewport.clientWidth-width-8))+'px;top:'+
      (above?box.top-height-4:box.bottom+4)+'px';
  }
  function move(index,scroll=true) {
    if(index<0||index>=list.children.length) return;
    list.children[active]?.removeAttribute('data-active');
    active=index;
    const option=list.children[index];
    option.setAttribute('data-active','');
    trigger.setAttribute('aria-activedescendant',option.id);
    if(scroll) {
      const top=option.offsetTop,bottom=top+option.offsetHeight;
      if(top<list.scrollTop) list.scrollTop=top;
      if(bottom>list.scrollTop+list.clientHeight) list.scrollTop=bottom-list.clientHeight;
    }
  }
  function open() {
    if(!list.hidden) return;
    session.active?.close();
    session.active=controller;
    openedValue=field.value;
    const container=trigger.closest('dialog')??session.root;
    if(list.parentElement!==container) container.append(list);
    const options=items();
    list.replaceChildren(...options.map((item,index)=>{
      const option=make('div','dropdown-option');
      option.id=list.id+'-'+index;
      option.dataset.index=index;
      option.setAttribute('role','option');
      if(item.disabled) option.setAttribute('aria-disabled','true');
      option.textContent=item.label;
      return option;
    }));
    list.hidden=false;
    list.showPopover?.();
    trigger.setAttribute('aria-expanded','true');
    trigger.setAttribute('aria-controls',list.id);
    sync();
    place();
    const first=options.findIndex(item=>!item.disabled);
    const selected=options.findIndex(item=>!item.disabled&&checked(item));
    move(selected<0?first:selected);
  }
  function close() {
    if(list.hidden) return;
    list.hidePopover?.();
    list.hidden=true;
    trigger.setAttribute('aria-expanded','false');
    trigger.removeAttribute('aria-controls');
    trigger.removeAttribute('aria-activedescendant');
    active=-1;
    typed='';
    if(session.active===controller) session.active=null;
    if(multi&&openedValue!==field.value&&!session.signal.aborted&&field.isConnected){
      field.dispatchEvent(new Event('zadi:dropdown-close',{bubbles:true}));
    }
  }
  function choose(index) {
    const item=items()[index];
    if(!item||item.disabled) return;
    const previous=field.value;
    if(multi&&item.value!=='all') {
      const current=new Set(previous==='all'?[]:previous.split(','));
      if(current.has(item.value)) current.delete(item.value);
      else current.add(item.value);
      field.value=current.size===0||current.size===channelOptions.length-1?'all':
        channelOptions.filter(value=>current.has(value)).join(',');
    } else field.value=item.value;
    if(!multi) close();
    sync();
    if(field.value!==previous){
      field.dispatchEvent(new Event('input',{bubbles:true}));
      field.dispatchEvent(new Event('change',{bubbles:true}));
    }
  }
  const controller={field,trigger,list,sync,close,place};
  controls.set(field,controller);
  trigger.addEventListener('pointerdown',()=>trigger.focus({preventScroll:true}));
  trigger.addEventListener('click',()=>list.hidden?open():close());
  list.addEventListener('pointerdown',event=>event.preventDefault());
  list.addEventListener('click',event=>{
    const option=event.target.closest('[data-index]');
    if(option){move(Number(option.dataset.index),false);choose(active);}
  });
  trigger.addEventListener('keydown',event=>{
    const {key}=event;
    if(key==='Tab'){close();return;}
    if(key==='Escape'&&!list.hidden){
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if(['ArrowDown','ArrowUp','Home','End'].includes(key)){
      event.preventDefault();
      const wasClosed=list.hidden;
      open();
      if(!wasClosed||key==='Home'||key==='End'){
        const options=items();
        const forward=key==='ArrowDown'||key==='Home',step=forward?1:-1;
        const start=key==='Home'?0:key==='End'?options.length-1:active+step;
        for(let i=start;i>=0&&i<options.length;i+=step){
          if(!options[i].disabled){move(i);break;}
        }
      }
      return;
    }
    if(key==='Enter'||key===' '){
      event.preventDefault();
      if(list.hidden) open();else choose(active);
      return;
    }
    if(key.length!==1||event.ctrlKey||event.altKey||event.metaKey||event.isComposing) return;
    event.preventDefault();
    open();
    const now=performance.now(),letter=key.toLocaleLowerCase('th-TH');
    typed=now-typedAt>650?letter:typed+letter;
    typedAt=now;
    const search=[...typed].every(value=>value===letter)?letter:typed;
    const options=items();
    for(let step=1;step<=options.length;step++){
      const index=(active+step)%options.length;
      if(!options[index].disabled&&options[index].label.toLocaleLowerCase('th-TH').startsWith(search)){move(index);break;}
    }
  });
  sync();
  return controller;
}

export function installDropdowns(root,signal) {
  const session={root,active:null,signal};
  const enhance=scope=>{
    for(const field of scope.querySelectorAll('select:not(.dropdown-source)')) attach(field,session);
  };
  enhance(root);
  const observer=new MutationObserver(records=>{
    for(const {target,addedNodes,removedNodes} of records){
      if(!target.isConnected) continue;
      const field=target.closest?.('select,input.dropdown-source');
      if(field) syncDropdown(field);
      for(const node of addedNodes){
        if(!(node instanceof Element)||!node.isConnected) continue;
        if(node.matches('select:not(.dropdown-source)')) attach(node,session);
        else enhance(node);
      }
      for(const node of removedNodes){
        if(!(node instanceof Element)) continue;
        const fields=node.matches('.dropdown-source')?[node]:node.querySelectorAll('.dropdown-source');
        for(const removed of fields){
          const control=controls.get(removed);
          if(control&&!removed.isConnected){control.close();control.list.remove();}
        }
      }
    }
  });
  observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['value','disabled','selected']});
  root.addEventListener('zadi:period',event=>{
    for(const field of event.target.querySelectorAll('.dropdown-source')) syncDropdown(field);
  },true);
  root.addEventListener('reset',event=>queueMicrotask(()=>{
    for(const field of event.target.querySelectorAll('.dropdown-source')) syncDropdown(field);
  }));
  for(const type of ['pointerdown','focusin']){
    document.addEventListener(type,event=>{
      const control=session.active;
      if(control&&!control.list.contains(event.target)&&!control.trigger.contains(event.target)) control.close();
    },{signal});
  }
  window.addEventListener('resize',()=>session.active?.place(),{signal});
  document.addEventListener('scroll',event=>{
    if(event.target!==session.active?.list) session.active?.place();
  },{capture:true,signal});
  signal.addEventListener('abort',()=>{session.active?.close();observer.disconnect();},{once:true});
}
