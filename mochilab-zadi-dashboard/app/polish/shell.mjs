import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const css=read('polish.css');
const navItems=[['/','ภาพรวม'],['/products','สินค้า'],['/channels','ช่องทาง'],['/marketing','การตลาด'],
  ['/data','ข้อมูล'],['/orders','คำสั่งซื้อ'],['/settings','ตั้งค่า']];
const direct=['/','/products','/channels','/orders'];
const extra=['/data','/marketing','/settings'];
const links=(paths,active,files)=>paths.map(([path,text])=>
  files.has(path)?`<li><a href="${path}"${path===active?' aria-current="page"':''}>${text}</a></li>`:`<li><span aria-disabled="true">${text}</span></li>`).join('');
const navigation=(mobile,active,files)=>{
  const forPaths=paths=>paths.map(path=>navItems.find(row=>row[0]===path));
  const more=`<li><details class="nav-more"${extra.includes(active)?' data-current="true"':''}><summary>เพิ่มเติม</summary><ul>${links(forPaths(extra),active,files)}</ul></details></li>`;
  const items=mobile?links(forPaths(direct),active,files)+more:links(navItems,active,files);
  return `<nav class="${mobile?'bottom-tabs':'top-tabs'}" aria-label="หน้ารายงาน"><ul class="tab-list">${items}</ul></nav>`;
};
export function sharedPage(html,active,files){
  return html.replace(/<header class="site-head shell">[\s\S]*?<\/header>/,
    `<header class="site-head shell"><div class="wordmark">ZADI <small>&amp;</small> JO</div>${navigation(false,active,files)}</header>`)
    .replace(/<nav class="bottom-tabs"[^>]*>[\s\S]*?<\/nav>/,navigation(true,active,files))
    .replace('</head>',`<style>${css}</style></head>`)
    .replace('</body>','<script type="module" src="/polish/controls.mjs"></script></body>');
}
export const sharedFiles=new Map(['dates','trend-scale','trends','range-picker','delta','controls','money','categories'].map(name=>[`/polish/${name}.mjs`,['text/javascript',read(name+'.mjs')]]));
