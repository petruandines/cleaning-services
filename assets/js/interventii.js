(() => {
  const form=document.querySelector('[data-case-filters]');
  if(!form)return;
  const grid=document.querySelector('[data-case-grid]');
  const cards=Array.from(grid.querySelectorAll('[data-case-card]'));
  const count=document.querySelector('[data-case-count]');
  const empty=document.querySelector('[data-case-empty]');
  function update(){
    const filters=new FormData(form);
    const sorted=cards.slice().sort((a,b)=>filters.get('sort')==='oldest'?a.dataset.date.localeCompare(b.dataset.date):b.dataset.date.localeCompare(a.dataset.date));
    let visible=0;
    for(const card of sorted){
      const service=filters.get('service'),zone=filters.get('zone'),property=filters.get('property');
      card.hidden=Boolean(service&&!JSON.parse(card.dataset.services).includes(service)||zone&&card.dataset.zone!==zone||property&&card.dataset.property!==property);
      if(!card.hidden)visible++;
      grid.append(card);
    }
    count.textContent=visible===1?'1 intervenție documentată':visible+' intervenții documentate';
    empty.hidden=visible!==0;
  }
  form.addEventListener('change',update);
  form.addEventListener('reset',()=>setTimeout(update,0));
  form.hidden=false;update();
})();
