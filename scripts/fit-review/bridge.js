// Appended only by the local review server. The production editor owns all
// hit testing, garment geometry, symmetry, layer order and undo gestures.
import {basewearItems} from './basewear.js';
import {figureLayer,figurePlane} from './figure.js';

async function openFitReview(){
  const response=await fetch('/api/fit');
  const saved=await response.json();
  if(!response.ok || saved.signature!==saved.base)throw Error('素材版本已变，请先核对上次调整');
  const templates=new Map([...figureData.clothes,...basewearItems].map(g=>[g.id,g]));
  const sessions=new Map();
  const fields={x:'左右',y:'高低',width:'宽',height:'高',angle:'角度',flipX:'翻转',layer:'层级',plane:'层面'};
  const defaults={x:0,y:0,width:100,height:100,angle:0,flipX:false};
  let busy=false,zoom=false;
  const nativeFrame=baseFrame;
  baseFrame=()=>zoom && scope==='all'?[66,-36,340,320]:nativeFrame();
  for(const body of studioBodies){
    const model=structuredClone(project);
    model.figure=switchProjectBody(figureData,model,body).figure;
    // The sailor outfit has non-neutral correction values of its own.
    const baseline=structuredClone(model.figure.edits);
    for(const row of saved.changes.filter(r=>r.body===body)){
      Object.assign(model.figure.edits[row.id] ??= {},row.edit);
    }
    sessions.set(body,{project:model,baseline,past:[],future:[],revision:0});
  }
  function changes(){
    const rows=[];
    for(const [body,session] of sessions){
      const state=(body===activeBody()?project:session.project).figure;
      for(const [id,values] of Object.entries(state.edits)){
        const [garment,key]=id.split(':'),item=templates.get(garment);
        const part=item?.parts.find(p=>p.key===key);
        if(!part)continue; // Ignore body, trim, uploads and temporary copies.
        const original=session.baseline[id] || {};
        const source={...part,id,slot:item.slot};
        const neutral={...defaults,layer:figureLayer(source,{edits:{}},[]),plane:figurePlane(source,{edits:{}})};
        const edit={};
        for(const k of Object.keys(fields)){
          const value=values[k] ?? neutral[k];
          if(value!==(original[k] ?? neutral[k]))edit[k]=value;
        }
        if(Object.keys(edit).length)rows.push({body,id,garment,edit});
      }
    }
    return rows.sort((a,b)=>(a.body+a.id).localeCompare(b.body+b.id));
  }
  function selectBody(body){
    const current=sessions.get(activeBody());
    Object.assign(current,{project,past,future,revision});
    ({project,past,future,revision}=sessions.get(body));
    figureUI.cancel();gesture=null;drag=null;stopMulti();scope='all';interactive=false;
    const group=document.querySelector('[data-clothing-slot][aria-pressed=true]')?.dataset.clothingSlot || 'headwear';
    changeCategory('clothes');syncHistory();
    document.querySelector('[data-clothing-slot="'+group+'"]')?.click();
    for(const b of document.querySelectorAll('[data-fit-body]'))b.setAttribute('aria-pressed',String(b.dataset.fitBody===body));
  }
  // Keep the first view in the headwear shelf even if the preview wears a coat.
  const first=activeBody();
  project=sessions.get(first).project;
  selectBody(first);
  document.querySelector('[data-clothing-slot="headwear"]')?.click();
  for(const b of document.querySelectorAll('[data-fit-body]'))b.onclick=()=>selectBody(b.dataset.fitBody);
  $('fit-zoom').onclick=()=>{
    zoom=!zoom;
    $('fit-zoom').setAttribute('aria-pressed',String(zoom));
    $('fit-zoom').textContent=zoom?'看全身':'看头部';
    scope='all';resetCamera();renderStage();
  };
  const state=$('fit-state');
  let last=JSON.stringify(changes());
  function update(){
    const rows=changes(),pending=JSON.stringify(rows)!==last;
    $('fit-list').textContent='改动 '+rows.length;
    $('fit-save').disabled=busy || !pending;
    state.classList.toggle('pending',pending);
    state.textContent=busy?'保存中…':pending?'未保存':saved.revision?'已保存':'拖动单品调整位置';
    return pending;
  }
  // Figure edits are immutable. Compare placements only after a gesture,
  // never on every frame of dragging or when a thumbnail becomes visible.
  const schedule=()=>requestAnimationFrame(update);
  for(const type of ['pointerup','pointercancel','change','click','keyup'])window.addEventListener(type,schedule,true);
  window.addEventListener('beforeunload',e=>{if(update()){e.preventDefault();e.returnValue='';}});
  $('fit-list').onclick=()=>{
    const host=$('fit-rows');host.replaceChildren();
    for(const {body,id,garment,edit} of changes()){
      const item=templates.get(garment),part=item.parts.find(p=>id===garment+':'+p.key);
      const row=document.createElement('div'),label=document.createElement('span'),details=document.createElement('small');
      label.textContent=body+' · '+item.name+(part.key==='whole'?'':' · '+part.name);
      details.textContent=Object.entries(edit).map(([k,v])=>fields[k]+' '+(typeof v==='number'?+v.toFixed(2):({front:'身前',back:'身后',clothes:'衣物',true:'是',false:'否'})[v])).join('  ');
      const restore=document.createElement('button');
      restore.textContent='还原';
      restore.onclick=()=>{
        $('fit-details').close();
        if(body!==activeBody())selectBody(body);
        remember();
        const session=sessions.get(body),edits={...project.figure.edits},values={...edits[id]};
        for(const k of Object.keys(edit)){
          const initial=session.baseline[id]?.[k];
          if(initial===undefined)delete values[k];else values[k]=initial;
        }
        edits[id]=values;
        project.figure={...project.figure,edits};
        refreshEditor();update();
      };
      label.append(details);row.append(label,restore);host.append(row);
    }
    if(!host.childElementCount)host.textContent='还没有位置改动';
    $('fit-details').showModal();
  };
  async function save(){
    if(busy || !update())return;
    const rows=changes();
    busy=true;update();
    try{
      const res=await fetch('/api/fit',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({base:saved.base,revision:saved.revision,changes:rows})});
      const result=await res.json();
      if(!res.ok)throw Error(result.error || '保存失败');
      saved.revision=result.revision;last=JSON.stringify(rows);
      message('已保存 '+rows.length+' 个部件的位置');
    }catch(error){message(error.message+'，请保留当前页面');}
    finally{busy=false;update();}
  }
  $('fit-save').onclick=save;
  window.addEventListener('keydown',e=>{
    if((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='s'){
      e.preventDefault();e.stopImmediatePropagation();save();
    }
  },true);
  update();
}
if(catalog){
  document.querySelector('main').inert=true;
  try{await openFitReview();document.querySelector('main').inert=false;}
  catch(error){$('fit-state').textContent=error.message;console.error(error);}
}
