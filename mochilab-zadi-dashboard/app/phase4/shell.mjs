const routes={ภาพรวม:'/',สินค้า:'/products',ช่องทาง:'/channels',การตลาด:'/marketing',ข้อมูล:'/data'};
export function nav(html,current) {
  return html.replace(/<nav class="(?:top-tabs|bottom-tabs)"[^>]*>.*?<\/nav>/gs,nav=>
    nav.replace(/<(span|a)\b[^>]*(?:aria-disabled="true"|href="[^"]*")[^>]*>(.*?)<\/\1>/gs,(match,tag,body)=>{
      const label=body.replace(/<[^>]+>/g,'').trim();
      const href=routes[label];
      return href?`<a href="${href}"${href===current?' aria-current="page"':''}>${body}</a>`:match;
    }));
}
