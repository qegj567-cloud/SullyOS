// pnpm exec node scripts/hair-rating/serve.mjs
// Use HAIR_RATING_TEST=1 with a separate HAIR_RATING_PORT for browser tests.
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {realpathSync} from 'node:fs';
import {mkdir,readFile,realpath,rename,unlink,writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {extname,join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {lookKey,sections} from './hairRatingData.js';

const root=realpathSync(fileURLToPath(new URL('../../',import.meta.url)));
const port=Number(process.env.HAIR_RATING_PORT || 5197);
const testing=process.env.HAIR_RATING_TEST==='1';
const folder=join(root,'.tmp');
const file=join(folder,testing?'hair-ratings.test-'+port+'.json':'hair-ratings.json');
const reasons=new Set(['太宽','太高','穿帮','接不上','挡脸','不协调']);
const types={'.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json'};
const object=value=>value!==null && typeof value==='object' && !Array.isArray(value);

function valid(record,undo=false){
  if(!object(record) || Object.keys(record).some(key=>!['look','score','reasons'].includes(key)))return false;
  const {look,score,reasons:tags=[]}=record;
  return object(look) && Object.keys(look).length===sections.length && sections.every(key=>{
    const id=look[key];
    if(id==='' && (key==='earhair' || key==='tuft'))return true;
    return typeof id==='string' && /^[a-zA-Z0-9_]{1,64}$/.test(id);
  }) && (['bad','ok','good'].includes(score) || (undo && score===null))
    && Array.isArray(tags) && tags.length<=reasons.size && tags.every(tag=>reasons.has(tag));
}

async function readRecords(){
  let text;
  try{text=await readFile(file,'utf8');}
  catch(error){if(error.code==='ENOENT')return [];throw error;}
  // Refuse to overwrite a corrupt file or a file owned by another tool.
  const data=JSON.parse(text);
  if(!object(data) || Object.keys(data).length!==1 || !Array.isArray(data.records) ||
    !data.records.every(row=>valid(row)))throw Error('无法识别已有的发型评分文件');
  return data.records;
}

// Serialize edits across tabs. Windows can briefly lock a file after reading it.
let pending=Promise.resolve();
async function update({look,score,reasons=[]}){
  const records=await readRecords(),key=lookKey(look);
  const index=records.findIndex(row=>lookKey(row.look)===key);
  if(score===null){
    if(index<0)return;
    records.splice(index,1);
  }else records[index<0?records.length:index]={look,score,reasons};
  await mkdir(folder,{recursive:true});
  const temp=file+'.'+randomUUID()+'.tmp';
  try{
    await writeFile(temp,JSON.stringify({records})+'\n',{flag:'wx',mode:0o600});
    for(let wait=15;;wait*=2){
      try{await rename(temp,file);return;}
      catch(error){
        if(wait>300 || !['EACCES','EPERM','EBUSY'].includes(error.code))throw error;
        await delay(wait);
      }
    }
  }catch(error){
    if(error.code!=='EEXIST')await unlink(temp).catch(()=>{});
    throw error;
  }
}

const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"connect-src 'self'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'");
  function reply(status,data){
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
    res.end(JSON.stringify(data));
  }
  const {host,origin}=req.headers;
  const localPort=server.address().port;
  if(!['127.0.0.1:'+localPort,'localhost:'+localPort].includes(host) ||
    (origin!==undefined && origin!=='http://'+host))return reply(403,{error:'仅限本机同源请求'});

  const path=req.url.split('?')[0].replace(/^\/like520\//,'/public/like520/');
  const read=req.method==='GET' || req.method==='HEAD';
  try{
    if(path==='/api/ratings'){
      if(read){await pending;return reply(200,{records:await readRecords()});}
      if(req.method!=='POST')return reply(405,{error:'不支持该操作'});
      if(req.headers['content-type']?.split(';')[0].trim().toLowerCase()!=='application/json')
        return reply(415,{error:'请发送 JSON'});
      const chunks=[];
      let size=0;
      for await(const chunk of req.iterator({destroyOnReturn:false})){
        size+=chunk.length;
        if(size>4096){req.resume();return reply(413,{error:'评分内容过长'});}
        chunks.push(chunk);
      }
      let record;
      try{record=JSON.parse(Buffer.concat(chunks).toString('utf8'));}
      catch{return reply(400,{error:'无法读取评分'});}
      if(!valid(record,true))return reply(400,{error:'发型、评分或原因无效'});
      const write=pending.then(()=>update(record));
      pending=write.catch(()=>{});
      await write;
      return reply(200,{ok:true});
    }
    if(!read)return reply(405,{error:'仅允许读取'});
    if(path==='/'){
      res.writeHead(302,{Location:'/scripts/hair-rating/index.html'});
      return res.end();
    }
    // Only explicit browser assets. No server sources, project files or data directory.
    if(!/^\/scripts\/hair-rating\/[\w-][\w.-]*\.(html|css|js)$/.test(path)
      && !/^\/public\/like520\/vector-studio\/(?:pieces\/)?[\w-][\w.-]*\.(js|json)$/.test(path)
      && path!=='/public/like520/parts/manifest.json')return reply(404,{error:'资源不存在'});
    const asset=join(root,path);
    if(relative(asset,await realpath(asset)))return reply(404,{error:'资源不存在'});
    const body=await readFile(asset);
    res.writeHead(200,{'Content-Type':types[extname(asset)]+'; charset=utf-8'});
    res.end(body);
  }catch(error){
    if(error.code==='ENOENT')return reply(404,{error:'资源不存在'});
    console.error('发型打分器读写失败',error.syscall || '',error.code || error.name);
    reply(500,{error:'本地读写失败，请检查文件格式与权限'});
  }
});
server.listen(port,'127.0.0.1',()=>{
  console.log('发型打分器 http://127.0.0.1:'+server.address().port+'/');
  console.log('本机评分文件 '+relative(root,file));
});
