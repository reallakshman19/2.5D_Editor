import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {serializeProject} from '../core/engineering/project-format.js';
import {mountedFamilyCases,verifyFamilyResult} from './m02-mounted-family-fixture.mjs';
import {attachThreeEditEvidence} from './three-edit-browser-evidence.mjs';
export async function runM02MountedFamilyBrowser(context,address){
 const receipts=[],failures=[];for(const c of await mountedFamilyCases()){
  const page=await context.newPage(),name='M02-family-'+c.family,evidence=await attachThreeEditEvidence(page,name),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const snapshot=()=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model);
  try{
   await page.setViewportSize({width:1440,height:900});await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell?.getRouteEngine?.(),null,{timeout:60000});await page.locator('#hifi-btn-piping').click();page.once('dialog',d=>d.accept());await page.locator('#hifi-input-project').setInputFiles({name:name+'.eng25d',mimeType:'application/json',buffer:Buffer.from(serializeProject(c.project))});await page.waitForFunction(id=>window.__viewerShell.getRouteEngine().getRoutes().some(r=>r.id===id),c.payload.routeId,{timeout:60000});
   const before=await snapshot();await page.locator('#hifi-tab-three-edit').click();await page.waitForFunction(id=>window.__threeEdit?.renderer&&window.__threeEdit.getComponents().some(c=>c.id===id),c.targetId);await page.evaluate(id=>window.__threeEdit.select(id),c.targetId);const panel=page.locator('#hifi-panel-three-edit');
   if(c.family==='PIPE'){
    await panel.getByRole('button',{name:'Catalogue',exact:true}).click();const d=page.getByRole('dialog',{name:'Component catalogue'});await d.getByLabel('Catalogue family').selectOption('PIPE');await d.getByLabel('Catalogue nominal size').fill('');await d.getByLabel('Catalogue search').fill(c.recordId);await d.locator('[data-record-id='+JSON.stringify(c.recordId)+']').click({timeout:60000});await d.getByRole('button',{name:'Inspect pipe specification change',exact:true}).click();await d.getByText('1 changed spans', {exact:false}).waitFor();assert.deepEqual(await snapshot(),before);await evidence.capture(name+'-preview');await d.getByRole('button',{name:'Apply exact pipe record to selected span',exact:true}).click();
   }else{
    // Start the existing source-bound shared-view draft, not a duplicate UI or a direct model mutation.
    await page.evaluate(({id,payload})=>window.__threeEdit.resumeGeometryDraft({componentId:id,intent:{operation:'catalogue-replace',payload}}),{id:c.targetId,payload:c.payload});const form=panel.getByRole('form',{name:'3D physical replacement'});await form.waitFor();await form.getByText(/\d+ ports/).waitFor({timeout:60000});assert.deepEqual(await snapshot(),before);await evidence.capture(name+'-preview');await form.getByRole('button',{name:'Cancel replacement',exact:true}).click();assert.deepEqual(await snapshot(),before);await page.evaluate(({id,payload})=>window.__threeEdit.resumeGeometryDraft({componentId:id,intent:{operation:'catalogue-replace',payload}}),{id:c.targetId,payload:c.payload});await form.getByText(/\d+ ports/).waitFor({timeout:60000});await form.getByRole('button',{name:'Apply replacement',exact:true}).click();
   }
   await page.waitForFunction(m=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model)!==JSON.stringify(m),before,{timeout:60000});const after=await snapshot(),components=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getDerivedComponents());verifyFamilyResult(c,after,components);await evidence.capture(name+'-applied');await panel.getByRole('button',{name:'Undo',exact:true}).click();await page.waitForFunction(m=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model)===JSON.stringify(m),before,{timeout:60000});assert.deepEqual(errors,[]);receipts.push({family:c.family,recordId:c.recordId,sourceId:c.targetId,previewPure:true,exactPhysicalWitness:true,undoExact:true,entry:c.family==='PIPE'?'catalogue chooser':'shared source-bound replacement draft'});console.log('M02_MOUNTED_FAMILY_PASS '+JSON.stringify(receipts.at(-1)));
  }catch(error){failures.push({family:c.family,message:error.message});console.error('M02_MOUNTED_FAMILY_FAIL '+JSON.stringify(failures.at(-1)));await evidence.failure(error);}finally{await page.close();}
 }
 await writeFile(join(process.cwd(),'artifacts','three-edit','M02-mounted-family-receipts.json'),JSON.stringify({receipts,failures},null,2));assert.equal(receipts.length,8,JSON.stringify(failures));return receipts;
}
