import {discardUnsavedWork} from './unsaved-work-answer.mjs';
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {DxfDocumentParser} from '../formats/dxf/parser/dxf-document-parser.js';
export async function runPr45P2B(context,address){
 const page=await context.newPage(),errors=[],rows=[],saves=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await discardUnsavedWork(page);
 const dir='artifacts/three-edit';await mkdir(dir,{recursive:true});
 const snapshot=()=>page.evaluate(()=>{const s=window.__cadSession;return {revision:s.document.revision,doc:s.document.id,rows:s.document.entities.map(e=>({handle:e.handle,type:e.type,geometry:e.geometry})),history:s.commandHistory.undoCount};});
 const tab=async view=>{const t=page.locator(view==='3D'?'#hifi-tab-three-edit':'#hifi-mode-switch [data-source]');if(!await t.evaluate(e=>e.classList.contains('active')))await t.click();};
 try{
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell&&!!window.__threeEdit);
  const bytes=await readFile('test/benchmark-piping-rack.dxf');await page.locator('#hifi-input-pcf').setInputFiles({name:'benchmark-piping-rack.dxf',mimeType:'application/dxf',buffer:bytes});await page.waitForFunction(()=>window.__cadSession.sourceName==='benchmark-piping-rack.dxf'&&window.__viewerShell.renderer.getLastCadModel()?.sourceDocument?.documentId===window.__cadSession.document?.id);
  const base=await snapshot(),target=base.rows.findIndex(e=>e.type==='LINE');assert.ok(target>=0);const start=base.rows[target].geometry.start.z??0,end=base.rows[target].geometry.end.z??0;
  await page.evaluate(i=>{const s=window.__cadSession,id=s.document.entities[i].id;window.__p2bAck=[];s.subscribe(e=>{if(['execute','undo','redo'].includes(e.reason))window.__p2bAck.push({reason:e.reason,execution:e.execution,publication:e.publication,revision:e.document.revision});});window.__viewerShell.setSharedSelection([id],id);},target);
  for(let i=0;i<30;i++){
   const view=i%2?'Viewer':'3D';await tab(view);const panel=page.locator(view==='3D'?'#hifi-panel-three-edit':'#hifi-panel-viewer');await panel.getByRole('button',{name:view==='3D'?'Move':'Move selection',exact:true}).click();const form=panel.locator(view==='3D'?'fieldset.common-native-wcs':'.edit-box');await form.waitFor({state:'visible'});if(view==='3D')await form.getByLabel('Axis lock').selectOption('XYZ');for(const k of ['X','Y','Z'])await form.getByLabel('Δ'+k,{exact:true}).fill(k==='Z'?'1':'0');const before=await snapshot();if(view==='3D')await form.getByRole('button',{name:'Preview',exact:true}).click();assert.deepEqual(await snapshot(),before);await form.getByRole('button',{name:'Apply',exact:true}).click();await page.waitForFunction(r=>window.__cadSession.document.revision===r,before.revision+1);
   const after=await snapshot(),ack=await page.evaluate(()=>window.__p2bAck.at(-1));assert.equal(ack.execution,'worker-lease');assert.equal(after.rows[target].geometry.start.z,start+i+1);assert.equal(after.rows[target].geometry.end.z,end+i+1);assert.deepEqual(after.rows.filter((_,j)=>j!==target),base.rows.filter((_,j)=>j!==target));assert.equal(after.history,i+1);assert.equal(after.doc,base.doc);rows.push({view,revision:after.revision,ack});
   if((i+1)%3===0){await tab('3D');const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#hifi-panel-three-edit').getByRole('button',{name:'Save DXF',exact:true}).click()]);const raw=await readFile(await download.path()),reopened=DxfDocumentParser.parse(raw);assert.deepEqual(reopened.entities.map(e=>({handle:e.handle,type:e.type,geometry:e.geometry})),after.rows);saves.push({revision:after.revision,bytes:raw.length,entities:reopened.entities.length});}
  }
  await tab('Viewer');for(let i=0;i<30;i++){const before=await snapshot();await page.locator('#hifi-btn-undo').click();await page.waitForFunction(r=>window.__cadSession.document.revision===r,before.revision+1);}const final=await snapshot();assert.deepEqual(final.rows,base.rows);assert.equal(final.history,0);assert.equal(rows.length,30);assert.equal(saves.length,10);assert.deepEqual(errors,[]);
  const observed={status:'PASS',rows,saves,undo:30,errors};console.log('P2B_BROWSER '+JSON.stringify(observed));return observed;
 }catch(e){const observed={status:'FAIL',rows,saves,errors,error:e.stack||e.message};console.error('P2B_BROWSER '+JSON.stringify(observed));await page.screenshot({path:dir+'/P2B-failure.png'}).catch(()=>{});return observed;}
 finally{await writeFile(dir+'/pr45-p2b-browser.json',JSON.stringify({rows,saves,errors},null,2));await page.close();}
}
