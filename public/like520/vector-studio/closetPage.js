import {garmentName,garmentShelf,garmentTemplate,outfitFitsBody,wornStyles} from './figure.js';
import {uploadedGarments} from './customArtwork.js';
import {legSlots,visibleClothes} from './specialBody.js';
import {exportStudioFile,studioSignal} from './studioExport.js';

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
export function showCloset({data,get,activeId,saveOutfit,list,filter,organize,loadGroups,save,remove,requestClosetDeletion,snapshot,preview,load,wear}){
  const dialog=document.getElementById('personalCloset'),q=sel=>dialog.querySelector(sel);
  const name=q('[name=name]'),kind=q('[name=kind]'),status=q('[role=status]'),form=q('.closet-save');
  const file=q('[type=file]'),submit=q('[data-save]'),grid=q('.closet-list'),footer=q('footer');
  const heading=q('.closet-heading'),title=q('h2'),back=q('form button');
  const toolbar=node('div','cp-search'),tabs=node('div','cp-tabs'),browser=node('div','cp-browser');
  const search=node('input'),group=node('select'),single=node('select'),sample=node('div','cp-preview');
  const manager=node('section','cp-groups'),destination=node('select');
  manager.hidden=true;manager.setAttribute('aria-label','整理衣柜分类');
  destination.setAttribute('aria-label','收藏到分类');
  const manageButton=button('管理','cp-manage',()=>{if(!locked)manage();});
  manageButton.setAttribute('aria-label','管理分类');
  const tabButtons={},space='saved',own='uploads';
  const session=Symbol();dialog.session=session;
  const live=()=>dialog.open && dialog.session===session;
  const slotNames={...data.slots,outer:'外套',legwear:'腿部'};
  const labelFor=id=>garmentName(data,id) || '自制衣服';
  let categories=[],records=[],uploads=[],worn=[],tab=space,editing=false,locked=false,newest='',source=null;

  async function act(action){
    if(locked || !live())return;
    locked=true;
    status.textContent='';
    try{await action();}
    catch(error){
      if(live())status.textContent=error.name==='QuotaExceededError'?'衣柜空间已满，未能保存':error.message || '衣柜读取失败，请重试';
    }finally{locked=false;}
  }
  const available=record=>visibleClothes(get(),record.figure.clothes);
  const fits=(record,body)=>outfitFitsBody(data,available(record),body,record.figure);
  const compatible=record=>['original','01','02'].filter(b=>fits(record,b));
  function shelf(record){
    if(record.kind==='outfit')return 'outfit';
    return garmentShelf(garmentTemplate(data,pieces(record.figure.clothes)[0],record.figure));
  }
  function readWork(){
    const state=get();worn=pieces(visibleClothes(state));
    const ids=Object.keys(state.edits).filter(k=>state.edits[k].garmentArt).map(k=>k.split(':')[0]);
    uploads=uploadedGarments(state).filter(g=>!state.specialBody || !legSlots.includes(g.slot)).map(garment=>{
      // Imports and copies can be the only surviving instance of an upload.
      const matches=id=>id.split('-copy-')[0]===garment.id;
      const id=worn.findLast(matches) || ids.find(matches);
      // Keep just the fit metadata here. Cloning every upload's texture is
      // especially expensive when the user only visits their saved outfits.
      const figure={clothes:{[garment.slot]:id},edits:{[id+':whole']:{garmentArt:garment.art}}};
      return {id,uploadId:garment.id,group:garment.art.group,name:garment.name,kind:'item',
        shelfLabel:slotNames[garmentShelf(garment)],record:{version:1,name:garment.name,kind:'item',figure}};
    }).reverse();
    collect.disabled=!worn.length;
  }
  async function full(entry){
    if(!entry.row)return {...entry.record,figure:snapshot(entry.record.figure.clothes)};
    return load(entry.row);
  }
  // Cap concurrent reads and SVG layout. Leaving the viewport drops both
  // queued work and decoded previews, even during a fast filter change.
  const pending=new Set();
  let frame=0,painting=0;
  function schedule(){
    if(frame || !pending.size || painting>=2)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      for(const target of pending){
        pending.delete(target);
        if(!live() || !target.isConnected || !target.nearby)continue;
        painting++;
        target.paint().finally(()=>{painting--;schedule();});
        if(painting>=2)break;
      }
    });
  }
  const observer=new IntersectionObserver(changes=>{
    for(const {target,isIntersecting} of changes){
      if(!live() || !target.isConnected)continue;
      if(target.more){
        if(isIntersecting)target.more();
        continue;
      }
      target.nearby=isIntersecting;
      if(isIntersecting){
        if(!target.childElementCount)pending.add(target);
      }else{
        pending.delete(target);target.replaceChildren();
      }
    }
    schedule();
  },{root:grid,rootMargin:'90px'});
  function clearGrid(){
    cancelHold();observer.disconnect();pending.clear();cancelAnimationFrame(frame);frame=0;
    grid.replaceChildren();grid.scrollTop=0;
  }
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
    const label=look?pieces(available(record)).length+' 件 · 穿整套':(slotNames[shelf(record)] || '单件')+(already?' · 在穿':shelf(record)==='legwear'?' · 换上':' · 叠穿');
    const hint=canWear?label:bodies.length?'适用 '+bodies.map(bodyName).join('、'):'含不同体型衣物';
    if(!canWear)line.classList.add('cp-other-body');
    const text=node('span','cp-name',record.name),hintText=node('small','cp-kind',hint);
    use.append(picture,text,hintText);
    picture.paint=async()=>{
      try{
        const value=isUpload || record.imageParts?.length?await full(entry):record;
        if(live() && picture.isConnected && picture.nearby)picture.replaceChildren(preview(value.figure,canWear?body:bodies[0] || '01'));
      }catch{
        if(live() && picture.isConnected)hintText.textContent='预览不可用';
      }
    };
    observer.observe(picture);
    const more=button('','cp-action',()=>act(async()=>{
      if(isUpload){edit(await full(entry));return;}
      const value=await full(entry);if(!live())return;
      const blob=new Blob([JSON.stringify(value)],{type:'application/json'});
      await exportStudioFile('closet',blob,value.name+'.json');
    }));
    more.title=isUpload?'收藏':'导出';
    more.setAttribute('aria-label',more.title+record.name);
    more.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="'+(isUpload?'M5 3H19V22L12 17L5 22Z':'M10 3H14V11H19L12 18L5 11H10ZM3 16H6V19H18V16H21V22H3Z')+'"/></svg>';
    line.append(use,more);
    if(!isUpload){
      const move=button('','cp-action cp-move',()=>{if(!locked)manage(entry);});
      move.setAttribute('aria-label','整理「'+record.name+'」的分类');
      move.title=entry.category || '移到分类';
      move.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M2 6Q2 4 4 4H10L12 7H20Q22 7 22 9V18Q22 20 20 20H4Q2 20 2 18Z"/></svg>';
      if(entry.category)move.classList.add('filed');
      line.append(move);
    }
    return line;
  }
  const groupPrefix='group:';
  const activeCategory=()=>group.value.startsWith(groupPrefix)?group.value.slice(groupPrefix.length):undefined;
  function updateFilters(value){
    const choices=[new Option('全部分类','')];
    if(tab===space){
      choices.push(new Option('整套','outfit'),new Option('单件','item'));
      const mine=node('optgroup');mine.label='我的分类';
      mine.append(new Option('未分类',groupPrefix),...categories.map(label=>new Option(label,groupPrefix+label)));
      choices.push(mine);
    }
    const used=new Set((tab===space?records:uploads).map(e=>shelf(e.record)));
    for(const [key,label] of Object.entries(slotNames))if(used.has(key))choices.push(new Option(label,key));
    group.replaceChildren(...choices);
    if(value && Array.from(group.options).some(option=>option.value===value))group.value=value;
  }
  function closeManager(){
    manager.hidden=true;
    mode(false);render();back.focus();
  }
  function manage(target){
    cancelHold();
    manager.hidden=false;
    browser.hidden=footer.hidden=upload.hidden=true;
    title.textContent=target?'移到分类':'管理分类';
    back.setAttribute('aria-label','返回衣柜');
    status.textContent='';
    function commit(change){
      return act(async()=>{
        const selected=activeCategory();
        try{await organize(change);}
        catch(error){studioSignal('closet-failed');throw error;}
        studioSignal(({add:'closet-add',assign:'closet-assign',rename:'closet-rename',delete:'closet-delete'})[change.action]);
        if(!live())return;
        const groups=await loadGroups();
        if(!live())return;
        categories=groups.categories;
        for(const entry of records)entry.category=groups.assignments[entry.key] || '';
        const category=selected===change.name && change.action==='rename'?groupPrefix+change.newName.trim():group.value;
        updateFilters(category);
        if(target)closeManager();
        else manage();
        status.textContent=target?(change.name?'已移到「'+change.name.trim()+'」':'已移到未分类'):
          change.action==='delete'?'已删除分类，收藏已保留。':change.action==='rename'?'已更新分类名称。':'已新增分类。';
      });
    }
    function editor(label){
      const form=node('form','cp-group-row'),input=node('input');
      input.type='text';input.maxLength=24;input.placeholder=label?'分类名称':'新分类名称';
      input.setAttribute('aria-label',input.placeholder);input.value=label || '';
      const done=node('button','cp-submit',label?'保存':target?'新建并移入':'新建');
      done.type='submit';
      form.onsubmit=e=>{
        e.preventDefault();
        if(!input.value.trim()){status.textContent='请输入分类名称';input.focus();return;}
        commit(label?{action:'rename',name:label,newName:input.value}:{action:'add',name:input.value,id:target?.row.id});
      };
      form.append(input,done);
      if(label)form.append(button('取消','',()=>manage()));
      return form;
    }
    manager.replaceChildren();
    if(target)manager.append(node('p','cp-group-label',target.record.name));
    manager.append(editor());
    const counts=new Map();
    for(const {category} of records)counts.set(category,(counts.get(category)||0)+1);
    for(const label of target?['',...categories]:categories){
      const line=node('div','cp-group-row');
      const count=counts.get(label) || 0;
      const text=(label || '未分类')+' · '+count;
      if(target){
        const choose=button(text,'cp-group-choice',()=>commit({action:'assign',name:label,id:target.row.id}));
        choose.setAttribute('aria-pressed',String(target.category===label));
        line.append(choose);
      }else{
        const rename=button('改名','',()=>{
          const form=editor(label);
          line.replaceWith(form);form.querySelector('input').select();
        });
        const remove=button('删除','',()=>{
          const warning=node('p','cp-group-label','删除「'+label+'」？收藏将保留在未分类中。');
          const cancel=button('取消','',()=>manage());
          line.replaceChildren(warning,cancel,button('确认删除','cp-danger',()=>commit({action:'delete',name:label})));
          cancel.focus();
        });
        line.append(node('span','cp-group-label',text),rename,remove);
      }
      manager.append(line);
    }
    back.focus();
  }
  function render(){
    clearGrid();
    const rows=tab===own?uploads:records;
    const category=activeCategory(),kind=group.value;
    const filtered=category!==undefined || !kind?rows:rows.filter(({record})=>shelf(record)===kind || record.kind===kind);
    const matches=filter(filtered,{query:search.value,category});
    if(matches.length){
      let index=0;
      function append(){
        const batch=matches.slice(index,index+24);
        index+=batch.length;
        grid.append(...batch.map(tile));
        if(index===matches.length)return;
        const more=button('显示更多','cp-more',()=>{
          if(!more.isConnected)return;
          observer.unobserve(more);more.remove();append();
        });
        more.more=more.onclick;
        grid.append(more);observer.observe(more);
      }
      append();return;
    }
    const empty=node('div','cp-empty');
    const heading=rows.length?'没有找到这件衣服':tab===own?'还没有自制衣服':'衣柜里还没有收藏';
    const help=rows.length?'换个名字或分类找找看。':tab===own?'上传画在人体模板上的透明图片。':'收藏身上的单件或整套穿搭，下次可以直接穿上。';
    empty.append(illustration(true),node('h3','',heading),node('p','',help));
    if(rows.length)empty.append(button('清除筛选','',()=>switchTab(tab)));
    grid.append(empty);
  }
  function switchTab(value){
    tab=value;search.value='';manageButton.hidden=tab!==space;updateFilters();
    note.textContent=get().specialBody?'下装、鞋袜和腿部材质请切回普通双腿后查看。':tab===space?'轻点穿上，点击文件夹分类，长按删除。':'点击书签收藏，长按从本作品删除。';
    for(const [key,btn] of Object.entries(tabButtons))btn.setAttribute('aria-pressed',String(key===tab));
    grid.setAttribute('aria-label',tab===space?'已收藏的衣服':'本作品自制衣服');
    render();
  }
  async function refresh(){
    const index=await list();if(!live())return;
    categories=index.categories;
    records=index.rows.filter(({record})=>pieces(available(record)).length).map(row=>{
      const {record,category,kind,name,key}=row;
      return {row,record,key,name,kind,category,shelfLabel:slotNames[shelf(record)] || '整套'};
    });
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
    const clothes=whole?visibleClothes(get()):{[garmentTemplate(data,id).slot]:id};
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
    showDestination();
    mode(true);updateSample();back.focus();
  }
  function showDestination(){
    destination.hidden=!categories.length;
    destination.replaceChildren(new Option('未分类',''),...categories.map(label=>new Option(label,label)));
    destination.value=activeCategory() || '';
  }
  function exit(e){
    if(!manager.hidden){e.preventDefault();closeManager();return;}
    if(!editing || saveOutfit)return;
    e.preventDefault();mode(false);back.focus();
  }
  async function store(record,verb){
    const category=editing?destination.value:activeCategory();
    let id;
    try{id=await save(record,category);}
    catch(error){if(category)studioSignal('closet-failed');throw error;}
    if(category)studioSignal('closet-assign');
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
        status.textContent='已穿上「'+added.record.name+'」。点击书签可收藏到衣柜。';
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
  search.type='search';search.placeholder='搜索名称或分类';search.setAttribute('aria-label',search.placeholder);
  group.setAttribute('aria-label','衣柜分类');group.onchange=render;
  let searchFrame=0;
  search.oninput=()=>{
    cancelAnimationFrame(searchFrame);
    searchFrame=requestAnimationFrame(()=>{if(live())render();});
  };
  single.setAttribute('aria-label','选择要收藏的单件');kind.onchange=single.onchange=updateSample;
  name.placeholder='收藏名称';
  const importLabel=footer.querySelector('.file-button');
  importLabel.replaceChildren('导入衣柜素材',file);
  footer.replaceChildren(importLabel,collect);
  toolbar.append(search,group,manageButton);
  const note=node('p','cp-note');
  browser.append(tabs,toolbar,note,grid);
  form.replaceChildren(sample,kind,single,name,destination,submit);
  dialog.replaceChildren(illustration(),heading,status,browser,form,manager,footer);
  mode(false);dialog.showModal();
  dialog.addEventListener('close',()=>{
    cancelAnimationFrame(searchFrame);clearGrid();sample.replaceChildren();
  },{once:true});
  // The studio shortcut snapshots just this outfit. Defer the inventory
  // and upload previews until the user actually arrives in the closet.
  const visible=visibleClothes(get());
  if(saveOutfit && pieces(visible).length){
    edit({version:1,kind:'outfit',name:'我的套装',figure:snapshot(visible)});
    loadGroups().then(groups=>{
      if(!live() || !saveOutfit)return;
      categories=groups.categories;showDestination();
    }).catch(()=>{if(live())status.textContent='未能载入衣柜分类';});
    return;
  }
  saveOutfit=false;readWork();switchTab(space);act(refresh);
}
