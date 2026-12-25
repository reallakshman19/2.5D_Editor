/**
 * Pack the staged editor for a static web server.
 *   node tools/build-site.mjs --source _stage --out _site
 * The source stays unpacked for development and tests. The published page gets a
 * few files whose names contain their content hash, no outside server, and sw.js,
 * which keeps them on the user's computer for later and offline visits.
 */
import {createHash} from 'node:crypto';
import {cpSync,existsSync,mkdirSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';
import * as esbuild from 'esbuild';

const repo=realpathSync(fileURLToPath(new URL('..',import.meta.url))),require=createRequire(import.meta.url);
const packages=['three','dxf-parser','loglevel'],packageRoot=name=>path.join(repo,'node_modules',name);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex').slice(0,10);
const posix=p=>p.split(path.sep).join('/');
// Workers have no document. They all live one folder below the site root.
const SITE="(globalThis.document?.baseURI??new URL('../',self.location.href))";
const COPIED=['assets','data/catalogue/snapshot','runtime/dwg/generated','capabilities-status.json','design-canvas.state.json'];

export async function buildSite({source,out}){
 source=realpathSync(source);if(existsSync(path.join(out,'site-start.json')))rmSync(out,{recursive:true});else if(existsSync(out)&&readdirSync(out).length)throw Error('The output folder must be empty: '+out);
 mkdirSync(out,{recursive:true});out=realpathSync(out);
 const files=new Map(),workers=new Map();
 const put=(name,data)=>{files.set(name,Buffer.from(data));return name;};
 const rel=file=>posix(path.relative(source,file));
 const plugin={name:'static-site',setup(build){
  build.onResolve({filter:/^three$/},()=>({path:path.join(packageRoot('three'),'build/three.module.js')}));
  build.onResolve({filter:/^three\/addons\//},a=>({path:path.join(packageRoot('three'),'examples/jsm',a.path.slice(13))}));
  build.onResolve({filter:/^dxf-parser$/},()=>({path:require.resolve('dxf-parser')}));
  build.onResolve({filter:/^(node:)?assert(\/strict)?$/},()=>({path:path.join(source,'vendor/shims/node-assert.js')}));
  build.onResolve({filter:/^pipe-component-data$/},()=>({path:path.join(source,'vendor/pipe-component-data/src/index.js')}));
  // Always from today's source: a prepared copy can be older than the model code.
  build.onResolve({filter:/\/generated-uxml-export\.js$/},()=>({path:path.join(source,'formats/engineering/export-uxml.js')}));
  build.onLoad({filter:/\.m?js$/},async a=>{
   const file=rel(a.path);if(file.startsWith('..'))return;
   let text=readFileSync(a.path,'utf8');
   for(const match of [...text.matchAll(/new URL\(\s*(['"])([^'"]+)\1\s*,\s*import\.meta\.url\s*\)/g)]){
    const target=path.resolve(path.dirname(a.path),match[2]),name=match[2].endsWith('/')?rel(target)+'/':await worker(target);
    text=text.replace(match[0],`new URL('./${name}',${SITE})`);
   }
   // Commands cross to the document worker by class name, so our own classes keep their names.
   text=text.replace(/\bclass\s+([A-Z]\w*)(\s+extends\s+[\w.]+)?\s*\{/g,(m,name)=>`${m}static{Object.defineProperty(this,'name',{value:'${name}'})}`);
   // The DWG codec keeps its own files, licences and source download.
   text=text.replace(/import\((['"])(\.\/generated\/[^'"]+\.mjs)\1\)/g,(m,q,name)=>`import(new URL('./runtime/dwg/${name.slice(2)}',${SITE}).href)`);
   if(/\bimport\.meta\.url\b/.test(text))throw Error('Unpacked import.meta.url in '+file);
   return {contents:text,loader:'js',resolveDir:path.dirname(a.path)};
  });
 }};
 // Class names survive (see above). The names of functions are read by nothing and would cost 60 KB at the start.
 const pack=async(entry,dir)=>{
  const result=await esbuild.build({absWorkingDir:source,entryPoints:[entry],bundle:true,splitting:true,format:'esm',platform:'browser',target:'es2022',minify:true,legalComments:'eof',write:false,metafile:true,logLevel:'silent',outdir:path.join(out,dir),entryNames:'[name]-[hash]',chunkNames:'c-[hash]',plugins:[plugin]});
  for(const f of result.outputFiles)put(posix(path.relative(out,f.path)),f.contents);
  const outputs=result.metafile.outputs,name=k=>posix(path.relative(out,path.resolve(source,k)));
  const main=Object.keys(outputs).find(k=>outputs[k].entryPoint&&path.resolve(source,outputs[k].entryPoint)===path.resolve(source,entry));
  const start=new Set();(function visit(k){if(start.has(k))return;start.add(k);for(const i of outputs[k].imports)if(i.kind==='import-statement')visit(i.path);})(main);
  return {main:name(main),start:[...start].map(name)};
 };
 function worker(file){const key=rel(file);if(!workers.has(key))workers.set(key,pack(key,'w').then(r=>r.main));return workers.get(key);}

 const app=await pack('core/app.js','a');
 let html=readFileSync(path.join(source,'index.html'),'utf8');
 const styles=[];html=html.replace(/[ \t]*<link rel="stylesheet" href="([^"]+)">\n?|[ \t]*<style>([\s\S]*?)<\/style>\n?/g,(m,href,inline)=>{styles.push(href?readFileSync(path.join(source,href),'utf8'):inline);return '';});
 const css=(await esbuild.transform(styles.join('\n'),{loader:'css',minify:true})).code,style=put(`a/app-${hash(css)}.css`,css);
 const swap=(pattern,text)=>{if(!pattern.test(html))throw Error('index.html no longer matches '+pattern);html=html.replace(pattern,()=>text);};
 swap(/[ \t]*<script type="importmap">[\s\S]*?<\/script>\n?/,'');html=html.replace(/[ \t]*<!-- Start fetching[\s\S]*?-->\n?/,'').replace(/[ \t]*<link rel="modulepreload"[^>]*>\n?/g,'');
 const offline=(await esbuild.transform(readFileSync(path.join(repo,'tools/site/offline.js'),'utf8'),{minify:true})).code.trim();
 // A page kept from before a release can name files that are gone: ask once for a fresh page.
 swap(/<\/head>/,`  <link rel="stylesheet" href="${style}">\n${app.start.map(f=>`  <link rel="modulepreload" href="${f}">\n`).join('')}</head>`);
 swap(/<script type="module" src="core\/app\.js"><\/script>/,`<script type="module" src="${app.main}" onerror="if(!/[?&]fresh=/.test(location.search))location.replace('?fresh='+Date.now()+location.hash)"></script>\n  <script>${offline}</script>`);
 for(const item of COPIED)if(existsSync(path.join(source,item)))cpSync(path.join(source,item),path.join(out,item),{recursive:true});
 put('licenses.txt',packages.map(name=>{const dir=packageRoot(name),license=readdirSync(dir).find(f=>/^licen[cs]e/i.test(f));return `${name} ${JSON.parse(readFileSync(path.join(dir,'package.json'),'utf8')).version}\n\n${readFileSync(path.join(dir,license),'utf8').trim()}\n`;}).join('\n'+'-'.repeat(60)+'\n\n'));
 put('.nojekyll','');
 const kept=[...files.keys()].filter(f=>/^(a|w)\//.test(f)).sort();
 const pins=['data/catalogue/snapshot/manifest.json','runtime/dwg/generated/SHA256SUMS'].map(f=>path.join(out,f)).filter(existsSync).map(f=>readFileSync(f));
 const settings={version:hash(html+kept.join()),data:hash(Buffer.concat(pins)),files:[...kept,...existsSync(path.join(out,'assets/editor-logo.svg'))?['assets/editor-logo.svg']:[],...['capabilities-status.json','design-canvas.state.json'].filter(f=>existsSync(path.join(out,f)))]};
 put('index.html',html);put('sw.js',`const SITE=${JSON.stringify(settings)};\n`+readFileSync(path.join(repo,'tools/site/sw.js'),'utf8'));
 const first=['index.html',style,...app.start],bytes=first.reduce((n,f)=>n+gzipSync(files.get(f),{level:9}).length,0);
 put('site-start.json',JSON.stringify({files:first,gzipBytes:bytes,workers:Object.fromEntries(await Promise.all([...workers].map(async([k,v])=>[k,await v])))},null,1));
 for(const [name,data] of files){const file=path.join(out,name);mkdirSync(path.dirname(file),{recursive:true});writeFileSync(file,data);}
 return {start:first.length,gzipBytes:bytes,workers:workers.size,files:files.size};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(realpathSync(process.argv[1])).href){
 const arg=(name,fallback)=>{const i=process.argv.indexOf(name);return i<0?fallback:process.argv[i+1];};
 const r=await buildSite({source:arg('--source','.'),out:arg('--out','_site')});
 console.log(`Packed site: ${r.start} files and ${Math.round(r.gzipBytes/1024)} KB (gzip) to start, ${r.workers} workers, ${r.files} files.`);
}
