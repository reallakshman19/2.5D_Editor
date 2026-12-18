// Actual app, real inputs/worker; exercise cancel and superseding source.
import {chromium} from 'playwright';
import {resolve} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import {args,getCorpus} from './inventory.mjs';
const o=args(),{root,rows}=await getCorpus(o),out=resolve(o.out);await mkdir(out,{recursive:true});
const b=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader']});
const results=[];
try{
 for(const [sourceId,nextId] of [['D13','D01'],['D13','D03']]){
  const p=await b.newPage({viewport:{width:1280,height:850},acceptDownloads:true}),r={sourceId,nextId};
  try{
   await p.goto(o.url||'http://127.0.0.1:3098/index.html');await p.waitForFunction(()=>window.__cadCoordinator);
   const open=async(id)=>{
    const row=rows.find(x=>x.id===id),old=await p.evaluate(()=>window.__cadCoordinator.session.document?.id||null);
    await p.locator('#hifi-input-pcf').setInputFiles(resolve(root,row.path));await p.waitForFunction(old=>{const s=window.__cadCoordinator.session;return s.dwgBinding&&s.document?.id!==old;},old,{timeout:90000});
   };
   await open(sourceId);r.sourceIdentity=await p.evaluate(()=>window.__cadCoordinator.session.dwgBinding.sourceSha256);
   let downloads=0;p.on('download',()=>downloads++);
   await p.locator('#hifi-btn-save-dwg').evaluate(x=>x.click());await p.getByLabel('DWG save method').selectOption('typed-native');await p.getByRole('button',{name:'Encode DWG'}).click();
   r.started=await p.getByRole('button',{name:'Encode DWG'}).isDisabled();
   await p.getByRole('button',{name:'Cancel'}).click();await p.locator('dialog[open]').waitFor({state:'detached'});
   await open(nextId);r.nextIdentity=await p.evaluate(()=>window.__cadCoordinator.session.dwgBinding.sourceSha256);
   await p.waitForTimeout(2000);
   r.afterWaitIdentity=await p.evaluate(()=>window.__cadCoordinator.session.dwgBinding.sourceSha256);
   r.downloads=downloads;r.staleDialog=await p.locator('dialog[open]').count();
   r.status=r.started&&r.sourceIdentity===rows.find(x=>x.id===sourceId).sha256&&r.nextIdentity===rows.find(x=>x.id===nextId).sha256&&r.afterWaitIdentity===r.nextIdentity&&downloads===0&&r.staleDialog===0?'PASS':'FAIL';
   await p.screenshot({path:resolve(out,sourceId+'-'+nextId+'.png')});
  }catch(e){r.status='FAIL';r.reason=e.message;}
  results.push(r);await writeFile(resolve(out,'matrix.json'),JSON.stringify(results,null,2));console.log(sourceId,nextId,r.status,r.reason||'');await p.close().catch(()=>{});
 }
}finally{await b.close();}
