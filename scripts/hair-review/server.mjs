/** Local art review tool. No changes to the shipped editor or user profiles. */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hairPresets } from '../../public/like520/vector-studio/hairPresets.js';
import { defaultEdits, forCurrentPresets, signature } from './baseline.mjs';
import { preferences } from './review.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const base = resolve(here, '../../public/like520');
const studio = resolve(base, 'vector-studio');
const port = Number(process.argv[2] || 4178);
const host = '127.0.0.1:' + port;
const testing = process.argv.includes('--test');
const folder = resolve(here, testing ? '../../.tmp/hair-review-test' : '../../.tmp/hair-review');
const path = resolve(folder, 'changes.json');
const keys = ['fronthair','earhair','back1','back2','tuft'];
// Use the same catalog revision as the editor even when an artist adds a
// style while this local process is running.
function catalogIds() {
  return new Set(['shapes','wardrobeHair'].flatMap(file =>
    Object.keys(JSON.parse(readFileSync(resolve(studio, file + '.json'), 'utf8')))));
}
const mime = {'.js':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json',
  '.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml'};
mkdirSync(folder, {recursive:true});
function current() {
  return existsSync(path) ? forCurrentPresets(JSON.parse(readFileSync(path, 'utf8'))) : {base:signature, revision:0, changes:[]};
}
function checkRow(row, used, parts) {
  const i = row?.index;
  if (!Number.isInteger(i) || !hairPresets[i] || used.has(i)) throw Error('款式编号有误');
  used.add(i);
  const {after, edits, preview} = row;
  if (!after || typeof after.name !== 'string' || !after.name.trim() || after.name.length > 36) throw Error('请检查发型名称');
  const before = hairPresets[i];
  const changed = {};
  const style = {name:after.name.trim()};
  for (const slot of keys) {
    const id = after[slot];
    if (id !== null && (typeof id !== 'string' || !id.startsWith(slot + '_') || !parts.has(id))) throw Error('未知的发型部件');
    style[slot] = id;
    if (id !== before[slot]) changed[slot] = {from:before[slot], to:id};
  }
  if (!edits || typeof edits !== 'object' || Array.isArray(edits) ||
      Object.keys(edits).some(id => !keys.some(slot => style[slot] === id))) throw Error('发片和组合不匹配');
  if (!preview || typeof preview !== 'object' || Array.isArray(preview) ||
      Object.keys(preview).some(key => !preferences.includes(key))) throw Error('未知的预览参数');
  if (style.name !== before.name) changed.name = {from:before.name, to:style.name};
  return {index:i, number:i+1, before, after:style, changed, beforeEdits:defaultEdits[i], edits, preview};
}

const server = createServer(async (req,res) => {
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
  function reply(code, data) {
    res.writeHead(code, {'Content-Type':'application/json; charset=utf-8'});
    res.end(JSON.stringify(data));
  }
  if (req.headers.host !== host) return reply(403,{});
  try {
    const url = new URL(req.url, 'http://' + host);
    if (url.pathname === '/api/hair') {
      if (req.method === 'GET') return reply(200, {...current(), signature, defaults:hairPresets, defaultEdits});
      if (req.method !== 'POST' || req.headers.origin !== 'http://' + host ||
          req.headers['content-type'] !== 'application/json') return reply(403, {});
      const data = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 8*1024*1024) return reply(413,{error:'调整数据超过 8 MB'});
        data.push(chunk);
      }
      const draft = JSON.parse(Buffer.concat(data).toString('utf8'));
      const saved = current();
      if (draft.base !== signature || saved.base !== signature || draft.revision !== saved.revision)
        return reply(409,{error:'组合或保存版本有更新。请保留本页，勿覆盖另一窗口的调整。'});
      if (!Array.isArray(draft.changes) || draft.changes.length > hairPresets.length) return reply(400,{error:'组合数量有误'});
      const used = new Set();
      const parts = catalogIds();
      let changes;
      try {
        changes = draft.changes.map(row => checkRow(row, used, parts));
      } catch (error) {
        return reply(400,{error:error.message});
      }
      const result = {base:signature, revision:saved.revision+1, savedAt:new Date().toISOString(), changes};
      const json = JSON.stringify(result, null, 2) + '\n';
      // Retain earlier passes, including a pass before restoring all defaults.
      const version = resolve(folder, 'revision-' + result.revision + '-' + Date.now() + '.json');
      writeFileSync(version, json, {flag:'wx'});
      writeFileSync(path+'.tmp', json);
      renameSync(path+'.tmp',path);
      console.log('saved', result.revision, changes.map(r=>r.number).join(','));
      return reply(200, result);
    }
    if (req.method !== 'GET') return reply(405,{});
    const route = url.pathname;
    if (route === '/') {
      res.writeHead(302,{Location:'/vector-studio/index.html?body=01&outfit=harbor-sailor#hair'});
      return res.end();
    }
    if (route === '/favicon.ico') {res.writeHead(204); return res.end();}
    let file;
    if (route === '/review.css' || route === '/review.js') file = resolve(here, route.slice(1));
    else if (/^\/(?:vector-studio\/(?:pieces\/)?|parts\/)[a-zA-Z0-9_-]+\.(?:css|js|html|json|webp|png|svg)$/.test(route))
      file = resolve(base, route.slice(1));
    if (!file || !existsSync(file)) return reply(404, {});
    let body = readFileSync(file);
    if (route === '/vector-studio/index.html') {
      const controls = readFileSync(resolve(here,'controls.html'),'utf8');
      body = body.toString().replace('</head>', '<link rel="stylesheet" href="/review.css"></head>')
        .replace('<body>', '<body>' + controls).replace('<title>造型室 · SullyOS</title>', '<title>发型工作台 · SullyOS</title>');
    }
    // The bridge runs inside the native editor module only on this local server.
    if (route === '/vector-studio/studio.js') body = body.toString()+'\n'+readFileSync(resolve(here,'bridge.js'),'utf8');
    res.writeHead(200,{'Content-Type':mime[extname(file)]});
    res.end(body);
  } catch (error) {
    console.error(error.message);
    reply(500,{error:'未保存，请检查本地服务和记录文件'});
  }
});
server.listen(port,'127.0.0.1',()=>console.log('http://' + host + '/', path));
