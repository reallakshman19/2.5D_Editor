import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
const hash=b=>createHash('sha256').update(b).digest('hex');
// 100 actual pointer selections plus five cycles of four actual mounted
// editing controls. Programmatic selection/fit and native download are witnesses,
// not counted interaction samples. Preserve partial receipts on failure.
export async function runMountedNativeActions(page,count,sourceBytes,pointerSamples){
 const panel=page.locator('#hifi-panel-three-edit'),path=`artifacts/three-edit/M01-native-actions-${count}.json`,actions=[];
 const receipt={count,sourceHash:hash(sourceBytes),actions,pointerSamples,failures:[],save:null,telemetry:[],events:[]};
 let cdp;try{cdp=await page.context().newCDPSession(page);await cdp.send('Performance.enable');}catch(error){receipt.events.push({type:'cdp-unavailable',message:error.message});}
 const crash=()=>receipt.events.push({type:'page-crash',at:Date.now()});const close=()=>receipt.events.push({type:'page-close',at:Date.now()});page.on('crash',crash);page.on('close',close);
 // CDP describes this renderer's JS heap, not the entire Chromium process or workers.
 const observe=async(phase,cycle=null)=>{const row={phase,cycle,at:Date.now()};try{row.session=await page.evaluate(()=>{const s=window.__viewerShell.getCadSession(),t=s.getTransactionStatus(),owner=s.transactionLease.owner;return {revision:s.document.revision,recovery:s.recoveryJournal.getStatus(),workerOwnsSource:t.ownsSource,lastAcknowledgement:t.lastAcknowledgement,checkpointNodes:owner?.checkpoint?.nodes?.length??null,retainedSparseNodes:owner?.sparseNodes??null,retainedSparseReceipts:owner?.sparseReceipts?.length??null,heap:performance.memory?{used:performance.memory.usedJSHeapSize,total:performance.memory.totalJSHeapSize,limit:performance.memory.jsHeapSizeLimit}:null};});if(cdp){const metrics=(await cdp.send('Performance.getMetrics')).metrics;row.cdp=Object.fromEntries(metrics.filter(m=>['JSHeapUsedSize','JSHeapTotalSize','Nodes','Documents','Frames'].includes(m.name)).map(m=>[m.name,m.value]));}}catch(error){row.error=error.message;}receipt.telemetry.push(row);};
 for(const row of pointerSamples)for(const sample of row.samples||[])if(sample.id&&Number.isFinite(sample.inputToObservedFrameMs))actions.push({operation:'pointer-selection',view:row.view,id:sample.id,ms:sample.inputToObservedFrameMs});
 const save=()=>writeFile(path,JSON.stringify(receipt,null,2));
 const snapshot=(index)=>page.evaluate(({i,n})=>{const s=window.__viewerShell.getCadSession(),d=s.document,e=d.entities[i],other=d.entities[n-1];return {id:e.id,revision:d.revision,count:d.entities.length,start:e.geometry.start,end:e.geometry.end,other:{id:other.id,start:other.geometry.start,end:other.geometry.end},published:window.__threeEdit.getPublishedRevision()};},{i:index,n:count});
 try{
  await observe('before-edit-matrix');await save();
  for(let cycle=0;cycle<5;cycle++){
   const index=Math.floor((cycle+1)*(count-1)/6),original=await snapshot(index),dz=cycle+3;
   await page.evaluate(id=>window.__threeEdit.select(id),original.id);
   await panel.getByRole('button',{name:'Move',exact:true}).click();const form=panel.locator('fieldset.common-native-wcs');await form.getByLabel('Axis lock').selectOption('XYZ');
   for(const axis of ['X','Y','Z'])await form.getByLabel('Δ'+axis,{exact:true}).fill(axis==='Z'?String(dz):'0');
   const movePoint=p=>({...p,z:p.z+dz});
   for(const [operation,button,changed] of [['edit',form.getByRole('button',{name:'Apply',exact:true}),true],['undo',panel.getByRole('button',{name:'Undo',exact:true}),false],['redo',panel.getByRole('button',{name:'Redo',exact:true}),true],['undo',panel.getByRole('button',{name:'Undo',exact:true}),false]]){
    await observe(operation+'-before',cycle);await save();const before=await snapshot(index),t=performance.now();await button.click();
    await page.waitForFunction(({i,rev,z})=>{const d=window.__viewerShell.getCadSession().document;return d.revision>rev&&window.__threeEdit.getPublishedRevision()===d.revision&&d.entities[i].geometry.start.z===z;},{i:index,rev:before.revision,z:original.start.z+(changed?dz:0)},{timeout:120000});
    const after=await snapshot(index);assert.equal(after.id,original.id);assert.equal(after.count,original.count);assert.deepEqual(after.start,changed?movePoint(original.start):original.start);assert.deepEqual(after.end,changed?movePoint(original.end):original.end);assert.deepEqual(after.other,original.other);assert.equal(after.published,after.revision);
    actions.push({operation,id:after.id,cycle,revision:after.revision,ms:performance.now()-t,exactCoordinates:true,unrelatedUnchanged:true});await observe(operation+'-after',cycle);await save();
   }
  }
  await observe('before-native-download');await save();
  const [download]=await Promise.all([page.waitForEvent('download',{timeout:120000}),panel.getByRole('button',{name:'Save DXF',exact:true}).click()]);const bytes=await readFile(await download.path());receipt.save={bytes:bytes.length,hash:hash(bytes),exact:hash(bytes)===receipt.sourceHash};assert.equal(receipt.save.exact,true,'Undo must restore exact native DXF bytes');await observe('after-native-download');
  assert.equal(pointerSamples.length,2);assert.ok(pointerSamples.every(p=>p.count===50&&!p.failure),'100 actual pointer selection receipts required');assert.equal(actions.length,120);
 }catch(error){receipt.failures.push(error.message);throw error;}finally{await save();page.off('crash',crash);page.off('close',close);await cdp?.detach().catch(()=>{});console.log('M01_NATIVE_MOUNTED_ACTIONS '+JSON.stringify({count,actions:actions.length,save:receipt.save,failures:receipt.failures}));}
 return receipt;
}
