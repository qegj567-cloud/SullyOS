import {garmentName,garmentShelf,garmentTemplate,outfitFitsBody,wornStyles} from './figure.js';
import {uploadedGarments} from './customArtwork.js';
import {exportStudioFile} from './studioExport.js';

const node=(tag,cls,text)=>{
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  if(text)el.textContent=text;
  return el;
};
const button=(label,cls,action)=>{
  const b=node('button',cls,label);b.type='button';b.onclick=action;return b;
};
const pieces=clothes=>Object.values(clothes).flatMap(wornStyles);
const bodyName=body=>body==='original'?'原始素体':'素体 '+body;
const star='M0-10Q1-1 7 0Q1 1 0 10Q-1 1-7 0Q-1-1 0-10Z';

function illustration(empty=false){
  const art=node('div',empty?'cp-empty-art':'cp-art');art.setAttribute('aria-hidden','true');
  const spray=`<path fill="var(--cp-cloud)" d="M0 0H112Q97 16 94 39Q86 16 67 10Q62 41 32 64Q35 49 24 42Q13 59 0 65Z"/>
    <path fill="var(--cp-leaf)" d="M0 0H69Q55 38 0 47Q25 36 30 20Q22 34 0 38ZM79 0H94Q86 7 85 20Q85 9 79 0Z"/>
    <path fill="var(--cp-gold)" d="M7 42Q27 39 45 24Q28 41 7 44M39 37V51L42 57L39 64L36 57L39 51M67 12V25L69 29L67 34L65 29L67 25Z"/>
    <path fill="var(--cp-glow)" transform="translate(56 47) scale(.76)" d="${star}"/>
    <path fill="var(--cp-gold)" transform="translate(85 41) scale(.52)" d="${star}"/>`;
  art.innerHTML=empty?`<svg viewBox="0 0 200 136">
    <path fill="var(--cp-cloud)" d="M8 120Q12 94 46 100Q43 48 65 37C84 3 131 7 143 48Q151 61 152 92Q189 86 192 120Z"/>
    <path fill="var(--cp-leaf)" d="M97 23C88 11 111 7 110 20Q109 26 102 28V35L158 60Q167 67 155 70H46Q33 68 43 60L98 35V26Q106 23 105 19Q103 13 100 23Z"/>
    <path fill="var(--cp-sky)" d="M100 40L48 64H152Z"/>
    <path fill="var(--cp-gold)" d="M97 40Q71 17 71 41T98 46Q84 67 63 71L77 75L79 84Q95 71 100 48Q106 70 121 84L123 75L138 71Q113 65 103 46Q129 64 129 41Q129 18 103 40Z"/>
    <path fill="var(--cp-sky)" d="M78 36Q86 35 96 43Q76 53 78 36M122 36Q114 35 104 43Q124 53 122 36Z"/>
    <path fill="var(--cp-blue)" d="M72 52L81 47Q98 76 119 47L128 52L120 77L147 115Q129 120 100 120Q71 120 53 115L80 77Z"/>
    <path fill="var(--cp-leaf)" d="M82 75L102 78L116 73L127 115Q106 120 78 116Z"/>
    <path fill="var(--cp-glow)" d="M78 72Q100 79 122 72V79Q100 85 78 79Z"/>
    <g fill="var(--cp-gold)"><path transform="translate(45 40)" d="${star}"/><path transform="translate(145 32)" d="${star}"/><path transform="translate(163 91)" d="${star}"/></g>
  </svg>`:`<svg viewBox="0 0 390 78" preserveAspectRatio="none">${spray}<g transform="translate(390) scale(-1 1)">${spray}</g></svg>`;
  return art;
}

// Keep the original dialog and its file picker. Only the collection writes to
// the per-space assets store. The upload tab reads the active work's edits.
export function showCloset({data,get,activeId,saveOutfit,list,save,remove,requestClosetDeletion,snapshot,preview,load,wear}){
  const dialog=document.getElementById('personalCloset'),q=sel=>dialog.querySelector(sel);
  const name=q('[name=name]'),kind=q('[name=kind]'),status=q('[role=status]'),form=q('.closet-save');
  const file=q('[type=file]'),submit=q('[data-save]'),grid=q('.closet-list'),footer=q('footer');
  const heading=q('.closet-heading'),title=q('h2'),back=q('form button');
  const toolbar=node('div','cp-search'),tabs=node('div','cp-tabs'),browser=node('div','cp-browser');
  const search=node('input'),group=node('select'),single=node('select'),sample=node('div','cp-preview');
  const tabButtons={},space='saved',own='uploads';
  const session=Symbol();dialog.session=session;
  const live=()=>dialog.open && dialog.session===session;
  const slotNames={...data.slots,outer:'外套',legwear:'腿部'};
  const labelFor=id=>garmentName(data,id) || '自制衣服';
  let records=[],uploads=[],worn=[],tab=space,editing=false,locked=false,newest='',source=null;

  async function act(action){
    if(locked || !live())return;
    locked=true;
    status.textContent='';
    try{await action();}
    catch(error){
      if(live())status.textContent=error.name==='QuotaExceededError'?'衣柜空间已满，未能保存':error.message || '衣柜读取失败，请重试';
    }finally{locked=false;}
  }
  const fits=(record,body)=>outfitFitsBody(data,record.figure.clothes,body,record.figure);
  const compatible=record=>['original','01','02'].filter(b=>fits(record,b));
  function shelf(record){
    if(record.kind==='outfit')return 'outfit';
    return garmentShelf(garmentTemplate(data,pieces(record.figure.clothes)[0],record.figure));
  }
  function readWork(){
    const state=get();worn=pieces(state.clothes);
    const ids=Object.keys(state.edits).filter(k=>state.edits[k].garmentArt).map(k=>k.split(':')[0]);
    uploads=uploadedGarments(state).map(garment=>{
      // Imports and copies can be the only surviving instance of an upload.
      const matches=id=>id.split('-copy-')[0]===garment.id;
      const id=worn.findLast(matches) || ids.find(matches);
      return {id,uploadId:garment.id,group:garment.art.group,record:{version:1,name:garment.name,kind:'item',figure:snapshot({[garment.slot]:id})}};
    }).reverse();
    collect.disabled=!worn.length;
  }
  async function full(entry){
    if(!entry.row)return entry.record;
    const record=await load(entry.row);
    if(entry.record.imageParts?.some(k=>!record.figure.edits[k]?.texture))throw Error('这件衣服缺少贴图，请先补回对应的媒体备份。');
    return record;
  }
  // An offscreen row must not decode any images or measure SVG bounds.
  const observer=new IntersectionObserver(changes=>{
    for(const {target,isIntersecting} of changes){
      if(!isIntersecting)continue;
      observer.unobserve(target);
      target.paint?.();
    }
  },{root:grid,rootMargin:'90px'});
  // Keep the browser's vertical scroll. Abandon the hold on motion and
  // ignore any compatibility click until the next press.
  let hold,blocked;
  function cancelHold(){
    if(!hold)return;
    clearTimeout(hold.timer);blocked=hold.line;hold=null;
  }
  function ask(line){
    cancelHold();
    if(locked || !live() || !line.isConnected)return;
    blocked=line;
    const entry=line.entry;
    requestClosetDeletion(entry,()=>act(async()=>{
      if(entry.row){
        await remove(entry.row);
        if(!live())return;
        records=records.filter(item=>item!==entry);
      }else readWork();
      observer.unobserve(line.querySelector('.cp-picture'));
      line.remove();
      if(!grid.childElementCount)render();
      status.textContent=entry.row?'已删除收藏「'+entry.record.name+'」':'已从当前作品删除「'+entry.record.name+'」，可以撤销。';
    }));
  }
  grid.onpointerdown=e=>{
    cancelHold();
    if(!e.isPrimary)return;
    blocked=null;
    const line=e.target.closest('.closet-entry');
    if(!line || locked || e.button!==0 || e.target.closest('.cp-action'))return;
    hold={line,id:e.pointerId,x:e.clientX,y:e.clientY,timer:setTimeout(()=>ask(line),550)};
  };
  grid.onpointermove=e=>{
    if(hold?.id===e.pointerId && Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>9)cancelHold();
  };
  grid.onpointerup=e=>{
    if(hold?.id===e.pointerId){clearTimeout(hold.timer);hold=null;}
  };
  grid.onpointercancel=grid.onpointerleave=grid.onlostpointercapture=grid.onscroll=cancelHold;
  grid.oncontextmenu=e=>{
    const line=e.target.closest('.closet-entry');
    if(!line || e.target.closest('.cp-action'))return;
    e.preventDefault();
    if(!hold && blocked!==line && e.pointerType!=='touch')ask(line);
  };
  grid.onkeydown=e=>{
    if(e.key==='Delete' && !e.repeat && e.target.closest('.closet-wear'))ask(e.target.closest('.closet-entry'));
  };
  function tile(entry){
    const {record}=entry,isUpload=!entry.row,look=record.kind==='outfit',bodies=compatible(record);
    const body=get().body,canWear=bodies.includes(body),already=isUpload && worn.includes(entry.id);
    const line=node('div','closet-entry'),picture=node('div','cp-picture');
    line.entry=entry;
    const use=button('','closet-wear',e=>act(async()=>{
      if(e.detail && blocked===line)return;
      const record=await full(entry);
      if(!live())return;
      if(!already)wear(record);
      dialog.close();
    }));
    use.setAttribute('aria-label','穿上'+record.name);
    use.title=record.name;use.disabled=!canWear;
    const label=look?pieces(record.figure.clothes).length+' 件 · 穿整套':(slotNames[shelf(record)] || '单件')+(already?' · 在穿':shelf(record)==='legwear'?' · 换上':' · 叠穿');
    const hint=canWear?label:bodies.length?'适用 '+bodies.map(bodyName).join('、'):'含不同体型衣物';
    if(!canWear)line.classList.add('cp-other-body');
    const text=node('span','cp-name',record.name),hintText=node('small','cp-kind',hint);
    use.append(picture,text,hintText);
    picture.paint=async()=>{
      try{
        const value=record.imageParts?.length?await full(entry):record;
        if(live() && picture.isConnected)picture.append(preview(value.figure,canWear?body:bodies[0] || '01'));
      }catch{
        if(live() && picture.isConnected)hintText.textContent='预览不可用';
      }
    };
    observer.observe(picture);
    const more=button('','cp-action',()=>act(async()=>{
      if(isUpload){edit(entry.record);return;}
      const value=await full(entry);if(!live())return;
      const blob=new Blob([JSON.stringify(value)],{type:'application/json'});
      await exportStudioFile('closet',blob,value.name+'.json');
    }));
    more.title=isUpload?'收藏':'导出';
    more.setAttribute('aria-label',more.title+record.name);
    more.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="'+(isUpload?'M5 3H19V22L12 17L5 22Z':'M10 3H14V11H19L12 18L5 11H10ZM3 16H6V19H18V16H21V22H3Z')+'"/></svg>';
    line.append(use,more);return line;
  }
  function render(){
    cancelHold();observer.disconnect();grid.replaceChildren();grid.scrollTop=0;
    const rows=tab===own?uploads:records;
    const term=search.value.trim().toLowerCase();
    const matches=rows.filter(({record})=>{
      const category=shelf(record);
      if(group.value && group.value!==category && group.value!==record.kind)return false;
      return !term || (record.name+' '+(slotNames[category] || '整套')).toLowerCase().includes(term);
    });
    if(matches.length){
      grid.append(...matches.map(tile));return;
    }
    const empty=node('div','cp-empty');
    const heading=rows.length?'没有找到这件衣服':tab===own?'还没有自制衣服':'衣柜里还没有收藏';
    const help=rows.length?'换个名字或分类找找看。':tab===own?'上传画在人体模板上的透明图片。':'收藏身上的单件或整套穿搭，下次可以直接穿上。';
    empty.append(illustration(true),node('h3','',heading),node('p','',help));
    if(rows.length)empty.append(button('清除筛选','',()=>switchTab(tab)));
    grid.append(empty);
  }
  function switchTab(value){
    tab=value;search.value='';group.replaceChildren(new Option('全部分类',''));
    note.textContent=tab===space?'轻点穿上，长按删除收藏。':'点书签收藏，长按从本作品删除。';
    if(tab===space)group.add(new Option('整套','outfit'));
    if(tab===space)group.add(new Option('单件','item'));
    const used=new Set((tab===space?records:uploads).map(e=>shelf(e.record)));
    for(const [key,label] of Object.entries(slotNames))if(used.has(key))group.add(new Option(label,key));
    for(const [key,btn] of Object.entries(tabButtons))btn.setAttribute('aria-pressed',String(key===tab));
    grid.setAttribute('aria-label',tab===space?'已收藏的衣服':'本作品自制衣服');
    render();
  }
  async function refresh(){
    const rows=await list();if(!live())return;
    records=rows.map(row=>({row,record:JSON.parse(row.data)}));
    const first=records.findIndex(entry=>entry.row.id===newest);
    if(first>0)records.unshift(records.splice(first,1)[0]);
    switchTab(tab);
  }

  function mode(value){
    editing=value;
    title.textContent=editing?(saveOutfit?'收藏整套穿搭':'放进衣柜'):'我的衣柜';
    submit.textContent=saveOutfit?'存入衣柜':'收藏';
    back.setAttribute('aria-label',editing && !saveOutfit?'返回衣柜':'返回选款');
    form.hidden=!editing;browser.hidden=footer.hidden=upload.hidden=editing;
    status.textContent='';
  }
  function current(){
    if(source)return source;
    const id=single.value,whole=kind.value==='outfit';
    const clothes=whole?get().clothes:{[garmentTemplate(data,id).slot]:id};
    return {version:1,kind:kind.value,figure:snapshot(clothes)};
  }
  function updateSample(){
    const record=current();
    single.hidden=Boolean(source) || kind.value==='outfit';
    name.value=(source?.name || (kind.value==='outfit'?'我的套装':labelFor(single.value))).slice(0,60);
    sample.replaceChildren(preview(record.figure,get().body,true));
  }
  function edit(record){
    source=record;
    kind.hidden=Boolean(source);
    kind.value=source?.kind || (worn.includes(activeId)?'item':'outfit');
    single.replaceChildren(...worn.map(id=>new Option(labelFor(id),id)));
    if(worn.includes(activeId))single.value=activeId;
    mode(true);updateSample();back.focus();
  }
  function exit(e){
    if(!editing || saveOutfit)return;
    e.preventDefault();mode(false);back.focus();
  }
  async function store(record,verb){
    const id=await save(record);
    if(!live())return;
    if(saveOutfit){saveOutfit=false;readWork();}
    newest=id;mode(false);tab=space;
    status.textContent=verb+'「'+record.name+'」';
    await refresh();back.focus();
  }
  submit.onclick=()=>act(async()=>{
    const value=name.value.trim();
    if(!value){status.textContent='给这件收藏起个名字吧。';name.focus();return;}
    await store({...current(),name:value},'已收藏');
  });
  file.value='';file.onchange=()=>act(async()=>{
    const selected=file.files[0];file.value='';if(!selected)return;
    const content=await selected.text();if(!live())return;
    let record;
    try{record=JSON.parse(content);}catch{throw Error('请选择从衣柜导出的 JSON 文件。');}
    await store(record,'已导入');
  });
  const collect=button('收藏当前穿着','cp-save',()=>act(()=>edit(null)));
  const upload=button('上传','cp-upload',()=>{
    const modal=document.getElementById('artworkDialog');
    const previous=new Set(uploads.map(e=>e.id));
    document.getElementById('openArtwork').click();
    if(!modal.open)return;
    modal.addEventListener('close',()=>{
      if(!live())return;
      readWork();switchTab(own);
      const added=uploads.find(e=>!previous.has(e.id));
      if(added){
        activeId=added.id;
        status.textContent='已穿上「'+added.record.name+'」。点书签可收藏到衣柜。';
      }
    },{once:true});
  });
  upload.setAttribute('aria-label','上传自制衣服');
  back.textContent='';back.onclick=exit;dialog.oncancel=exit;
  heading.replaceChildren(q('form'),title,upload);
  for(const [id,label] of [[space,'我的收藏'],[own,'自制衣服']]){
    tabButtons[id]=button(label,'',()=>{status.textContent='';switchTab(id);});
    tabs.append(tabButtons[id]);
  }
  search.type='search';search.placeholder='搜索衣服名称';search.setAttribute('aria-label','搜索衣服名称');
  group.setAttribute('aria-label','衣柜分类');group.onchange=render;search.oninput=render;
  single.setAttribute('aria-label','选择要收藏的单件');kind.onchange=single.onchange=updateSample;
  name.placeholder='收藏名称';
  const importLabel=footer.querySelector('.file-button');
  importLabel.replaceChildren('导入衣柜素材',file);
  footer.replaceChildren(importLabel,collect);
  toolbar.append(search,group);
  const note=node('p','cp-note');
  browser.append(tabs,toolbar,note,grid);
  form.replaceChildren(sample,kind,single,name,submit);
  dialog.replaceChildren(illustration(),heading,status,browser,form,footer);
  mode(false);dialog.showModal();
  dialog.addEventListener('close',()=>{
    cancelHold();observer.disconnect();grid.replaceChildren();sample.replaceChildren();
  },{once:true});
  // The studio shortcut snapshots just this outfit. Defer the inventory
  // and upload previews until the user actually arrives in the closet.
  if(saveOutfit && pieces(get().clothes).length){
    edit({version:1,kind:'outfit',name:'我的套装',figure:snapshot(get().clothes)});
    return;
  }
  saveOutfit=false;readWork();switchTab(space);act(refresh);
}
