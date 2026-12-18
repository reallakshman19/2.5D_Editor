import {chromium,firefox} from 'playwright';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {args,getCorpus,digest} from './inventory.mjs';
import {DWG_VERSIONS} from '../../formats/dwg/probe.js';
const o=args(),{root,rows}=await getCorpus(o),out=resolve(o.out);
await mkdir(out,{recursive:true});
const b=await (o.browser==='firefox'?firefox:chromium).launch({executablePath:o.browser==='firefox'?undefined:process.env.CHROMIUM_EXECUTABLE,headless:true,args:o.browser==='firefox'?[]:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage({viewport:{width:1500,height:900},acceptDownloads:true});
const results=[],url=o.url||'http://127.0.0.1:3098/index.html',mode=o.method||'typed-native';
async function init(){await p.goto(url);await p.waitForFunction(()=>window.__cadCoordinator);}
async function open(file){const old=await p.evaluate(()=>window.__cadCoordinator.session.document?.id||null);await p.locator('#hifi-input-pcf').setInputFiles(file);await p.waitForFunction(old=>{const s=window.__cadCoordinator.session;return s.dwgBinding&&s.document?.id!==old;},old,{timeout:90000});}
async function capture(){
 await p.evaluate(()=>{if(!window.__dwgCapture){const real=URL.createObjectURL.bind(URL);URL.createObjectURL=b=>{window.__dwgBlob=b;return real(b);};window.__dwgCapture=true;}window.__dwgBlob=null;});
}
async function blob(materialize=false){return p.evaluate(async materialize=>{const b=window.__dwgBlob;if(!b)throw Error('No browser Blob');const bytes=await b.arrayBuffer(),hash=await crypto.subtle.digest('SHA-256',bytes);return {size:b.size,sha:[...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join(''),prefix:new TextDecoder().decode(bytes.slice(0,6)),bytes:materialize?Array.from(new Uint8Array(bytes)):null};},materialize);}
try{
 await init();
 for(const id of o.ids.split(','))for(let i=0;i<Number(o.repeat||1);i++){
  const row=rows.find(x=>x.id===id),r={id,i,method:mode,browser:o.browser||'chromium',version:row.version,sourceSHA:row.sha256,target:o.cycle==='yes'?DWG_VERSIONS[(DWG_VERSIONS.indexOf(row.version)+1)%DWG_VERSIONS.length]:row.version};
  try{
   const start=performance.now();await open(resolve(root,row.path));r.openMs=performance.now()-start;
   r.entityCount=await p.evaluate(()=>window.__cadCoordinator.session.document.entityIndex.size);
   if(o.edit==='yes')r.edit=await p.evaluate(async()=>{const s=window.__cadCoordinator.session,{EditGeometryCommand,MoveEntitiesCommand}=await import('/core/commands/cad/index.js');const e=s.document.modelSpace.find(e=>s.dwgBinding.byEditorId.has(e.id)&&['LINE','POINT','ARC','CIRCLE'].includes(e.type));if(!e)throw Error('No eligible entity');const before=structuredClone(e.geometry);const update=e.type==='LINE'?{end:{...before.end,x:before.end.x+12.5}}:e.type==='POINT'?{point:{...before.point,x:before.point.x+1.25}}:{radius:before.radius+1.25};await s.submitCommand(e.type==='POINT'?new MoveEntitiesCommand([e.id],1.25,0,0):new EditGeometryCommand(e.id,update));return {type:e.type,handle:e.handle,before,update};});
   await p.locator('#hifi-btn-save-dwg').evaluate(e=>e.click());const save=performance.now();
   if(mode!=='original'){
    await p.getByLabel('DWG save method').selectOption(mode);await p.getByLabel('DWG target version').selectOption(r.target);
    const button=p.getByRole('button',{name:'Encode DWG'});await button.click();await p.waitForFunction(()=>[...document.querySelectorAll('dialog[open] button')].some(e=>e.textContent==='Encode DWG'&&!e.disabled),null,{timeout:120000});
    r.note=await p.locator('dialog[open] p').innerText();
    if(!await p.getByRole('button',{name:'Download unverified DWG copy'}).isVisible()){r.saveMs=performance.now()-save;throw Error(r.note);}
   }
   await capture();await p.getByRole('button',{name:mode==='original'?'Download Original (unchanged)':'Download unverified DWG copy'}).click();
   const item=await blob(o.edit==='yes'||i===0);r.saveMs=performance.now()-save;
   if(item.prefix!==r.target||mode==='original'&&item.sha!==row.sha256)throw Error('Wrong binary identity/version');
   if(item.bytes){const target=resolve(out,id+'-'+i+'.dwg');await writeFile(target,Buffer.from(item.bytes));r.saved=target;if(digest(Buffer.from(item.bytes))!==item.sha)throw Error('Browser transfer hash mismatch');}
   delete item.bytes;r.binary=item;
   if(o.edit==='yes'){await capture();await p.getByRole('button',{name:'Download compatibility report'}).click();const report=await p.evaluate(async()=>JSON.parse(await window.__dwgBlob.text()));await writeFile(resolve(out,id+'-'+i+'.receipt.json'),JSON.stringify(report,null,2));if(report.nativeGraphAudit?.verifiedPatches!==1||report.outputSha256!==item.sha)throw Error('Independent edit receipt mismatch');await p.screenshot({path:resolve(out,id+'-'+i+'.png')});}
   await p.getByRole('button',{name:'Cancel'}).click();
   if(o.edit==='yes'){await open(r.saved);r.reopen=await p.evaluate(handle=>{const s=window.__cadCoordinator.session;return Array.from(s.document.entityIndex.values()).find(e=>e.handle===handle)?.geometry;},r.edit.handle);if(!r.reopen)throw Error('Edited entity not found on actual reopen');for(const [k,v] of Object.entries(r.edit.update)){const q=r.reopen[k];if(typeof v==='number'?Math.abs(v-q)>1e-8:Object.entries(v).some(([axis,n])=>Math.abs(n-q?.[axis])>1e-8))throw Error('Reopened geometry mismatch: '+k);}}
   r.status=mode==='original'?'EXACT_ORIGINAL':'PARTIAL_TYPED_BINARY';
  }catch(e){r.status='FAIL';r.reason=e.message;await init();}
  results.push(r);await writeFile(resolve(out,'matrix.json'),JSON.stringify(results,null,2));console.log(id,i,r.status,r.openMs,r.saveMs,r.reason?.slice(0,120)||'');
 }
}finally{await b.close();}
