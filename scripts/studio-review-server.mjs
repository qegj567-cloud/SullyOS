/** Local art review tool. No changes to the shipped editor or user profiles. */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scripts = fileURLToPath(new URL('.',import.meta.url));
const base = resolve(scripts, '../public/like520');
export const studio = resolve(base, 'vector-studio');
const mime = {'.js':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json',
  '.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml'};

export function createReviewServer({name, section, title, signature, metadata, restore = row=>row, validate}, folder) {
  const here = resolve(scripts, name+'-review');
  const path = resolve(folder,'changes.json');
  mkdirSync(folder, {recursive:true});
  function current() {
    return existsSync(path) ? restore(JSON.parse(readFileSync(path, 'utf8'))) : {base:signature, revision:0, changes:[]};
  }

  const server = createServer(async (req,res) => {
    const host = '127.0.0.1:' + server.address().port;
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
      if (url.pathname === '/api/' + name) {
        if (req.method === 'GET') return reply(200, {...current(), signature, ...metadata});
        if (req.method !== 'POST' || req.headers.origin !== 'http://' + host ||
            req.headers['content-type'] !== 'application/json') return reply(403, {});
        const data = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 8*1024*1024) return reply(413,{error:'调整数据超过 8 MB'});
          data.push(chunk);
        }
        let draft;
        try { draft = JSON.parse(Buffer.concat(data).toString('utf8')); }
        catch { return reply(400,{error:'调整记录格式有误'}); }
        if (!Array.isArray(draft?.changes)) return reply(400,{error:'调整列表有误'});
        const saved = current();
        if (draft.base !== signature || saved.base !== signature || draft.revision !== saved.revision)
          return reply(409,{error:'原版或保存版本有更新。请保留本页，勿覆盖另一窗口的调整。'});
        let changes;
        try {
          changes = validate(draft.changes);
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
        console.log('saved', name, result.revision, changes.length);
        return reply(200, result);
      }
      if (req.method !== 'GET') return reply(405,{});
      const route = url.pathname;
      if (route === '/') {
        res.writeHead(302,{Location:'/vector-studio/index.html?body=01&outfit=harbor-sailor#' + section});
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
          .replace('<body>', '<body>' + controls).replace('<title>造型室 · SullyOS</title>', '<title>' + title + ' · SullyOS</title>');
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
  return server;
}

export function runReview(moduleUrl, config, defaultPort) {
  if (!process.argv[1] || resolve(process.argv[1]) !== fileURLToPath(moduleUrl)) return;
  const port = Number(process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? defaultPort);
  const folder = resolve(scripts, '../.tmp', config.name+'-review'+(process.argv.includes('--test')?'-test':''));
  const server = createReviewServer(config, folder);
  server.listen(port, '127.0.0.1', () => {
    console.log('http://127.0.0.1:' + server.address().port + '/', resolve(folder, 'changes.json'));
  });
}
