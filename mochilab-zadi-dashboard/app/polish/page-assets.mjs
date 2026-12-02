import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {posix} from 'node:path';
import {sharedPage} from './shell.mjs';
import {routes} from './routes.mjs';

const digest=value=>createHash('sha256').update(value).digest('hex').slice(0,16);
const attribute=value=>value.replace(/[&"<>]/g,c=>({'&':'&amp;','"':'&quot;','<':'&lt;','>':'&gt;'}[c]));
const readers={
  overview:'/overview.js',products:'/analytics-page.mjs',channels:'/analytics-page.mjs',marketing:'/analytics-page.mjs',
  data:'/data-page.mjs',orders:'/operations.mjs',settings:'/operations.mjs',
  compare:'/compare-page.mjs',campaigns:'/polish/empty-page.mjs'
};
const pending={
  compare:['เปรียบเทียบสองช่วง'],
  campaigns:['ปฏิทินแคมเปญ','รายการแคมเปญจะเปิดในรุ่นถัดไป']
};
function pendingPage(base,key){
  const [title,description]=pending[key];
  const main=key==='compare'?readFileSync(new URL('../phase4/compare-main.html',import.meta.url),'utf8'):
    `<main class="shell pending-page" id="overview" tabindex="-1" data-page="${key}"><h1>${title}</h1><p class="report-empty">${description}</p></main>`;
  return base.replace(/<title>.*?<\/title>/,`<title>${title} · ZADI &amp; JO</title>`)
    .replace(/<main\b[\s\S]*?<\/main>/,()=>main);
}
const optionalIcons={
  '/icons/favicon.svg':['image/svg+xml','favicon.svg'],
  '/icons/favicon.png':['image/png','favicon.png'],
  '/icons/apple-touch-icon.png':['image/png','apple-touch-icon.png'],
  '/icons/app-192.png':['image/png','app-192.png'],
  '/icons/app-512.png':['image/png','app-512.png']
};

export function buildPageAssets(files) {
  const assets=new Map([...files].filter(([, [kind]])=>kind==='text/javascript'));
  for(const name of ['router','api-client']) {
    assets.set('/polish/'+name+'.mjs',['text/javascript',readFileSync(new URL(name+'.mjs',import.meta.url),'utf8')]);
  }
  const pages=new Map();
  for(const [key,path] of Object.entries(routes)){
    const original=files.get(key==='overview'?'/':'/'+key)?.[1].toString();
    const requiresDesktop=['products','channels','marketing','settings','compare'].includes(key);
    const html=sharedPage(original??pendingPage(files.get('/')[1].toString(),key),path)
      .replace('</main>',requiresDesktop?'<p class="phone-desktop-note report-empty">ดูบนคอมเพื่อใช้หน้านี้</p></main>':'</main>');
    const styles=[];
    const page=html.replace(/<style>([\s\S]*?)<\/style>/g,(_all,value)=>{styles.push(value);return '';})
      .replace(/<script type="module" src="[^"]+"><\/script>/g,'');
    const stylesheet=styles.join('\n').replace(/url\(['"]?data:font\/woff2;base64,([A-Za-z0-9+/=]+)['"]?\)/g,(_all,base64)=>{
      const bytes=Buffer.from(base64,'base64');
      const filename='/fonts/'+digest(bytes)+'.woff2';
      assets.set(filename,['font/woff2',bytes]);
      return 'url(.'+filename+')';
    });
    const css='/page-'+digest(stylesheet)+'.css';
    assets.set(css,['text/css',stylesheet]);
    const main=/<main\b[\s\S]*?<\/main>/.exec(page)?.[0];
    const skip=/<a class="skip-link" href="([^"]+)">([^<]+)<\/a>/.exec(page);
    if(!main||!skip) throw new Error('Missing shell markup for '+path);
    pages.set(path,{page,main,skip,title:/<title>(.*?)<\/title>/.exec(page)[1],css,module:readers[key]});
  }

  for(const [path,[type,name]] of Object.entries(optionalIcons)){
    const file=new URL('../icons/'+name,import.meta.url);
    if(existsSync(file)) assets.set(path,[type,readFileSync(file)]);
  }
  const icons=Object.keys(optionalIcons).filter(path=>assets.has(path)&&path.includes('/app-'))
    .map(path=>({src:'.'+path,sizes:path.includes('192')?'192x192':'512x512',type:'image/png'}));
  assets.set('/site.webmanifest',['application/manifest+json',JSON.stringify({
    id:'/',name:'ZADI & JO Dashboard',short_name:'ZADI & JO',start_url:'/',scope:'/',
    display:'standalone',background_color:'#f5f4f2',theme_color:'#f5f4f2',icons
  })]);

  const hash=createHash('sha256');
  for(const [path,[type,content]] of assets) hash.update(path+'\0'+type+'\0').update(content);
  const prefix='/assets/'+hash.digest('hex').slice(0,16);
  const heads=[
    '<link rel="manifest" crossorigin="use-credentials" href="'+prefix+'/site.webmanifest">',
    assets.has('/icons/favicon.png')?'<link rel="icon" type="image/png" href="'+prefix+'/icons/favicon.png">':'',
    assets.has('/icons/favicon.svg')?'<link rel="icon" type="image/svg+xml" href="'+prefix+'/icons/favicon.svg">':'',
    assets.has('/icons/apple-touch-icon.png')?'<link rel="apple-touch-icon" href="'+prefix+'/icons/apple-touch-icon.png">':''
  ].join('');
  const boot=[...pages].map(([path,p])=>'<template data-zadi-page="'+path+'" data-css="'+prefix+p.css+
    '" data-module="'+prefix+p.module+'" data-title="'+attribute(p.title.replace(/&amp;/g,'&'))+
    '" data-skip="'+attribute(p.skip[1])+'" data-skip-label="'+attribute(p.skip[2])+'">'+p.main+'</template>').join('');
  const documents=new Map([...pages].map(([path,p])=>[path,p.page
    .replace('</head>',heads+'<link rel="stylesheet" data-page-style href="'+prefix+p.css+'"></head>')
    .replace('</body>',boot+'<script type="module" src="'+prefix+'/polish/router.mjs"></script></body>')]));
  const versioned=new Map();
  for(const [path,[type,content]] of assets) {
    const body=type==='text/javascript'?String(content).replace(
      /(\b(?:from\s*|import\s*))(['"])(\.{1,2}\/[^'"]+|\/[^'"]+)\2/g,
      (_match,start,quote,specifier)=>{
        const target=posix.resolve(posix.dirname(path),specifier);
        if(!assets.has(target)) throw new Error('Unknown browser module '+target+' from '+path);
        return start+quote+prefix+target+quote;
      }
    ):content;
    versioned.set(prefix+path,[type,body]);
  }
  return {documents,versioned};
}
