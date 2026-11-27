import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {parseEnv} from 'node:util';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {GET,POST} from '../api/coach.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const envPath=path.join(root,'.env.local');
const managed=['OPENAI_API_KEY','OPENAI_MODEL','COACH_ACCESS_CODE'];
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.pdf':'application/pdf','.md':'text/markdown; charset=utf-8','.zip':'application/zip','.webmanifest':'application/manifest+json'};
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1:8765');
  try{
    if(url.pathname==='/api/coach'){
      // Read only this app's local configuration; never inherit an unrelated API key.
      const env=parseEnv(await readFile(envPath,'utf8').catch(()=>''));
      for(const key of managed)process.env[key]=env[key]||'';
      const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>18000){res.writeHead(413);res.end();return;}chunks.push(chunk);}
      const request=new Request(url,{method:req.method,headers:req.headers,...(req.method!=='GET'&&req.method!=='HEAD'?{body:Buffer.concat(chunks)}:{})});
      const response=req.method==='GET'?GET(request):req.method==='POST'?await POST(request):new Response('Method not allowed',{status:405});
      res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return;
    }
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
    const relative=decodeURIComponent(url.pathname).replace(/^\/+/, '')||'index.html';
    if(relative.split(/[\\/]/).some(s=>s.startsWith('.')||['tools','api','tests'].includes(s))||['package.json','vercel.json','experience.html'].includes(relative)){res.writeHead(404);res.end();return;}
    const target=path.resolve(root,relative);
    if(!target.startsWith(root)||!(await stat(target)).isFile()){res.writeHead(404);res.end();return;}
    const content=await readFile(target);res.writeHead(200,{'Content-Type':mime[path.extname(target)]||'application/octet-stream','Cache-Control':'no-store'});res.end(req.method==='HEAD'?undefined:content);
  }catch{res.writeHead(404);res.end('Not found');}
});
server.listen(8765,'127.0.0.1',()=>console.log('Card Room: http://127.0.0.1:8765'));
