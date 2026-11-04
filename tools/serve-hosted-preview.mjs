import http from 'node:http';
import { readFileSync, statSync, realpathSync } from 'node:fs';
import { resolve, extname } from 'node:path';
const workspace = process.env.MILLDECK_LAB_WORKSPACE ?? '.lab/hosted';
if (!/^\.lab\/[\w-]+$/.test(workspace)) throw new Error('Choose a workspace directly under .lab');
const root = resolve(import.meta.dirname, '..', workspace, 'dist');
if (realpathSync(root) !== root) throw new Error('Unsafe preview path');
const metadata = JSON.parse(readFileSync(resolve(root, 'lab-build.json'), 'utf8'));
if (metadata.hostedMock !== true || metadata.controllerConnection !== false) throw new Error('Expected a mock-only build');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.woff':'font/woff','.ico':'image/x-icon'};
http.createServer((request,response)=>{
  try {
    const path=resolve(root,'.'+decodeURIComponent(new URL(request.url,'http://127.0.0.1').pathname));
    if (path!==root && !path.startsWith(root+'\\') && !path.startsWith(root+'/')) throw new Error('Invalid path');
    let file=path;
    try { if (!statSync(file).isFile()) file=resolve(root,'index.html'); } catch { file=resolve(root,'index.html'); }
    const actual = realpathSync(file);
    if (!actual.startsWith(root+'\\') && !actual.startsWith(root+'/')) throw new Error('Invalid resolved path');
    response.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-store'});
    response.end(readFileSync(actual));
  } catch { response.writeHead(400);response.end('Invalid preview path'); }
}).listen(3002,'127.0.0.1',()=>console.log('Hosted mock preview: http://127.0.0.1:3002'));
