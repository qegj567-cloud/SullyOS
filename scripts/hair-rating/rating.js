import {buildPool,sections,labels,lookKey,nextLook,summarize} from './hairRatingData.js';
import {createRatingRenderer} from './hairRatingRender.js';

const $=id=>document.getElementById(id);
const grades={bad:'丑',ok:'一般',good:'好看'};
const reasons=['太宽','太高','穿帮','接不上','挡脸','不协调'];
const palette=['#745048','#342f3c','#a16651','#e5c292','#ac8295','#8f9ab5'];
const options={color:palette[0],full:false,lights:true,rearLight:true};
const scores=new Map(),history=[],queue=[],locks={},seen=new Map();
const pageSize=6;
let media,pool,view='rate',filter='bad',page=0,batch=[],shown=[],busy=false;
let focusIndex=0,hidden=new Set(),full=false,timer;
const pad=n=>String(n).padStart(2,'0');
const nameOf=(section,id)=>media.styleName(section,id) || id || '无';
const scoreFor=look=>scores.get(lookKey(look));
const rows=()=>[...scores.values()];
const matches=look=>Object.entries(locks).every(([k,v])=>look[k]===v);
function notice(text,hold=false){
  clearTimeout(timer);
  $('notice').textContent=text;
  $('notice').hidden=false;
  if(!hold)timer=setTimeout(()=>$('notice').hidden=true,2400);
}
function download(name,value){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));
  a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}

// Send individual edits in order, including undo. Keep unsaved items in
// the queue for explicit retry rather than dropping them on a network error.
async function flush(){
  if(busy)return;
  busy=true;
  const status=$('saveState');
  status.disabled=true;
  try{
    while(queue.length){
      status.textContent='保存中…';
      const response=await fetch('/api/ratings',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(queue[0]),signal:AbortSignal.timeout(5000)});
      if(!response.ok || !(await response.json()).ok)throw Error('未保存');
      queue.shift();
    }
    status.textContent='已存本机';
  }catch{
    status.textContent='保存失败 · 重试';
    status.disabled=false;
    notice('本地服务没有保存成功。请重试或先导出记录。');
  }finally{busy=false;}
}
window.addEventListener('beforeunload',e=>{if(queue.length){e.preventDefault();e.returnValue=true;}});
$('saveState').onclick=flush;
$('export').onclick=()=>download('发型评分.json',{records:rows(),...summarize(rows())});

function update(look,score,tags=[],undo=false){
  const previous=scoreFor(look);
  if(!undo)history.push(previous || {look,score:null,reasons:[]});
  const data={look,score,reasons:tags};
  if(score)scores.set(lookKey(look),data);
  else scores.delete(lookKey(look));
  queue.push(data);flush();
  if(view==='rate'){
    shown.forEach((item,i)=>{
      if(lookKey(item)===lookKey(look))$('board').children[i].querySelector('.votes').replaceWith(votes(item));
    });
    counts();
  }else if(!$('detail').open)paint();
  if($('detail').open)detailScore();
}
function vote(look,score){
  const current=scoreFor(look);
  update(look,current?.score===score?null:score);
}
$('undo').onclick=()=>{
  const last=history.pop();if(!last)return;
  update(last.look,last.score,last.reasons,true);
  notice('已撤销上一次标记');
};
function votes(look){
  const bar=document.createElement('div');bar.className='votes';
  for(const [key,label] of Object.entries(grades)){
    const btn=document.createElement('button');
    btn.textContent=label;btn.dataset.score=key;
    btn.setAttribute('aria-pressed',scoreFor(look)?.score===key);
    btn.onclick=()=>vote(look,key);bar.append(btn);
  }
  return bar;
}

function deal(){
  const used=new Map([...seen,...scores]);batch=[];
  for(let i=0;i<pageSize;i++){
    const look=nextLook(pool,[...used.values()],locks);
    if(!look)break;
    batch.push(look);used.set(lookKey(look),{look});
  }
  // A constrained comparison may have only a handful of variants.
  if(!batch.length && seen.size){seen.clear();deal();return;}
  for(const look of batch)seen.set(lookKey(look),{look});
  if(seen.size>600)seen.clear();
}
function counts(){
  $('undo').disabled=!history.length;
  $('badCount').textContent=rows().filter(r=>r.score==='bad').length;
  if(view==='rate'){
    $('title').textContent='本组已评 '+batch.filter(scoreFor).length+' / '+batch.length;
    $('progress').textContent='累计 '+scores.size+' 款';
  }
}
function showImage(img,look,full){
  img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(media.render(look,{...options,full}));
  img.alt=sections.map(k=>labels[k]+' '+nameOf(k,look[k])).join('，');
}
function card(look,i){
  const item=document.createElement('article'),open=document.createElement('button');
  open.className='picture';
  open.innerHTML='<img><span class="number">'+pad(i+1+page*pageSize)+'</span><span class="enlarge">放大</span>';
  showImage(open.querySelector('img'),look,options.full);
  open.onclick=()=>inspect(i);
  const caption=document.createElement('button');
  caption.className='caption';
  caption.textContent=['fronthair','crown','wisps','tails'].map(k=>nameOf(k,look[k])).join(' · ');
  caption.onclick=open.onclick;
  caption.title=open.querySelector('img').alt;
  item.append(open,caption,votes(look));
  return item;
}
function paint(){
  document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-current',b.dataset.view===view?'page':'false'));
  $('next').hidden=view!=='rate';
  $('paging').hidden=true;
  $('lockTitle').textContent=view==='rate'?'固定部位':'筛选部位';
  $('clear').textContent=view==='rate'?'全部解锁':'清除筛选';
  $('display').hidden=view==='stats';
  $('progress').textContent='';
  $('board').className=view==='stats'?'tables':'grid';
  $('board').replaceChildren();
  counts();
  const filtered=rows().filter(r=>matches(r.look));
  if(view==='stats'){
    $('title').textContent='标丑频次';
    $('progress').textContent='已评 '+filtered.length+' 款，按标丑次数排序';
    const {parts,pairs}=summarize(filtered);
    ranking('单个发片',parts);ranking('两两搭配',pairs);
    return;
  }
  if(view==='bad'){
    const records=filtered.filter(r=>!filter || r.score===filter).reverse();
    const last=Math.max(0,Math.ceil(records.length/pageSize)-1);
    page=Math.min(page,last);
    $('title').innerHTML='<select id="filter" aria-label="查看评分"></select>';
    for(const [key,name] of Object.entries({bad:'丑',ok:'一般',good:'好看','':'全部记录'})){
      $('filter').add(new Option(name,key,false,key===filter));
    }
    $('filter').onchange=e=>{filter=e.target.value;page=0;paint();};
    $('progress').textContent='共 '+records.length+' 款';
    shown=records.slice(page*pageSize,(page+1)*pageSize).map(r=>r.look);
    $('paging').hidden=!last;
    $('paging').querySelector('span').textContent=(page+1)+' / '+(last+1);
    $('prevPage').disabled=page===0;
    $('nextPage').disabled=page===last;
  }else shown=batch;
  if(!shown.length){
    $('board').textContent=view==='rate'?'当前条件下的组合已评完。解锁一个部位，就可以继续。':'还没有符合条件的标记。';
  }else $('board').append(...shown.map(card));
}
function ranking(title,list){
  const col=document.createElement('section');
  col.innerHTML='<h2>'+title+'<small>标丑 / 已评</small></h2>';
  const bad=list.filter(r=>r.bad);
  if(!bad.length)col.append('还没有标丑记录');
  for(const row of bad){
    const line=document.createElement('button');
    line.className='rank';
    const names=row.parts.map(({section,id})=>labels[section]+' '+nameOf(section,id));
    line.innerHTML='<span></span><b>'+row.bad+' / '+row.total+'</b>';
    line.firstChild.textContent=names.join(' × ');
    line.title='查看对应标丑记录';
    line.onclick=()=>{
      for(const part of row.parts)locks[part.section]=part.id;
      syncLocks();switchView('bad');
    };
    col.append(line);
  }
  $('board').append(col);
}
function syncLocks(){
  for(const select of $('locks').querySelectorAll('select')){
    const selected=locks[select.id]??'*';
    select.querySelector('option[data-retired]')?.remove();
    if(selected!=='*' && !pool[select.id].some(item=>item.id===selected)){
      const previous=new Option(nameOf(select.id,selected)+'（旧记录）',selected);
      previous.dataset.retired='';previous.disabled=true;select.add(previous);
    }
    select.value=selected;
    select.classList.toggle('locked',select.value!=='*');
  }
  $('clear').disabled=!Object.keys(locks).length;
}
function changeLocks(){
  page=0;seen.clear();syncLocks();deal();paint();
}
function clearLocks(){for(const key of sections)delete locks[key];}
function switchView(dest){
  view=dest;filter='bad';page=0;
  if(view==='rate'){
    for(const [section,id] of Object.entries(locks)){
      if(!pool[section].some(item=>item.id===id))delete locks[section];
    }
    syncLocks();
  }
  if(view==='rate' && (!batch.length || batch.some(l=>!matches(l))))deal();
  paint();window.scrollTo(0,0);
}
function controls(){
  for(const key of sections){
    const row=document.createElement('label'),select=document.createElement('select');
    select.id=key;select.add(new Option('不限','*'));
    for(const {id,name} of pool[key])select.add(new Option(name,id));
    select.onchange=()=>{
      if(select.value==='*')delete locks[key];else locks[key]=select.value;
      changeLocks();
    };
    row.append(labels[key],select);$('locks').append(row);
  }
  syncLocks();
  $('clear').onclick=()=>{clearLocks();changeLocks();};
  $('filters').onclick=()=>document.body.classList.toggle('showFilters');
  $('next').onclick=()=>{deal();paint();window.scrollTo(0,0);};
  $('prevPage').onclick=()=>{page--;paint();};
  $('nextPage').onclick=()=>{page++;paint();};
  for(const btn of document.querySelectorAll('[data-view]'))btn.onclick=()=>switchView(btn.dataset.view);
  for(const btn of document.querySelectorAll('[data-full]'))btn.onclick=()=>{
    options.full=btn.dataset.full==='yes';
    for(const b of btn.parentNode.children)b.setAttribute('aria-pressed',b===btn);
    paint();
  };
  for(const color of palette){
    const btn=document.createElement('button');
    btn.setAttribute('aria-label','发色 '+color);
    btn.setAttribute('aria-pressed',color===options.color);
    btn.style.backgroundColor=color;
    btn.onclick=()=>{
      options.color=color;
      for(const b of $('palette').children)b.setAttribute('aria-pressed',b===btn);
      paint();
    };
    $('palette').append(btn);
  }
  for(const key of ['lights','rearLight'])$(key).onchange=()=>{options[key]=$(key).checked;paint();};
}

const dialog=$('detail');
function detailScore(){
  const look=shown[focusIndex],row=scoreFor(look);
  $('mark').replaceChildren(votes(look));
  $('reasons').replaceChildren();
  for(const tag of reasons){
    const b=document.createElement('button');
    b.textContent=tag;
    const selected=row?.reasons.includes(tag);
    b.setAttribute('aria-pressed',!!selected);
    b.onclick=()=>update(look,'bad',selected?row.reasons.filter(s=>s!==tag):[...(row?.reasons || []),tag]);
    $('reasons').append(b);
  }
}
function detailImage(){
  const look={...shown[focusIndex]};
  for(const key of hidden)look[key]='';
  showImage($('portrait').querySelector('img'),look,full);
  $('zoom').textContent=full?'看头部':'看全身';
}
function inspect(index){
  focusIndex=(index+shown.length)%shown.length;
  const look=shown[focusIndex];
  if(!dialog.open)full=options.full;
  hidden.clear();
  $('layers').replaceChildren();
  $('detailTitle').textContent='拆看搭配  /  '+pad(page*pageSize+focusIndex+1);
  for(const key of sections){
    const row=document.createElement('div'),eye=document.createElement('button'),swap=document.createElement('button');
    eye.className='eye';
    eye.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="strike" d="M3 3L21 21"/></svg>';
    const text=document.createElement('span');
    text.textContent=nameOf(key,look[key]);text.title=look[key] || '无';
    eye.disabled=!look[key];eye.setAttribute('aria-label','切换'+labels[key]+'可见性');
    eye.setAttribute('aria-pressed',!!look[key]);
    eye.onclick=()=>{
      if(hidden.has(key))hidden.delete(key);else hidden.add(key);
      eye.setAttribute('aria-pressed',!hidden.has(key));detailImage();
    };
    swap.textContent='只换'+labels[key];
    swap.onclick=()=>{
      clearLocks();
      for(const k of sections)if(k!==key)locks[k]=look[k];
      dialog.close();view='rate';changeLocks();
      window.scrollTo(0,0);
    };
    row.append(eye,labels[key],text,swap);
    $('layers').append(row);
  }
  detailScore();detailImage();
  if(!dialog.open)dialog.showModal();
}
$('close').onclick=()=>dialog.close();
dialog.onclose=()=>{if(view==='bad')paint();};
dialog.onclick=e=>{if(e.target===dialog)dialog.close();};
$('prevLook').onclick=()=>inspect(focusIndex-1);
$('nextLook').onclick=()=>inspect(focusIndex+1);
$('zoom').onclick=()=>{full=!full;detailImage();};
$('design').onclick=()=>download('造型室发型-'+pad(focusIndex+1)+'.json',media.projectFor(shown[focusIndex],options));
dialog.onkeydown=e=>{
  if(e.repeat)return;
  if(e.key==='ArrowLeft')inspect(focusIndex-1);
  if(e.key==='ArrowRight')inspect(focusIndex+1);
  if(['1','2','3'].includes(e.key))vote(shown[focusIndex],Object.keys(grades)[Number(e.key)-1]);
};
async function start(){
  const [assets,response]=await Promise.all([createRatingRenderer(),fetch('/api/ratings')]);
  if(!response.ok)throw Error('评分文件暂时无法读取');
  media=assets;pool=buildPool(media.items,media.catalog);
  if(sections.some(k=>!pool[k].length))throw Error('发型库没有加载完整');
  for(const row of (await response.json()).records)scores.set(lookKey(row.look),row);
  $('saveState').textContent='已存本机';
  controls();deal();paint();document.querySelector('main').inert=false;
}
start().catch(error=>{
  $('title').textContent='加载失败';
  $('saveState').textContent='未连接';
  notice(error.message+'，请刷新重试。',true);
  console.error(error);
});
