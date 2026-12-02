

export function mount(main,signal) {
  const menu=main.querySelector('.download-menu');
  if(menu){
    document.addEventListener('pointerdown',event=>{
      if(!menu.contains(event.target)) menu.open=false;
    },{signal});
    menu.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&menu.open){menu.open=false;menu.querySelector('summary').focus();}
    });
    menu.querySelectorAll('a').forEach(link=>link.addEventListener('click',()=>{
      menu.open=false;
      menu.querySelector('summary').focus();
    }));
  }
  const overview=main.querySelector('.live-filters');
  const displayed=()=>new URLSearchParams(overview?.dataset.appliedPeriod??location.search);
  for(const link of main.querySelectorAll('[data-export]')){
    function setHref(){
      const kind=link.dataset.export,query=displayed();
      for(const key of [...query.keys()]) if(!['from','to','channel','platform'].includes(key)||!query.get(key)) query.delete(key);
      if(kind==='sales-mini') query.set('version','mini');
      link.href='/api/exports/'+(kind==='marketing'?'marketing':'sales')+'.xlsx?'+query;
    }
    setHref();
    link.addEventListener('focus',setHref);
    link.addEventListener('pointerdown',setHref);
    link.addEventListener('click',setHref);
  }
}
