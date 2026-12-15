import './i18n.mjs';
import {installReportHeader} from './report-header.mjs';
import {enhanceReportIcons} from './report-icons.mjs';
import {routes,pageKeys,section} from './routes.mjs';
import {installDropdowns} from './dropdown.mjs';
import {enhanceControls} from './controls.mjs';
import {request} from './api-client.mjs';
import {mount as mountExports} from '../export-controls.mjs';

const pages=new Map([...document.querySelectorAll('template[data-zadi-page]')]
  .map(template=>[template.dataset.zadiPage,template]));
const navigation='.zadi-nav a';
const sales=new Set([routes.overview,routes.products,routes.channels,routes.orders]);
const reports=new Set([...sales,routes.marketing,routes.compare]);
const remembered=new Map();
const filters=new URLSearchParams();
const existing=document.querySelector('link[data-page-style]');
const sheets=new Map([[existing.getAttribute('href'),{link:existing,ready:Promise.resolve()}]]);
let current=location.pathname,controller,sequence=0,enabled=false;

function stylesheet(href){
  if(!sheets.has(href)){
    const link=document.createElement('link');
    link.rel='stylesheet';
    link.media='not all';
    link.href=href;
    const ready=new Promise((resolve,reject)=>{
      link.addEventListener('load',resolve,{once:true});
      link.addEventListener('error',()=>{
        sheets.delete(href);
        link.remove();
        reject(new Error('Page stylesheet did not load'));
      },{once:true});
    });
    sheets.set(href,{link,ready});
    document.head.append(link);
  }
  return sheets.get(href);
}

function destination(path){
  const next=new URL(path,location.origin);
  if(!reports.has(path)) return next;
  const target=new URLSearchParams(remembered.get(path)??'');
  const start=filters.get('from'),end=filters.get('to');
  const length=(Date.parse(end)-Date.parse(start))/86400000+1;
  if(start&&end&&(path!=='/'||length<=31)){
    target.set('from',start);
    target.set('to',end);
    if(path===routes.marketing&&target.get('compare')==='calendar-month'&&
      (start!==remembered.get(path)?.get('from')||end!==remembered.get(path)?.get('to'))) target.delete('compare');
  }
  if((sales.has(path)||path===routes.compare)&&filters.get('channel')) target.set('channel',filters.get('channel'));
  next.search=target.toString();
  return next;
}

function rememberLocation(){
  if(!reports.has(current)||location.pathname!==current) return;
  const query=new URLSearchParams(location.search);
  remembered.set(current,query);
  for(const key of ['from','to','channel']) if(query.has(key)) filters.set(key,query.get(key));
}

function prepareData(url){
  const path=url.pathname;
  if(reports.has(path)) {
    return request('/api/'+pageKeys.get(path)+url.search);
  }
  if(path===routes.settings) return request('/api/settings');
  if(path===routes.data) return Promise.all([request('/api/uploads'),request('/api/marketing-imports')]);
  return Promise.resolve();
}

function preparePage(page){
  const style=stylesheet(page.dataset.css);
  return Promise.all([style.ready,import(page.dataset.module)]);
}

function highlight(path){
  for(const link of document.querySelectorAll(navigation)){
    if(link.dataset.section===section(path)) link.setAttribute('aria-current','location');
    else if(!link.dataset.section&&link.pathname===path) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  const manage=document.querySelector('.manage-menu');
  manage.toggleAttribute('data-current',section(path)==='manage');
  manage.open=false;
}

async function mount(main,module){
  controller=new AbortController();
  const {signal}=controller;
  enhanceReportIcons(main);
  enhanceControls(main,signal);
  installDropdowns(main,signal);
  installReportHeader(main,signal);
  mountExports(main,signal);
  await module.mount(main,signal);
  if(!signal.aborted) {
    document.documentElement.dataset.zadiReady=current;
    document.dispatchEvent(new CustomEvent('zadi:page-ready',{detail:current}));
  }
}

async function navigate(url,{replace=false}={}){
  const token=++sequence,page=pages.get(url.pathname);
  if(!page){location.assign(url.href);return;}
  void prepareData(url).catch(()=>{});
  try{
    const [,module]=await preparePage(page);
    if(token!==sequence) return;
    controller?.abort();
    const main=page.content.firstElementChild.cloneNode(true);
    document.querySelector('main').replaceWith(main);
    for(const [href,{link}] of sheets) link.media=href===page.dataset.css?'all':'not all';
    current=url.pathname;
    document.title=page.dataset.title;
    const skip=document.querySelector('.skip-link');
    skip.setAttribute('href',page.dataset.skip);
    skip.textContent=page.dataset.skipLabel;
    highlight(current);
    if(!replace) history.pushState(null,'',url);
    delete document.documentElement.dataset.zadiReady;
    scrollTo(0,0);
    main.setAttribute('tabindex','-1');
    main.focus({preventScroll:true});
    await mount(main,module);
  }catch{
    if(token===sequence) (replace?location.replace(url.href):location.assign(url.href));
  }
}

function navLink(event){
  const link=event.target.closest?.(navigation);
  return link&&link.origin===location.origin&&pages.has(link.pathname)?link:null;
}
function prefetch(event){
  const link=navLink(event);
  if(!enabled||!link||link.pathname===current||link.contains(event.relatedTarget)) return;
  rememberLocation();
  const next=destination(link.pathname);
  void preparePage(pages.get(link.pathname)).catch(()=>{});
  void prepareData(next).catch(()=>{});
}

document.addEventListener('pointerover',prefetch);
document.addEventListener('touchstart',prefetch,{passive:true});
document.addEventListener('focusin',prefetch);
document.addEventListener('click',event=>{
  const link=navLink(event);
  const more=document.querySelector('.manage-menu');
  if(more?.open&&!more.contains(event.target)) more.open=false;
  if(!enabled||!link||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey) return;
  event.preventDefault();
  if(link.pathname===current) return;
  rememberLocation();
  void navigate(destination(link.pathname));
});
document.addEventListener('keydown',event=>{
  const more=document.querySelector('.manage-menu');
  if(event.key==='Escape'&&more?.open){more.open=false;more.querySelector('summary').focus();}
});
addEventListener('popstate',()=>{
  if(enabled) void navigate(new URL(location.href),{replace:true});
});

const initial=pages.get(current);
if(initial){
  try{
    await mount(document.querySelector('main'),await import(initial.dataset.module));
    enabled=true;
  }catch{
    // The tab links still point at ordinary HTML pages.
  }
}
