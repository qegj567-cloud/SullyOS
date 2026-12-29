// Lossless visual geometry; original source art is provided by the project's asset repository.
// Usage: SAR_SHARP_MODULE=/path/to/sharp node scripts/prepare-sar-portraits.mjs <source-directory>
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
const require=createRequire(import.meta.url),sharp=require(process.env.SAR_SHARP_MODULE||'sharp');
const source=process.argv[2]||'output/fishing-qa/npc-lines/original-portraits',target='public/sar-portraits';
let portraits=0,totalBytes=0;
for(const npc of ['Caian','Aiven']){
    mkdirSync(path.join(target,npc),{recursive:true});
    for(const filename of readdirSync(path.join(source,npc)).filter(f=>/^[A-Za-z][A-Za-z0-9 _-]*\.png$/.test(f))){
        const output=path.join(target,npc,filename.replace('.png','.webp'));
        await sharp(path.join(source,npc,filename)).resize({width:1500,height:1500,fit:'inside',withoutEnlargement:true}).webp({quality:90,alphaQuality:100,effort:6}).toFile(output);
        portraits++;totalBytes+=statSync(output).size;
    }
}
console.log(JSON.stringify({portraits,totalBytes}));
