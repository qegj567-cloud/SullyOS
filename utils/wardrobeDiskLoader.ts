import {readFileSync} from 'node:fs';
import {vi} from 'vitest';

/**
 * Test-only: serve public/room3d/wardrobe from disk through the same fetch path
 * loadHomeGLTF uses in the browser (no resource pack installed → network fetch).
 * `transform` can rewrite the GLB bytes (e.g. strip textures). Callers need
 * `vi.unstubAllGlobals()` in afterEach.
 */
export function serveWardrobeFromDisk(transform:(bytes:Buffer)=>Uint8Array=bytes=>bytes){
 vi.stubGlobal('location',{href:'https://local.test/'});
 const fetch=vi.fn(async(url:RequestInfo|URL)=>{
  const file=String(url).split('/').pop()!.split('?')[0];
  return new Response(transform(readFileSync(`public/room3d/wardrobe/${file}`)) as BodyInit);
 });
 vi.stubGlobal('fetch',fetch);
 return fetch;
}
