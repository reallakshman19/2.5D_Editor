import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(process.env.CAD_TEST_ROOT || path.resolve(__dirname, '..'));
const testRuntime = path.resolve(__dirname, '../runtime/dwg/generated');
const PORT = Number(process.env.CAD_TEST_PORT || 3098);
const basePath = process.env.CAD_TEST_BASE_PATH || '';
const localThree=process.env.ENGINEERING_TEST_DEPS?path.resolve(process.env.ENGINEERING_TEST_DEPS,'node_modules','three'):null;
const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
let app=localThree?html.replace(/<script type="importmap">([\s\S]*?)<\/script>/,(_,raw)=>{const map=JSON.parse(raw);map.imports.three=`${basePath}/__three/build/three.module.js`;map.imports['three/addons/']=`${basePath}/__three/examples/jsm/`;return '<script type="importmap">'+JSON.stringify(map)+'</script>';}):html;
if(process.env.DWG_TEST_DXF_PARSER)app=app.replace('https://esm.sh/dxf-parser@1.1.2',`${basePath}/runtime/dwg/generated/dxf-parser-test.mjs`);
const MIME = {
  '.wasm': 'application/wasm',
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.dxf': 'text/plain; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const requestedPath = decodeURIComponent(String(req.url || '/').split('?')[0]);
  if (!requestedPath.startsWith(`${basePath}/`)) { res.writeHead(404); res.end('Not Found'); return; }
  const urlPath = requestedPath.slice(basePath.length);
  if(urlPath==='/'||urlPath==='/index.html'){res.writeHead(200,{'Content-Type':MIME['.html']});res.end(app);return;}
  const isThree=Boolean(localThree&&urlPath.startsWith('/__three/')),isParser=Boolean(process.env.DWG_TEST_DXF_PARSER&&urlPath==='/runtime/dwg/generated/dxf-parser-test.mjs'),base=isThree?localThree:isParser?testRuntime:ROOT;
  const filePath=path.resolve(base,isThree?urlPath.slice(9):isParser?'dxf-parser-test.mjs':'.'+urlPath),relative=path.relative(base,filePath);
  if(relative.startsWith('..')||path.isAbsolute(relative)){res.writeHead(403);res.end('Forbidden');return;}
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end('Not Found'); return; }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`CAD test server listening on http://127.0.0.1:${PORT}${basePath}/`);
});
