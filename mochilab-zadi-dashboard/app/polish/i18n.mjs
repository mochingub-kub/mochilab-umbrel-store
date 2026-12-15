// UI language switch (TH default, EN optional). The choice is saved in this browser only.
// In EN mode, Thai UI text is replaced with English from i18n-en.mjs, also in content that pages render later.
// Elements with translate="no" (product names, customer data) keep their text.
import {EN,EN_MONTHS,EN_EXACT} from './i18n-en.mjs';

const STORAGE_KEY='zadi-lang';
export const currentLang=()=>{try{return localStorage.getItem(STORAGE_KEY)==='en'?'en':'th';}catch{return 'th';}};

const THAI=/[฀-๿]/;
const escape=text=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const table={...EN,...EN_MONTHS};
const keys=Object.keys(table).sort((a,b)=>b.length-a.length);
// A key matches only when the characters around it are not Thai, so a word inside a longer Thai phrase stays as is.
const phrase=new RegExp('(?<![\\u0E00-\\u0E7F])(?:'+keys.map(escape).join('|')+')(?![\\u0E00-\\u0E7F])','g');
const monthNames=Object.values(EN_MONTHS).map(escape).join('|');
const buddhistYear=new RegExp('\\b('+monthNames+')(\\s|\\s?[–-]\\s?\\d{1,2}\\s)?(25\\d\\d)\\b','g');
const wordChar=/[0-9A-Za-z฿%)\]]/;

const numericBuddhist=/\b(\d{1,2}\/\d{1,2}\/)(25\d\d)\b/g;
const NEEDS=/[\u0E00-\u0E7F]|\/25\d\d\b/;
export function translateText(text) {
  if(!text||!NEEDS.test(text)) return text;
  text=text.replace(numericBuddhist,(_all,dayMonth,year)=>dayMonth+(Number(year)-543));
  if(!THAI.test(text)) return text;
  const trimmed=text.trim();
  if(Object.hasOwn(EN_EXACT,trimmed)) return text.replace(trimmed,EN_EXACT[trimmed]);
  let out=/^\s*วันที่\s?\d+\s*$/.test(text)?text.replace(/วันที่\s?(\d+)/,'Day $1'):text;
  out=out.replace(phrase,(match,offset,whole)=>{
    let value=table[match];
    const before=whole[offset-1],after=whole[offset+match.length];
    // Thai joins words without spaces; English needs them.
    if(before&&wordChar.test(before)) value=' '+value;
    if(after&&(wordChar.test(after)||/[A-Za-z]/.test(after))) value+=' ';
    return value;
  });
  out=out.replace(buddhistYear,(_all,month,middle,year)=>month+(middle??' ')+(Number(year)-543));
  return out;
}

const SKIP='script,style,textarea,[translate="no"],[contenteditable="true"]';
const ATTRIBUTES=['aria-label','title','placeholder','alt','data-title'];

function translateNode(node) {
  if(node.nodeType===Node.TEXT_NODE){
    const parent=node.parentElement;
    if(!parent||parent.closest(SKIP)) return;
    const next=translateText(node.data);
    if(next!==node.data) node.data=next;
    return;
  }
  if(node.nodeType!==Node.ELEMENT_NODE||node.closest(SKIP)) return;
  for(const element of [node,...node.querySelectorAll('*')]){
    if(element.closest(SKIP)) continue;
    for(const name of ATTRIBUTES){
      const value=element.getAttribute(name);
      if(value&&NEEDS.test(value)){
        const next=translateText(value);
        if(next!==value) element.setAttribute(name,next);
      }
    }
    if(element.tagName==='TEMPLATE') translateNode(element.content);
  }
  const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
  for(let text=walker.nextNode();text;text=walker.nextNode()) translateNode(text);
}

function translateTitle() {
  const next=translateText(document.title);
  if(next!==document.title) document.title=next;
}

function installSwitches() {
  const lang=currentLang();
  for(const button of document.querySelectorAll('[data-lang]')) button.setAttribute('aria-pressed',String(button.dataset.lang===lang));
}

document.addEventListener('click',event=>{
  const button=event.target.closest?.('[data-lang]');
  if(!button) return;
  const next=button.dataset.lang==='en'?'en':'th';
  if(next===currentLang()) return;
  try{localStorage.setItem(STORAGE_KEY,next);}catch{}
  location.reload();
});

// ?lang=en or ?lang=th in the address also sets the language (for links and tests).
const fromUrl=new URLSearchParams(location.search).get('lang');
if(fromUrl==='en'||fromUrl==='th') try{localStorage.setItem(STORAGE_KEY,fromUrl);}catch{}
const lang=currentLang();
document.documentElement.lang=lang;
installSwitches();
if(lang==='en'){
  translateNode(document.body);
  for(const template of document.querySelectorAll('template')) translateNode(template.content);
  translateTitle();
  new MutationObserver(records=>{
    for(const record of records){
      if(record.type==='characterData') translateNode(record.target);
      else if(record.type==='attributes') translateNode(record.target);
      else for(const node of record.addedNodes) translateNode(node);
    }
    translateTitle();
    installSwitches();
  }).observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:ATTRIBUTES});
}else{
  new MutationObserver(installSwitches).observe(document.body,{childList:true,subtree:true});
}
