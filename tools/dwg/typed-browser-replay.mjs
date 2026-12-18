import {chromium,firefox} from 'playwright';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {devNull} from 'node:os';
import {execFileSync} from 'node:child_process';
import {args,getCorpus,digest} from './inventory.mjs';
import {DWG_VERSIONS} from '../../formats/dwg/probe.js';
const o=args(),{root,rows}=await getCorpus(o),out=resolve(o.out);
const requested=o.ids?.split(',')||[];
if(!requested.length||requested.some(id=>!rows.some(row=>row.id===id&&row.status==='PASS')))throw Error('Unknown or invalid corpus ID: '+o.ids);
await mkdir(out,{recursive:true});
const b=await (o.browser==='firefox'?firefox:chromium).launch({executablePath:o.browser==='firefox'?undefined:process.env.CHROMIUM_EXECUTABLE,headless:true,args:o.browser==='firefox'?[]:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader']});
let p=await b.newPage({viewport:{width:1500,height:900},acceptDownloads:true});
const results=[],url=o.url||'http://127.0.0.1:3098/index.html',mode=o.method||'typed-native';
const startupErrors=[];
const recordStartupError=error=>{if(startupErrors.length<10)startupErrors.push(error.message);};
async function init(){
  await p.goto(url,{waitUntil:'commit'});
  await p.waitForFunction(()=>window.__cadCoordinator,undefined,{timeout:90000});
}
async function open(file){const old=await p.evaluate(()=>window.__cadCoordinator.session.document?.id||null);await p.locator('#hifi-input-pcf').setInputFiles(file);await p.waitForFunction(old=>{const s=window.__cadCoordinator.session;return s.dwgBinding&&s.document?.id!==old;},old,{timeout:90000});}
async function download(label,file){
 const event=p.waitForEvent('download',{timeout:120000});
 await p.getByRole('button',{name:label}).click();
 const artifact=await event;await artifact.saveAs(file);
 return readFile(file);
}
try{
 p.on('pageerror',recordStartupError);
 try{await init();}catch(error){
  await writeFile(resolve(out,'startup.json'),JSON.stringify({browser:o.browser||'chromium',url,step:'initialize',reason:error.message,pageErrors:startupErrors},null,2));
  throw error;
 }finally{p.off('pageerror',recordStartupError);}
 for(const id of o.ids.split(','))for(let i=0;i<Number(o.repeat||1);i++){
  const row=rows.find(x=>x.id===id),r={id,i,method:mode,browser:o.browser||'chromium',version:row.version,sourceSHA:row.sha256,target:o.cycle==='yes'?DWG_VERSIONS[(DWG_VERSIONS.indexOf(row.version)+1)%DWG_VERSIONS.length]:row.version};
  try{
   r.step='open';const start=performance.now();await open(resolve(root,row.path));r.openMs=performance.now()-start;
   r.entityCount=await p.evaluate(()=>window.__cadCoordinator.session.document.entityIndex.size);
   r.step='edit';if(o.edit==='yes')r.edit=await p.evaluate(async()=>{const s=window.__cadCoordinator.session,{EditGeometryCommand,MoveEntitiesCommand}=await import('/core/commands/cad/index.js');const e=s.document.modelSpace.find(e=>s.dwgBinding.byEditorId.has(e.id)&&['LINE','POINT','ARC','CIRCLE'].includes(e.type));if(!e)throw Error('No eligible entity');const before=structuredClone(e.geometry);const update=e.type==='LINE'?{end:{...before.end,x:before.end.x+12.5}}:e.type==='POINT'?{point:{...before.point,x:before.point.x+1.25}}:{radius:before.radius+1.25};await s.submitCommand(e.type==='POINT'?new MoveEntitiesCommand([e.id],1.25,0,0):new EditGeometryCommand(e.id,update));return {type:e.type,handle:e.handle,before,update};});
   r.step='encode';await p.locator('#hifi-btn-save-dwg').evaluate(e=>e.click());const save=performance.now();
   if(mode!=='original'){
    await p.getByLabel('DWG save method').selectOption(mode);await p.getByLabel('DWG target version').selectOption(r.target);
    const button=p.getByRole('button',{name:'Encode DWG'});await button.click();await p.waitForFunction(()=>[...document.querySelectorAll('dialog[open] button')].some(e=>e.textContent==='Encode DWG'&&!e.disabled),null,{timeout:120000});
    r.note=await p.locator('dialog[open] p').innerText();
    if(!await p.getByRole('button',{name:'Download unverified DWG copy'}).isVisible()){r.saveMs=performance.now()-save;throw Error(r.note);}
   }
   r.step='download-binary';const target=resolve(out,id+'-'+i+'.dwg');
   const actual=await download(mode==='original'?'Download Original (unchanged)':'Download unverified DWG copy',target);
   const item={size:actual.length,sha:digest(actual),prefix:actual.subarray(0,6).toString('ascii')};
   r.saved=target;r.binary=item;r.saveMs=performance.now()-save;
   if(item.prefix!==r.target||mode==='original'&&item.sha!==row.sha256||o.edit==='yes'&&item.sha===row.sha256)throw Error('Wrong binary identity/version');
   let destHandle=r.edit?.handle;
   if(o.edit==='yes'){
     r.step='download-report';const reportPath=resolve(out,id+'-'+i+'.receipt.json');
     const report=JSON.parse(await download('Download compatibility report',reportPath));
     if(report.nativeGraphAudit?.verifiedPatches!==1||report.outputSha256!==item.sha)throw Error('Independent edit receipt mismatch');
     r.codecTimings=report.timings??null;
     destHandle=report.writerReceipt?.mapping?.find(x=>x[0]===destHandle)?.[1]??destHandle;
     await p.screenshot({path:resolve(out,id+'-'+i+'.png')});
   }
   await p.getByRole('button',{name:'Cancel'}).click();
   if(o.edit==='yes'){
     r.step='reopen';await open(r.saved);r.reopen=await p.evaluate(handle=>{const s=window.__cadCoordinator.session;return Array.from(s.document.entityIndex.values()).find(e=>e.handle===handle)?.geometry;},destHandle);
     if(!r.reopen)throw Error('Edited entity not found on actual reopen');
     for(const [k,v] of Object.entries(r.edit.update)){const q=r.reopen[k];if(typeof v==='number'?(!Number.isFinite(q)||Math.abs(v-q)>1e-8):Object.entries(v).some(([axis,n])=>!Number.isFinite(q?.[axis])||Math.abs(n-q[axis])>1e-8))throw Error('Reopened geometry mismatch: '+k);}
   }
   if(o.reader){r.step='standalone-reopen';execFileSync(o.reader,['dwg',target,devNull,devNull],{stdio:'ignore',timeout:120000});r.nativeReopen='PASS';}
   r.step='complete';
   r.status=mode==='original'?'EXACT_ORIGINAL':'PARTIAL_TYPED_BINARY';
  }catch(e){r.status='FAIL';r.reason=e.message;}
  results.push(r);await writeFile(resolve(out,'matrix.json'),JSON.stringify(results,null,2));console.log(id,i,r.status,r.step,r.openMs,r.saveMs,r.reason?.slice(0,120)||'');
  if(r.status==='FAIL'){await p.close().catch(()=>{});p=await b.newPage({viewport:{width:1500,height:900},acceptDownloads:true});await init();}
 }
}finally{await b.close();}
