import { once } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const load = (file:string) => import(file);
const { createReviewServer } = await load('./studio-review-server.mjs');
const { review:fit } = await load('./fit-review/server.mjs');
const { review:hair } = await load('./hair-review/server.mjs');

// Always use an ephemeral port and private directory, even if the artist has
// unsaved changes in a running workbench or a persistent --test session.
async function local(config:{name:string}, check:(api:{
  origin:string, folder:string, get:()=>Promise<any>, post:(draft:unknown, source?:string)=>Promise<Response>
})=>Promise<void>) {
  const folder = mkdtempSync(join(tmpdir(),'sully-review-'));
  const server:Server = createReviewServer(config,folder);
  try {
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const origin = 'http://127.0.0.1:'+(server.address() as AddressInfo).port;
    const url = origin+'/api/'+config.name;
    await check({
      origin, folder, get:async () => (await fetch(url)).json(),
      post:(draft,source=origin) => fetch(url,{method:'POST',headers:{origin:source,'content-type':'application/json'},body:JSON.stringify(draft)})
    });
  } finally {
    server.close();
    rmSync(folder,{recursive:true,force:true});
  }
}

const ear = {body:'01', garment:'cloth-268', id:'cloth-268:left', edit:{x:-1.5, y:12, width:104, height:98, angle:5, flipX:true, plane:'front', layer:61.25}};
it('round-trips both bodies, preserves revisions and rejects stale or foreign saves', async () => {
  await local(fit,async ({origin,folder,get,post}) => {
    const landing = await fetch(origin,{redirect:'manual'});
    expect(landing.headers.get('location')).toBe('/vector-studio/index.html?body=01&outfit=harbor-sailor#clothes');
    const start = await get();
    expect(start).toMatchObject({revision:0, base:fit.signature, changes:[]});
    const changes = [ear, {...ear,body:'02',edit:{x:2}}, {body:'01',garment:'cloth-267',id:'cloth-267:right',edit:{y:4}}];
    const draft = {...start,changes};
    expect((await post(draft,'https://example.com')).status).toBe(403);
    expect((await post({...draft,base:'old'})).status).toBe(409);
    expect((await post(draft)).status).toBe(200);
    expect((await post(draft)).status).toBe(409);
    const saved = await get();
    expect(saved).toMatchObject({revision:1,changes});
    expect((await post({...saved,changes:[]})).status).toBe(200);
    const read = (name:string) => JSON.parse(readFileSync(join(folder,name),'utf8'));
    const history = readdirSync(folder).filter(file=>file.startsWith('revision-')).sort();
    expect(history).toHaveLength(2);
    expect(read(history[0])).toMatchObject({revision:1,changes});
    expect(read('changes.json')).toMatchObject({revision:2,changes:[]});
  });
});

it('rejects invalid poses, mismatched pieces and duplicate rows before writing',async () => {
  await local(fit,async ({folder,get,post})=>{
    const initial = await get();
    const invalid = [
      [ear,ear], [{...ear,body:'original'}], [{...ear,garment:'cloth-267'}], [{...ear,id:'cloth-268:unknown'}],
      [{...ear,id:'cloth-268-copy-1:left',garment:'cloth-268-copy-1'}],
      ...[{}, {color:'#123456'}, {x:'10'}, {width:241}, {angle:-181}, {plane:'wrong'}, {flipX:1}, {layer:10001}]
        .map(edit=>[{...ear,edit}])
    ];
    for (const changes of invalid) expect((await post({...initial,changes})).status).toBe(400);
    expect(readdirSync(folder)).toEqual([]);
  });
});

it('keeps the hair workbench on its original route and preset save format',async () => {
  await local(hair,async ({origin,get,post})=>{
    const landing = await fetch(origin,{redirect:'manual'});
    expect(landing.headers.get('location')).toContain('#hair');
    expect(await (await fetch(origin+'/vector-studio/index.html')).text()).toContain('发型工作台 · SullyOS');
    expect(await (await fetch(origin+'/vector-studio/studio.js')).text()).toContain('mountHairReview');
    expect((await fetch(origin+'/api/fit')).status).toBe(404);
    const {base,revision,defaults,defaultEdits} = await get();
    const after = {...defaults[0],name:'测试造型'};
    const row = {index:0, after, edits:defaultEdits[0], preview:{}};
    expect((await post({base,revision,changes:[row]})).status).toBe(200);
    expect((await get()).changes).toMatchObject([{...row, number:1,before:defaults[0],beforeEdits:defaultEdits[0]}]);
  });
});
