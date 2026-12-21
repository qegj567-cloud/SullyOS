// Run with node scripts/vector-parts.mjs after updating built-in vector studio data.
// The studio downloads the original catalogs in bulk. A background pet can fetch
// the very same records individually on a device that has never opened the studio.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const root=fileURLToPath(new URL('../public/like520/vector-studio/',import.meta.url));
export function vectorParts(){
  const hash=createHash('sha256');
  const read=name=>{
    // A Git checkout on Windows can change the line endings of just some
    // catalog files. Use the repository's LF form for a portable revision.
    const source=readFileSync(resolve(root,name),'utf8').replaceAll('\r\n','\n');
    hash.update(source);
    return JSON.parse(source);
  };
  const shapes=read('shapes.json'),hair=read('wardrobeHair.json');
  const {clothes,retiredClothes,bodies,slots}=read('figureShapes.json');
  for(const file of ['../parts/manifest.json','harbor-sailor.json','wardrobeLooks.json'])read(file);
  // The pet closet can label saved items before fetching any garment paths.
  const garments=[...clothes,...retiredClothes];
  const shelves=Object.fromEntries(garments.filter(g=>g.shelf).map(g=>[g.id,g.shelf]));
  const index={revision:hash.digest('hex').slice(0,20),shapes:Object.keys(shapes),hair:Object.keys(hair),
    clothes:clothes.map(g=>g.id),retired:retiredClothes.map(g=>g.id),slots,shelves};
  const records={bodies,...shapes,...hair,...Object.fromEntries(garments.map(g=>[g.id,g]))};
  const files=new Map([['index.js','export const index='+JSON.stringify(index)+';\n']]);
  for(const [id,value] of Object.entries(records)){
    if(!/^[a-z0-9_-]+$/i.test(id))throw Error('Invalid vector part ID '+id);
    files.set(id+'.json',JSON.stringify(value));
  }
  return files;
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const dest=resolve(root,'pieces');
  mkdirSync(dest,{recursive:true});
  for(const [name,text] of vectorParts())writeFileSync(resolve(dest,name),text);
}
