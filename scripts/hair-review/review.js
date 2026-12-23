const $ = id => document.getElementById(id);
const labels = {fronthair:'前发', earhair:'耳发', back1:'头顶', back2:'发尾', tuft:'呆毛'};
const slots = Object.keys(labels);
export const preferences = ['hairBase','hairColor','hairPieceColors','hairOutlines','groupOutlines','outlineStyles',
  'rearHairLight','hairHighlights','hairShineStyle','hairShineColor','hairShineOpacity','hairGradient','hairGradientStrength','hairGradientColor'];
const num = i => String(i+1).padStart(2,'0');
// The studio reorders adjustment fields on restore. Only stacked layers
// use object insertion order to determine which piece is on top.
export function same(a,b) {
  if (a===b) return true;
  if (!a || !b || typeof a!=='object' || typeof b!=='object' || Array.isArray(a)!==Array.isArray(b)) return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length &&
    keys.every(k=>Object.hasOwn(b,k) && same(a[k],b[k])) &&
    extraLayers(a).join(',')===extraLayers(b).join(',');
}
const text = (tag,content) => {
  const node = document.createElement(tag);
  node.textContent = content;
  return node;
};
const partDiff = (origin,row) => slots.filter(slot => origin[slot] !== row.after[slot]);
const extraLayers = edits => Object.keys(edits || {}).filter(key=>key.startsWith('extra-'));

export async function mountHairReview(editor) {
  // The native bottom sheet reserves most of a narrow window for its
  // own navigation. Our preview and inspector stack in normal flow.
  for (const sheet of document.styleSheets) {
    if (!sheet.href || !/\/studio(?:-layout)?\.css$/.test(sheet.href)) continue;
    for (const rule of sheet.cssRules) {
      if (rule instanceof CSSMediaRule && rule.conditionText.includes('max-width')) rule.media.mediaText='not all';
    }
  }
  const {defaults,defaultEdits,baseProject,partName} = editor;
  const state = await fetch('/api/hair').then(r => r.json());
  if (!same(defaults,state.defaults) || !same(defaultEdits,state.defaultEdits)) throw Error('请重启工作台服务并刷新页面');
  if (state.base !== state.signature) throw Error('原始预设版本已更新，请先核对保存的调整');
  const baseline = defaults.map((after,index)=>({index,after,edits:defaultEdits[index],preview:{}}));
  const rows = structuredClone(baseline);
  for (const {index,after,edits,preview} of state.changes) rows[index]={index,after,edits,preview};
  let saved = structuredClone(rows);
  let selected = -1, onlyEdited = false, saving = false, message = '', compare = null;
  const changed = row => !same(row, baseline[row.index]);
  const dirty = row => !same(row, saved[row.index]);
  const cards = [];
  const main = document.querySelector('main');
  main.prepend($('review-catalog'));
  document.querySelector('.workspace').prepend($('review-current'));
  document.querySelector('.workspace').append($('review-summary'));
  $('categories').after($('review-tools'));
  $('styleTitle').before($('review-style-head'));
  $('review-style-head').prepend($('styleTitle'));
  $('review-style-head').after($('review-stack-tip'));
  $('hairSelection').prepend($('review-layers'));
  $('hairLibrary').querySelector('h2').textContent='单片库';
  let stacking=false;
  function stackMode(on) {
    stacking=on;
    $('review-replace').setAttribute('aria-pressed',String(!on));
    $('review-stack').setAttribute('aria-pressed',String(on));
    $('stylePanel').classList.toggle('review-stacking',on);
    $('review-stack-tip').hidden=!on;
  }
  $('review-stack').onclick=()=>stackMode(true);
  $('review-replace').onclick=()=>stackMode(false);
  $('styles').addEventListener('click',event=>{
    const card=event.target.closest('button[data-style]');
    if (!stacking || !card) return;
    event.stopPropagation();
    editor.stackStyle(card.dataset.style);
    capture();
  },true);
  const layersTab=$('review-tools').querySelector('[data-panel=layers]');
  let previousLayers='';
  function renderLayers(row) {
    const id=row.after[editor.active()], edits=row.edits[id];
    const keys=extraLayers(edits).reverse();
    // Preserve focus and scroll position while editing a stacked piece.
    const token=JSON.stringify([id,keys.map(key=>[key,edits[key].source,edits[key].shapeKey,
      edits[key].visible,edits[key].mirrorFrame])]);
    if (token===previousLayers) return;
    previousLayers=token;
    $('review-layers').hidden=!keys.length;
    layersTab.textContent=keys.length?'发片 +'+keys.length:'发片';
    $('review-layer-list').replaceChildren(...keys.map((key,i)=>{
      const entry=document.createElement('div');
      const edit=edits[key], name=partName(edit.source)+' · '+editor.layerName(key);
      const action=(type,label)=>{
        const button=text('button',label);
        button.setAttribute('aria-label',label+' '+name);
        button.dataset.action=type;
        button.onclick=()=>{editor.editLayer(key,type);capture();};
        return button;
      };
      const adjust=action('adjust',name);
      adjust.title='微调 '+name;
      adjust.setAttribute('aria-label',adjust.title);
      const raise=action('raise','置顶');
      raise.disabled=!i;
      entry.classList.toggle('muted',edit.visible===false);
      entry.append(adjust, action('toggle',edit.visible===false?'显示':'隐藏'),raise,action('remove','移除'));
      return entry;
    }));
  }
  $('review-name').title = '点击修改组合名称';
  $('reset').textContent='还原造型';
  $('reset').setAttribute('aria-label','还原造型');
  $('reset').addEventListener('click',()=>{
    $('resetDialog').querySelector('h2').textContent='还原第 '+num(selected)+' 套的造型？';
    $('resetDialog').querySelector('p').textContent='只还原这套发型的组合和发片调整，保留名称。还原后可以撤销，点击保存调整后才会写入本机。';
  });
  $('resetDialog').addEventListener('close',capture);
  // Native history, base assets and hair editing controls are shared
  // with the studio. No gallery click overwrites another look's edits.
  const observer = new IntersectionObserver(entries => {
    for (const {target,isIntersecting} of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      queuePreview(Number(target.dataset.index));
    }
  }, {root:$('review-grid'), rootMargin:'120px'});
  const pending = new Set();
  let frame;
  function queuePreview(index) {
    pending.add(index);
    if (!frame) frame = requestAnimationFrame(drawNext);
  }
  function drawNext() {
    const index = pending.values().next().value;
    pending.delete(index);
    const card = cards[index];
    if (!card.hidden) card.firstChild.replaceChildren(editor.preview(rows[index]));
    frame = pending.size ? requestAnimationFrame(drawNext) : null;
  }
  function renderCard(row) {
    const card = cards[row.index];
    const title = row.after.name || defaults[row.index].name;
    card.setAttribute('aria-pressed',String(row.index === selected));
    card.setAttribute('aria-label',num(row.index)+' '+title);
    card.title = title;
    card.querySelector('b').textContent=title;
    card.dataset.state = dirty(row) ? 'draft' : changed(row) ? 'saved' : '';
  }
  function filter() {
    let count = 0;
    const q = $('review-search').value.trim().toLowerCase();
    for (const row of rows) {
      const card = cards[row.index];
      const words = [num(row.index),row.after.name,defaults[row.index].name].join(' ').toLowerCase();
      card.hidden = !words.includes(q) || (onlyEdited && !changed(row) && !dirty(row));
      if (!card.hidden) {
        count++;
        if (!card.firstChild.childElementCount) observer.observe(card);
      }
    }
    $('review-count').textContent=count+' 套';
    $('review-empty').hidden = !!count;
  }
  function refresh() {
    const row = rows[selected], total = rows.filter(dirty).length;
    const badge = $('review-status');
    badge.textContent = saving ? '正在保存…' : message || (total ? total+' 套待保存' : state.revision ? '已保存到本机 · 第 '+state.revision+' 版' : '本机编辑 · 尚无改动');
    badge.classList.toggle('pending', !!total);
    $('review-save').disabled = saving || !total;
    $('review-diff').textContent = '查看改动 ('+rows.filter(changed).length+')';
    $('review-edited').textContent = '已调整 '+rows.filter(changed).length;
    const warnings = [];
    if (!row.after.fronthair || !row.after.back1) warnings.push('缺少前发或头顶');
    for (const group of [slots.slice(0,2), slots.slice(2)]) {
      const duplicate = rows.find(other => other !== row && group.every(key=>{
        const id=row.after[key];
        return id===other.after[key] && same(row.edits[id],other.edits[id]);
      }));
      if (duplicate) warnings.push((group.length===2?'前':'后')+'发与 '+num(duplicate.index)+' 相同');
    }
    if (rows.some(other=>other!==row && other.after.name===row.after.name)) warnings.push('名称重复');
    $('review-note').textContent = warnings.length ? warnings.join(' · ')+'，可先保存' : '点下方部位切换款式，拖动画布上的发片微调';
    $('review-note').classList.toggle('warning',!!warnings.length);
    for (const b of $('review-parts').children) {
      const key=b.dataset.key, id=row.after[key];
      const extra=extraLayers(row.edits[id]).length;
      b.querySelector('b').textContent=partName(id)+(extra?' +'+extra:'');
      b.title=partName(id);
      b.setAttribute('aria-pressed',String(editor.active()===key));
      b.classList.toggle('modified',defaults[selected][key]!==id || !same(row.edits[id],baseline[selected].edits[id]));
    }
    renderLayers(row);
    renderCard(row);
  }
  function capture() {
    if (selected<0) return;
    const p = editor.model();
    const after = {name:$('review-name').value.trim()};
    const edits = {}, preview = {};
    for (const key of slots) {
      const id = after[key] = p.selected[key] ?? null;
      if (id && p.edits[id] && Object.keys(p.edits[id]).length) edits[id]=structuredClone(p.edits[id]);
    }
    for (const key of preferences) {
      if (p[key]!==undefined && !same(p[key],baseProject[key])) preview[key]=structuredClone(p[key]);
    }
    const row = {index:selected,after,edits,preview};
    if (!same(rows[selected],row)) {
      message=''; rows[selected]=row;
      queuePreview(selected);
      filter();
    }
    refresh();
  }
  function stopCompare() {
    if (!compare) return;
    compare.remove();compare=null;
    $('stage').style.removeProperty('visibility');
    $('review-compare').textContent='按住看原版';
    document.body.classList.remove('comparing');
  }
  function select(index,scroll=false) {
    stopCompare();
    document.body.classList.remove('catalog-open');
    if (index===selected) return;
    capture();
    stackMode(false);
    const prev=selected;
    selected=index;
    if (prev>=0) renderCard(rows[prev]);
    const row=rows[index];
    $('review-number').textContent=num(index);
    $('review-name').value=row.after.name;
    editor.selectLook(index,row,baseline[index]);
    if (scroll) cards[index].scrollIntoView({block:'nearest'});
    refresh();
  }
  for (const row of rows) {
    const button = document.createElement('button');
    button.dataset.index=row.index;
    button.append(document.createElement('div'),text('small',num(row.index)),text('b',row.after.name));
    button.onclick=()=>select(row.index);
    cards.push(button);
    $('review-grid').append(button);
    renderCard(row);
  }
  const empty = text('p','没有相符的发型');
  empty.id='review-empty';
  $('review-grid').append(empty);
  for (const key of slots) {
    const button = document.createElement('button');
    button.dataset.key=key;
    button.append(text('span',labels[key]),text('b',''));
    button.onclick=()=>{editor.choose(key,true);refresh();};
    $('review-parts').append(button);
  }
  function step(direction) {
    for (let i=1;i<=rows.length;i++) {
      const index=(selected+direction*i+rows.length)%rows.length;
      if (!cards[index].hidden) {select(index,true);break;}
    }
  }
  $('review-next').onclick=()=>step(1);
  $('review-prev').onclick=()=>step(-1);
  $('review-search').oninput=filter;
  for (const value of [true,false]) {
    $(value?'review-edited':'review-all').onclick=()=>{
      onlyEdited=value;
      $('review-edited').setAttribute('aria-pressed',String(value));
      $('review-all').setAttribute('aria-pressed',String(!value));
      filter();
    };
    $(value?'review-face':'review-full').onclick=()=>{
      $('review-face').setAttribute('aria-pressed',String(value));
      $('review-full').setAttribute('aria-pressed',String(!value));
      editor.zoom(value);
    };
  }
  $('review-open').onclick=()=>document.body.classList.toggle('catalog-open');
  $('review-close').onclick=()=>document.body.classList.remove('catalog-open');
  for (const button of $('review-tools').children) button.onclick=()=>editor.openPanel(button.dataset.panel);
  const before=$('review-compare');
  function startCompare() {
    if (compare) return;
    compare=editor.preview(baseline[selected],true);
    compare.id='review-original';
    $('stage').after(compare);
    $('stage').style.visibility='hidden';
    document.body.classList.add('comparing');
    before.textContent='原始组合';
  }
  before.onpointerdown=e=>{before.setPointerCapture(e.pointerId);startCompare();};
  before.onlostpointercapture=before.onpointerup=before.onpointercancel=stopCompare;
  before.onkeydown=e=>{if ([' ','Enter'].includes(e.key))startCompare();};
  before.onkeyup=before.onblur=stopCompare;
  window.addEventListener('blur',stopCompare);
  $('review-diff').onclick=()=>{
    capture();
    const list=$('review-list');
    list.replaceChildren();
    rows.filter(row=>changed(row)||dirty(row)).forEach(row=>{
      const old=defaults[row.index];
      const details=partDiff(old,row).map(k=>labels[k]+' '+partName(old[k])+' → '+partName(row.after[k]));
      if (old.name!==row.after.name) details.unshift(old.name+' → '+row.after.name);
      for(const slot of slots){
        const id=row.after[slot];
        if(!id)continue;
        const edits=row.edits[id] || {}, prior=baseline[row.index].edits[id] || {};
        if(same(edits,prior))continue;
        const extras=extraLayers(edits);
        const keys=new Set([...Object.keys(prior),...Object.keys(edits)]);
        const total=[...keys].filter(k=>!k.startsWith('extra-') && !same(edits[k],prior[k])).length;
        if(total)details.push(partName(id)+' · '+total+' 处分片调整');
        if(!same(extras,extraLayers(prior)) || extras.some(k=>!same(edits[k],prior[k]))) {
          details.push(partName(id)+(extras.length?' 叠加 '+extras.length+' 片（'+extras.map(k=>
            partName(edits[k].source)+(edits[k].visible===false?' 已隐藏':'')).join('、')+'）':' 已移除叠加发片'));
        }
      }
      if(Object.keys(row.preview).length)details.push('预览参数有改动');
      const item=text('button','');
      item.append(text('b',num(row.index)+'  '+row.after.name+(dirty(row)?' · 待保存':' · 已保存')),
        text('small',details.join('，')||'还原默认'));
      item.onclick=()=>{$('review-deltas').close();select(row.index,true);};
      list.append(item);
    });
    if(!list.children.length)list.append(text('p','还没有改动'));
    $('review-deltas').showModal();
  };
  $('review-cancel').onclick=()=>$('review-deltas').close();
  async function save() {
    capture();
    if(saving || !rows.some(dirty))return;
    const invalid=rows.find(row=>!row.after.name);
    if(invalid){select(invalid.index,true);$('review-name').focus();message='请填写发型名称';refresh();return;}
    saving=true;refresh();
    const snapshot=structuredClone(rows);
    try {
      const response=await fetch('/api/hair',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({base:state.base,revision:state.revision,changes:snapshot.filter(changed)})});
      const result=await response.json();
      if(!response.ok)throw Error(result.error || '未能保存');
      state.revision=result.revision;
      saved=snapshot;
      message='';
      rows.forEach(renderCard);filter();
    } catch (error) {
      message=error instanceof TypeError?'本地服务未连接，请保留此页重试':error.message;
    } finally {saving=false;refresh();}
  }
  $('review-save').onclick=save;
  document.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();save();}
  });
  // Sample after discrete actions. Never serialize the model on pointermove.
  let timer=0;
  for (const type of ['input','click','pointerup','keyup','change','pointercancel']) {
    document.addEventListener(type,()=>{clearTimeout(timer);timer=setTimeout(capture,70);},true);
  }
  window.addEventListener('beforeunload',e=>{
    capture();
    if(saving || rows.some(dirty)){e.preventDefault();e.returnValue='';}
  });
  select(0);filter();
}
