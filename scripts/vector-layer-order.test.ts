// @vitest-environment jsdom
import {resolve} from 'node:path';
import {expect,it,vi} from 'vitest';

const studio=(file:string)=>import(resolve('public/like520/vector-studio',file+'.js').replaceAll('\\','/'));
const ids=['cloth-10:whole','cloth-11:whole','cloth-12:whole','cloth-72:whole'];
const bow=ids[2];
const data={
  bodies:{},
  clothes:['collar','collar','bow','bag','back','headwear'].map((slot,i)=>({
    id:'cloth-'+[10,11,12,72,76,29][i],slot,parts:[{key:'whole',bounds:[0,0,10,10]}],
  })),
};

// Exercise the real list and callbacks: displaying front first must not
// reverse the back-to-front stack captured by the four movement buttons.
async function outfit(overrides:Record<string,unknown>={},trims:unknown[]=[]){
  const {trimEditor}=await studio('trimEditor');
  const {figureParts,readFigure}=await studio('figure');
  let state=readFigure({
    body:'original',trims,clothes:{collar:['cloth-10','cloth-11'],bow:'cloth-12',bag:'cloth-72',headwear:'cloth-29',back:'cloth-76'},
    edits:{[bow]:{color:'#986442',x:7},'cloth-29:whole':{layer:23},...overrides},
  });
  const panel=document.createElement('div');
  const show=()=>{
    panel.replaceChildren();
    editor.layers(panel,figureParts(data,state).find((part:{id:string})=>part.id===bow));
  };
  const editor=trimEditor({
    data,get:()=>state,set:(next:unknown)=>{state=next;},show,render:()=>{},
    button:(name:string,fn:()=>void)=>{
      const b=document.createElement('button');b.textContent=name;b.onclick=fn;return b;
    },
  });
  const list=()=>Array.from(panel.querySelectorAll<HTMLElement>('[data-layer-part]'),el=>el.dataset.layerPart);
  const click=(name:string)=>{
    const b=Array.from(panel.querySelectorAll('button')).find(btn=>btn.textContent===name)!;
    expect(b.disabled).toBe(false);
    b.click();
    return list();
  };
  const reopen=()=>{state=readFigure(JSON.parse(JSON.stringify(state)));show();return list();};
  show();
  return {list,click,reopen,get:()=>state};
}

it('移动领结时只改选中的层，连续换层与重新打开均保留其他衣物的次序',async()=>{
  const {list,click,reopen,get}=await outfit();
  const [a,b,c,d]=ids;
  expect(list()).toEqual([d,c,b,a]);
  expect(click('上移一层')).toEqual([c,d,b,a]);
  expect(click('下移一层')).toEqual([d,c,b,a]);
  expect(click('下移一层')).toEqual([d,b,c,a]);
  expect(reopen()).toEqual([d,b,c,a]);
  expect(click('置底')).toEqual([d,b,a,c]);
  expect(click('置顶')).toEqual([c,d,b,a]);
  expect(reopen()).toEqual([c,d,b,a]);
  expect(get().edits).toEqual({[bow]:{color:'#986442',x:7,layer:expect.any(Number)},'cloth-29:whole':{layer:23}});
});

it('相同层级的衣服之间也能插入领结，身体后面和整个形象前面仍互相独立',async()=>{
  const [a,b,c,d]=ids;
  const {click,reopen,get}=await outfit({[a]:{layer:20},[b]:{layer:20}});
  expect(click('下移一层')).toEqual([d,b,c,a]);
  expect(reopen()).toEqual([d,b,c,a]);
  expect(click('整个形象前面')).toContain('cloth-29:whole');
  expect(click('身体后面')).toContain('cloth-76:whole');
  expect(click('衣服之间')).toEqual([d,b,c,a]);
  expect(get().edits['cloth-29:whole']).toEqual({layer:23});
  expect(get().edits['cloth-76:whole']).toBeUndefined();
});

it('领结与附着的辅料可以独立交换前后，辅料仍安装在原来的领结上',async()=>{
  // Geometry is immaterial here. jsdom lacks the DOMMatrix used to mount a button.
  vi.stubGlobal('DOMMatrix',class {
    translate(){return this;}
    rotate(){return this;}
    scale(){return this;}
    multiply(){return this;}
  });
  try{
    const trim={id:'trim-1',kind:'button',host:bow,points:[[3,4]]};
    const {list,click,reopen,get}=await outfit({},[trim]);
    const [a,b,c,d]=ids;
    expect(list()).toEqual([d,'trim-1:whole',c,b,a]);
    expect(click('上移一层')).toEqual([d,c,'trim-1:whole',b,a]);
    expect(reopen()).toEqual([d,c,'trim-1:whole',b,a]);
    expect(get().trims).toEqual([trim]);
  }finally{vi.unstubAllGlobals();}
});
