import {readCanvasArt} from './customArtwork.js';
import {isSvgFile,isVector} from './vectorArtwork.js';

const maxLayers=16,mb=1024*1024;
const parts={
  hair:[
    ['hairshine',/高光|发光|highlight|shine/],
    ['tuft',/呆毛|翘毛|tuft|ahoge/],
    ['earhair',/耳发|鬓|耳侧|侧发|earhair|sideburn/],
    ['fronthair',/前发|刘海|额发|fronthair|fringe|bangs?/],
    ['back1',/头顶|发顶|顶发|头皮|后脑|back1|crown|scalp/],
    ['back2',/发尾|后发|马尾|辫|back2|backhair|ponytail/],
    ['fronthair',/整套|发型/]
  ],
  clothes:[
    ['headwear',/头饰|帽|发箍|发卡|发夹|发饰|发带|兽耳|头纱|headwear|hat|cap/],
    ['face',/面饰|眼罩|眼镜|面具|口罩|face|mask|glass/],
    ['bow',/领结|领带|蝴蝶结|bow|tie/],
    ['collar',/领|围巾|collar|scarf/],
    ['sleeve',/袖|sleeve/],
    ['back',/背饰|后背|衣背|翅膀|尾巴|wing|tail|back$/],
    ['bag',/包|bag/],
    ['sock',/袜|sock|stocking/],
    ['shoe',/鞋|靴|shoe|boot/],
    ['outer',/外套|外衣|斗篷|披风|外搭|outer|jacket|cape/],
    ['coat',/连衣裙|上衣|上装|衬衫|毛衣|衣身|shirt|dress|coat|top/],
    ['bottom',/下装|裙|裤|bottom|skirt|pants/],
    ['coat',/整套|衣服/]
  ]
};
// The editor's currently available destinations also exclude legs on special bodies.
function guess(kind,name,options){
  const stem=name.toLowerCase().replace(/[\s_-]/g,'');
  const found=parts[kind].find(([,pattern])=>pattern.test(stem));
  if(!found)return '';
  const key=(kind==='clothes'?'cloth:':'')+found[0];
  return options.some(o=>o.value===key)?key:'';
}

const behind=['back2','back1','tuft','cloth:back'];
const front=['earhair','fronthair','hairshine','cloth:sock','cloth:shoe','cloth:bottom','cloth:sleeve','cloth:coat','cloth:outer','cloth:collar','cloth:bow','cloth:bag','cloth:face','cloth:headwear'];
function previewLayer({key,art}){
  // readCanvasArt trims transparency. Restore the original canvas coordinates.
  const [l,t,r,b]=art.bounds,img=new Image(),percent=n=>n*100/472+'%';
  const rear=behind.indexOf(key);
  img.alt='';img.src=art.png;
  Object.assign(img.style,{left:percent(l),top:percent(t),width:percent(r-l),height:percent(b-t),
    zIndex:String(rear<0?behind.length+2+front.indexOf(key):rear)});
  return img;
}

export function setupArtworkImport({onApply,template,onResult}){
  const $=id=>document.getElementById(id),dialog=$('artworkDialog'),type=$('artworkType');
  const modes=Array.from(dialog.querySelectorAll('[data-artwork-kind]'));
  const single=$('artworkSingle'),set=$('artworkSet'),files=$('artworkSetFiles'),list=$('artworkLayers');
  const preview=$('artworkPreview'),base=$('artworkBase'),toggle=base.querySelector('input');
  const title=$('artworkSetName'),apply=$('artworkSetApply'),status=$('artworkSetStatus');
  const singleHint=$('artworkHint').textContent;
  let kind,drafts,baseUrl,job;
  const draft=()=>drafts[kind];
  const destinations=()=>Array.from(type.options).filter(o=>kind==='clothes'
    ?o.value.startsWith('cloth:') && o.value!=='cloth:legwear'
    :parts.hair.some(([key])=>key===o.value));

  function draw(){
    const images=draft().items.map(previewLayer);
    if(toggle.checked){
      if(!baseUrl)baseUrl=URL.createObjectURL(template());
      const img=new Image();img.alt='';img.src=baseUrl;img.style.zIndex=String(behind.length);
      images.unshift(img);
    }
    preview.replaceChildren(...images);
  }
  function update(){
    const items=draft().items;
    title.placeholder=items[0]?.art.name || (kind==='hair'?'例如 春日短发':'例如 海边假日');
    $('artworkCount').textContent=items.length+' / '+maxLayers+' 张';
    $('artworkFileLabel').textContent=items.length?'继续添加':'选择图片（可多选）';
    files.disabled=!!job || items.length>=maxLayers;
    const issue=items.some(i=>!i.key)?'请为每张图片选择部位。':
      items.filter(i=>i.key==='hairshine').length>1?'一套发型仅支持一张高光，请合并高光或更换部位。':'';
    status.textContent=issue;
    apply.disabled=!!job || !items.length || !!issue;
    draw();
  }
  function render(){
    const options=destinations();
    list.replaceChildren(...draft().items.map(entry=>{
      const row=document.createElement('li'),thumb=new Image(),label=document.createElement('span');
      const select=document.createElement('select'),remove=document.createElement('button');
      const {art}=entry;
      thumb.src=art.png;thumb.alt='';
      label.textContent=label.title=art.name;
      select.setAttribute('aria-label',art.name+'的部位');
      select.append(new Option('选择部位',''),...options.map(o=>new Option(o.text,o.value)));
      select.value=entry.key;
      select.onchange=()=>{entry.key=select.value;update();};
      remove.textContent='×';remove.setAttribute('aria-label','移除「'+art.name+'」');
      remove.onclick=()=>{
        const next=row.nextElementSibling || row.previousElementSibling;
        draft().items.splice(draft().items.indexOf(entry),1);
        row.remove();update();
        (next?.querySelector('button') || files).focus();
      };
      row.append(thumb,label,select,remove);
      return row;
    }));
    update();
  }
  function selectMode(next){
    kind=next;
    $('artworkPackStatus').textContent='';
    $('artworkPacks').open=false;
    for(const button of modes)button.setAttribute('aria-pressed',String(button.dataset.artworkKind===kind));
    single.hidden=kind!=='single';
    set.hidden=preview.hidden=base.hidden=!single.hidden;
    $('artworkHint').textContent=single.hidden?'隐藏底稿，按原画布逐层导出。整套和单件都能用。':singleHint;
    if(single.hidden){
      $('artworkSetTitle').textContent=kind==='hair'?'发型名称':'套装名称';
      title.value=draft().name;
      render();
    }
  }
  function busy(value){
    for(const button of modes)button.disabled=value;
    $('artworkPackFile').disabled=value;
    for(const input of set.querySelectorAll('select,input,button'))input.disabled=value;
    set.setAttribute('aria-busy',String(value));
  }
  function finish(result){
    const completed=job;job=null;
    busy(false);
    if(completed && result)onResult?.(result,completed.format);
  }
  function clear(){
    if(job)finish('cancelled');
    drafts={hair:{items:[],name:''},clothes:{items:[],name:''}};
    list.replaceChildren();preview.replaceChildren();
    if(baseUrl){URL.revokeObjectURL(baseUrl);baseUrl=null;}
    files.value=title.value=status.textContent='';
    toggle.checked=true;
  }
  function reset(key){
    clear();
    if(!type.value){
      type.value=key==='clothes-set'?'cloth:coat':'fronthair';
    }
    selectMode(key==='hair-set'?'hair':key==='clothes-set'?'clothes':'single');
  }
  dialog.addEventListener('close',()=>{if(!dialog.open)clear();});
  $('artworkPacks').addEventListener('toggle',event=>{
    for(const button of modes)button.setAttribute('aria-pressed',String(!event.target.open && button.dataset.artworkKind===kind));
  });
  for(const button of modes)button.onclick=()=>selectMode(button.dataset.artworkKind);
  toggle.onchange=draw;
  title.oninput=()=>{draft().name=title.value;};
  files.onchange=async()=>{
    const batch=Array.from(files.files);files.value='';
    if(!batch.length || job || set.hidden)return;
    const {items}=draft(),options=destinations(),pending=[];
    const current=job={format:batch.every(isSvgFile) && items.every(i=>isVector(i.art.png))?'svg':'bitmap'};
    busy(true);
    let size=items.reduce((n,i)=>n+i.art.png.length,0),reading;
    try{
      if(items.length+batch.length>maxLayers)throw Error('每套最多 16 张，请减少选择的图片。');
      if([...items,...batch].reduce((n,i)=>n+i.size,0)>48*mb)throw Error('每套原图合计不能超过 48 MB，请压缩后重试。');
      // Decode sequentially and stage this selection. A failed read never installs a partial outfit.
      for(const file of batch){
        status.textContent='正在读取 '+(pending.length+1)+' / '+batch.length;
        reading=file;
        const art=await readCanvasArt(file);
        reading=null;
        if(job!==current || !dialog.open)return;
        size+=art.png.length;
        if(size>8*mb)throw Error('整套图层处理后超过 8 MB，请精简图片后重试。');
        pending.push({key:guess(kind,art.name,options),art,size:file.size});
      }
      items.push(...pending);
      finish();render();
    }catch(error){
      if(job!==current || !dialog.open)return;
      finish('read');update();
      status.textContent=(reading && batch.length>1?'「'+reading.name+'」':'')+(error.message || '图片读取失败，请重新选择。');
    }
  };
  apply.onclick=async()=>{
    if(job || set.hidden || apply.disabled)return;
    const entries=draft().items.map(({key,art})=>({key,art}));
    const name=(title.value.trim() || entries[0].art.name).slice(0,40);
    const current=job={format:entries.every(i=>isVector(i.art.png))?'svg':'bitmap'};
    busy(true);status.textContent='正在导入…';
    try{
      await onApply({kind,name,entries});
      if(job===current)finish('success');
    }catch(error){
      if(job!==current)return;
      finish('apply');update();
      status.textContent=error.message || '导入失败，请检查图片后重试。';
    }
  };
  return {reset};
}
