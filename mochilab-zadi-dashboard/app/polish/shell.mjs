import {readFileSync} from 'node:fs';
import {routes,section} from './routes.mjs';

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
// LINE Seed Sans TH (SIL OFL 1.1, polish/fonts/OFL.txt). page-assets.mjs moves each data URL into a cached /fonts/ file.
const fontFace=([file,weight])=>`@font-face{font-family:'LINE Seed Sans TH';font-style:normal;font-weight:${weight};font-display:swap;`+
  `src:url(data:font/woff2;base64,${readFileSync(new URL('fonts/LINESeedSansTH_W_'+file+'.woff2',import.meta.url)).toString('base64')}) format('woff2')}`;
const css=[['Rg','400'],['Bd','700']].map(fontFace).join('\n')+'\n'+read('polish.css');
const groups={
  insights:[['products','สินค้า'],['channels','ช่องทาง'],['orders','คำสั่งซื้อ']],
  growth:[['campaigns','ปฏิทินแคมเปญ'],['marketing','วิเคราะห์แพลตฟอร์ม']],
  manage:[['data','ข้อมูล'],['settings','ตั้งค่า']]
};
const link=([key,text,group],active)=>`<a href="${routes[key]}"${group?` data-section="${group}"`:''}${
  group?group===section(active)?' aria-current="location"':'':routes[key]===active?' aria-current="page"':''}>${text}</a>`;
const items=(rows,active)=>rows.map(row=>`<li>${link(row,active)}</li>`).join('');
const navigation=(mobile,active)=>{
  const rows=mobile?[['overview','ภาพรวม'],['orders','ออเดอร์'],['data','อัปโหลด'],['campaigns','แคมเปญ','growth']]:
    [['overview','ภาพรวม','overview'],['products','เจาะลึก','insights'],['compare','เปรียบเทียบ','compare'],['marketing','การตลาด &amp; แคมเปญ','growth']];
  return `<nav class="${mobile?'bottom-tabs':'top-tabs'} zadi-nav" aria-label="หน้าหลัก"><ul class="tab-list">${items(rows,active)}</ul></nav>`;
};
const langSwitch='<div class="lang-switch" role="group" aria-label="ภาษา / Language" translate="no"><button type="button" data-lang="th" aria-pressed="true">TH</button><button type="button" data-lang="en" aria-pressed="false">EN</button></div>';
export function sharedPage(html,active){
  const group=section(active);
  const sub=groups[group]?`<nav class="section-tabs zadi-nav" aria-label="หน้าในหมวด"><ul>${items(groups[group],active)}</ul></nav>`:'';
  const manage=`<details class="manage-menu zadi-nav"${group==='manage'?' data-current="true"':''}><summary>จัดการ</summary><ul>${items(groups.manage,active)}</ul></details>`;
  return html.replace(/<header class="site-head shell">[\s\S]*?<\/header>/,
    `<header class="site-head shell"><a class="wordmark zadi-nav" href="/">ZADI <small>&amp;</small> JO</a>${navigation(false,active)}<div class="head-end">${langSwitch}${manage}</div></header>`)
    .replace(/<nav class="bottom-tabs"[^>]*>[\s\S]*?<\/nav>/,navigation(true,active))
    .replace(/<main\b[^>]*>/,opening=>opening.replace('>',' data-section-page="'+group+'">')+sub)
    .replace('</head>',`<style>${css}</style></head>`);
}
export const sharedFiles=new Map(['i18n','i18n-en','dates','routes','trend-scale','trends','range-picker','delta','controls','money','categories','dropdown','drilldown','compare-presets','report-icons','marketing-chart','report-header'].map(name=>[`/polish/${name}.mjs`,['text/javascript',read(name+'.mjs')]]));
sharedFiles.set('/polish/channel-options.mjs',['text/javascript',read('../review-20261112/test-source/lib/channels.mjs')]);
