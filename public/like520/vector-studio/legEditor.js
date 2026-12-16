import {glassStyle} from './glassLeg.js';
import {removeWorn} from './personalCloset.js';
import {wornStyles} from './figure.js';

export function createLegEditor({get,set,render,button,select,show,downloadGarmentStyle}){
  let focus='both',owner;
  return (current,template)=>{
    const id=current.garment,left=id+':left',right=id+':right';
    if(owner!==id){owner=id;focus='both';}
    const state=get(),wear=state.edits[left]?.removed?'right':state.edits[right]?.removed?'left':'both';
    const target=wear==='both'?focus:wear;
    const keys=target==='both'?[left,right]:[id+':'+target];
    const source=target==='right'?template.parts[1]:template.parts[0];
    const style=glassStyle(source,state.edits[keys[0]]);
    const box=document.createElement('section');
    box.className='leg-editor';box.setAttribute('aria-label','玻璃腿');
    const header=document.createElement('div');header.className='figure-tools';
    const title=document.createElement('h2');title.textContent=template.name;
    const reset=button('还原款式',()=>{
      const state=get(),edits={...state.edits};
      for(const key of keys){
        const edit={...edits[key]};delete edit.glass;delete edit.color;
        if(Object.keys(edit).length)edits[key]=edit;else delete edits[key];
      }
      set({...state,edits});render(false);show();
    });
    reset.title='仅还原正在调整的腿部配色和内容';
    header.append(title,reset,button('导出款式',()=>downloadGarmentStyle(id,'legwear')));box.append(header);
    function row(label){
      const group=document.createElement('div'),caption=document.createElement('span');
      group.className='glass-row';group.setAttribute('role','group');group.setAttribute('aria-label',label);
      caption.textContent=label;group.append(caption);box.append(group);return group;
    }
    function options(label,items,value,apply){
      const group=row(label);
      for(const [key,text] of items)group.append(button(text,()=>{if(key!==value)apply(key);},key===value));
      return group;
    }
    function update(field,value,record=true){
      const state=get(),edits={...state.edits};
      let changed=false;
      for(const key of keys){
        const previous=edits[key],piece=template.parts.find(p=>id+':'+p.key===key);
        if(glassStyle(piece,previous)[field]===value)continue;
        edits[key]=field==='color'?{...previous,color:value}:{...previous,glass:{...previous?.glass,[field]:value}};
        changed=true;
      }
      if(changed){set({...state,edits},record);render(false);}
      return changed;
    }
    const wearAt=options('穿在',[['both','双腿'],['left','左腿'],['right','右腿']],wear,side=>{
      const state=get(),edits={...state.edits};
      for(const key of [left,right]){
        const edit={...edits[key]};
        if(side!=='both' && key!==id+':'+side)edit.removed=true;else delete edit.removed;
        if(Object.keys(edit).length)edits[key]=edit;else delete edits[key];
      }
      focus='both';set({...state,edits});select(side==='right'?right:left,false,true);
    });
    if(wornStyles(state.clothes.sock).length){
      const socks=button('脱下袜子',()=>{
        const figure=get();
        set(removeWorn(figure,new Set(wornStyles(figure.clothes.sock))));
        render(false);show();
      });
      socks.className='glass-socks';wearAt.append(socks);
    }
    if(wear==='both')options('调整',[['both','一起'],['left','左侧'],['right','右侧']],focus,side=>{
      focus=side;select(side==='right'?right:left,false,true);
    });
    const other=glassStyle(template.parts[1],state.edits[right]);
    const mixed=target==='both' && style.mode!==other.mode;
    options('内容',[['clear','空瓶'],['water','液体'],['flowers','花朵'],['garden','花与水']],mixed?'':style.mode,value=>{
      update('mode',value);show();
    });
    const hasWater=mixed || ['garden','water'].includes(style.mode);
    const colors=row('配色');
    function field(key,label,type,group){
      const input=document.createElement('input'),wrap=document.createElement('label');
      input.type=type;input.value=style[key];input.setAttribute('aria-label',label);
      let recorded=false;
      const output=document.createElement('output');
      const sync=()=>{output.value=input.value+'%';};
      if(type==='range'){
        input.min=0;input.max=100;input.step=1;sync();
        group.classList.add('glass-range');group.append(input,output);
      }else{
        input.dataset.figureColor='';input.dataset.colorOwner=id+':'+target;
        wrap.append(label,input);group.append(wrap);
      }
      const apply=()=>{
        sync();
        if(update(key,type==='range'?Number(input.value):input.value,!recorded))recorded=true;
      };
      input.oninput=apply;
      input.onchange=()=>{apply();recorded=false;};
      input.onblur=()=>{recorded=false;};
    }
    field('color',hasWater?'水色':'玻璃色','color',colors);
    if(mixed || ['garden','flowers'].includes(style.mode))field('petal','花色','color',colors);
    if(hasWater)field('level','液位','range',row('液位'));
    field('opacity','不透明度','range',row('不透明度'));
    return box;
  };
}
