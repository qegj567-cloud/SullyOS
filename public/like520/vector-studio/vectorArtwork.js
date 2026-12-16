// Static SVG is an image in a saved project. Rebuild the supported drawing
// vocabulary before displaying it, including when it comes from a JSON pack.
const ns='http://www.w3.org/2000/svg',prefix='data:image/svg+xml;base64,';
const words=s=>new Set(s.split(/\s+/));
const elements=words('svg g defs symbol use path rect circle ellipse line polyline polygon linearGradient radialGradient stop clipPath mask pattern image filter feGaussianBlur feFlood feComposite feMerge feMergeNode feComponentTransfer feFuncA feOffset feColorMatrix feBlend');
const paints=words('color fill stroke fill-rule clip-rule fill-opacity stroke-opacity opacity stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset vector-effect stop-color stop-opacity flood-color flood-opacity clip-path mask mask-type filter display visibility overflow color-interpolation color-interpolation-filters shape-rendering paint-order');
const attrs=words('id viewBox preserveAspectRatio d points pathLength transform x y width height x1 x2 y1 y2 cx cy r rx ry fx fy fr offset gradientUnits gradientTransform spreadMethod clipPathUnits maskUnits maskContentUnits patternUnits patternContentUnits patternTransform filterUnits primitiveUnits stdDeviation result in in2 operator type slope intercept dx dy mode values');
const bad=()=>Error('请选择静态 SVG。请将文字转为路径，移除脚本、外链和不支持的效果。');
const large=()=>Error('SVG 过大或结构过于复杂，请精简路径后再上传');
const limit=2_000_000;
export const isSvgFile=file=>file.type==='image/svg+xml' || /\.svg$/i.test(file.name || '');
export const isVector=value=>typeof value==='string' && value.startsWith(prefix);
const positive=n=>Number.isFinite(n)&&n>0&&n<=1e7;
function declarations(text,put){
  for(const pair of text.split(';')){
    if(!pair.trim())continue;
    const colon=pair.indexOf(':'),key=pair.slice(0,colon).trim();
    // Illustrator adds this legacy rendering hint to ordinary static files.
    if(key==='enable-background' || key==='isolation')continue;
    if(colon<1 || !paints.has(key))throw bad();
    put(key,pair.slice(colon+1).trim());
  }
}
// Common vector editors export simple .cls-1 rules. Flatten these and inline
// paint styles into attributes; no stylesheet enters the document.
function classPaints(source){
  const rules=[];
  for(const sheet of source.querySelectorAll('style')){
    const left=sheet.textContent.replace(/\/\*[\s\S]*?\*\//g,'').replace(/([^{}]+)\{([^{}]*)\}/g,(_,selector,body)=>{
      const names=selector.split(',').map(s=>s.trim());
      if(!names.every(n=>/^\.[\p{L}\p{M}\p{N}_-]+$/u.test(n)))throw bad();
      const values=new Map();
      declarations(body,(k,v)=>values.set(k,v));
      for(const name of names)rules.push([name.slice(1),values]);
      if(rules.length>256)throw large();
      return '';
    });
    if(left.trim())throw bad();
  }
  return rules;
}

export function cleanSvg(text){
  if(text.length>1_500_000)throw large();
  if(/<!ENTITY|<!DOCTYPE[^>]*\[|<\?xml-stylesheet/i.test(text))throw bad();
  const source=new DOMParser().parseFromString(text,'image/svg+xml').documentElement;
  if(source.localName!=='svg' || source.querySelector('parsererror'))throw bad();
  const doc=document.implementation.createDocument(ns,'svg'),ids=new Map(),links=new Map(),rules=classPaints(source);
  let count=0,paintSize=0;
  function copy(src,parent,depth){
    if(depth>48 || ++count>10000)throw large();
    const tag=src.localName;
    if(['title','desc','metadata','namedview','style'].includes(tag))return;
    if(!elements.has(tag) || (src.namespaceURI && src.namespaceURI!==ns))throw bad();
    const node=parent?doc.createElementNS(ns,tag):doc.documentElement;
    if(parent)parent.append(node);
    const refs=[];
    function put(k,raw){
      if((paintSize+=raw.length)>limit)throw large();
      const value=raw.trim();
      if(k==='href' && tag==='image'){
        // Allow existing PNG/JPEG/WebP pixels in a mixed studio export, never nested documents.
        if(!/^data:image\/(?:png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/|webp;base64,UklGR)[A-Za-z0-9+/]+=*$/.test(value))throw bad();
      }else if(k==='href' || /^url\(/i.test(value)){
        const ref=k==='href'?/^#([\p{L}\p{M}\p{N}_.:-]+)$/u.exec(value):/^url\(\s*['"]?#([\p{L}\p{M}\p{N}_.:-]+)['"]?\s*\)$/iu.exec(value);
        if(!ref || (k==='href' && !['use','linearGradient','radialGradient','pattern'].includes(tag)))throw bad();
        refs.push(ref[1]);
        node.setAttribute(k,k==='href'?'#'+ref[1]:'url(#'+ref[1]+')');return;
      }else if(k==='id'){
        if(!/^[\p{L}\p{M}\p{N}_.:-]+$/u.test(value) || ids.has(value))throw bad();
        ids.set(value,node);
      }else if(!/^[\w.,%#+\s()/-]*$/.test(value) || /url|\/\*|var\s*\(/i.test(value))throw bad();
      node.setAttribute(k,value);
    }
    for(const attr of src.attributes){
      const key=attr.name==='xlink:href'?'href':attr.name;
      if(/^on/i.test(key) || key==='xml:base')throw bad();
      if(key==='href' || paints.has(key) || attrs.has(key))put(key,attr.value);
    }
    if(src.hasAttribute('class'))for(const [name,values] of rules)if(src.classList.contains(name))values.forEach((v,k)=>put(k,v));
    if(src.hasAttribute('style'))declarations(src.getAttribute('style'),put);
    if(refs.length)links.set(node,refs);
    for(const child of src.children)copy(child,node,depth+1);
  }
  copy(source,null,0);
  // Bound expanded use/paint graphs as well as raw element counts.
  const active=new Set();
  let expanded=0;
  function visit(node,depth){
    if(!node || active.has(node))throw bad();
    if(depth>80 || ++expanded>50000)throw large();
    active.add(node);
    for(const ref of links.get(node) || [])visit(ids.get(ref),depth+1);
    for(const child of node.children)visit(child,depth+1);
    active.delete(node);
  }
  const root=doc.documentElement;
  visit(root,0);
  const dim=key=>Number((root.getAttribute(key)||'').replace(/px$/i,''));
  const vb=root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number) || [0,0,dim('width'),dim('height')];
  if(vb.length!==4 || !vb.every(Number.isFinite) || !positive(vb[2]) || !positive(vb[3]))throw Error('SVG 需要有效的 viewBox 或宽度和高度');
  root.setAttribute('viewBox',vb.join(' '));
  return root;
}

export function svgData(root){
  const bytes=new TextEncoder().encode(new XMLSerializer().serializeToString(root));
  if(bytes.length*4/3+prefix.length>limit)throw large();
  let raw='';
  for(let offset=0;offset<bytes.length;offset+=8192)raw+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
  return prefix+btoa(raw);
}
function unpack(src){
  if(!isVector(src) || src.length>limit)throw bad();
  const binary=atob(src.slice(prefix.length));
  return cleanSvg(new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(binary,c=>c.charCodeAt(0))));
}
const cache=new Map();
export function readVector(src){
  if(cache.has(src))return cache.get(src);
  const root=unpack(src);
  if(!['width','height'].every(k=>Number(root.getAttribute(k))>0 && Number(root.getAttribute(k))<=472))throw bad();
  const safe=svgData(root);
  if(cache.size>=8)cache.delete(cache.keys().next().value);
  cache.set(src,safe);
  return safe;
}
function frame(root,[l,t,r,b]){
  root.setAttribute('x',l);root.setAttribute('y',t);
  root.setAttribute('width',r-l);root.setAttribute('height',b-t);
}
export function frameVector(content,bounds,matrix){
  const root=document.createElementNS(ns,'svg');
  root.setAttribute('viewBox','0 0 472 472');frame(root,[0,0,472,472]);
  const node=typeof content==='string'?unpack(content):content;
  frame(node,bounds);
  const group=document.createElementNS(ns,'g');
  if(matrix)group.setAttribute('transform',matrix.toString());
  group.append(node);root.append(group);
  return svgData(root);
}
export async function vectorFile(file,bounds=[0,0,472,472]){
  if(file.size>1_500_000)throw large();
  const root=cleanSvg(await file.text());
  const [, ,w,h]=root.getAttribute('viewBox').split(' ').map(Number);
  const template=w===472 && h===472 || ['width','height'].every(k=>parseFloat(root.getAttribute(k))===472);
  return frameVector(root,template?[0,0,472,472]:bounds);
}
export function cropVector(src,[x,y,r,b]){
  const root=unpack(src);
  root.setAttribute('viewBox',[x,y,r-x,b-y].join(' '));
  frame(root,[0,0,r-x,b-y]);
  return svgData(root);
}

// Embedded images isolate references during editing. Unpack them for the SVG
// download so vector editors can select original paths without decoding URLs.
export function expandVectorImages(root){
  let index=0;
  for(const image of root.querySelectorAll('image')){
    const src=image.getAttribute('href');
    if(!isVector(src))continue;
    const art=unpack(src),wrap=root.ownerDocument.createElementNS(ns,'g');
    const scope='imported-'+(++index)+'-';
    for(const node of [art,...art.querySelectorAll('*')]){
      for(const attr of [...node.attributes]){
        if(attr.name==='id')attr.value=scope+attr.value;
        else if(attr.name==='href' && attr.value.startsWith('#'))attr.value='#'+scope+attr.value.slice(1);
        else if(attr.value.startsWith('url(#'))attr.value='url(#'+scope+attr.value.slice(5);
      }
    }
    for(const {name,value} of image.attributes){
      if(name==='href')continue;
      if(['x','y','width','height','preserveAspectRatio'].includes(name))art.setAttribute(name,value);
      else wrap.setAttribute(name,value);
    }
    wrap.append(art);image.replaceWith(wrap);
  }
}
