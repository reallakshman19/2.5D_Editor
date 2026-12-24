import {discardUnsavedWork} from './unsaved-work-answer.mjs';
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
export async function runPr45P2C(context,address){
 const page=await context.newPage(),rows=[],errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await discardUnsavedWork(page);
 const dir='artifacts/three-edit';await mkdir(dir,{recursive:true});let observed;
 const ready=()=>page.waitForFunction(()=>!!window.__viewerShell&&!!window.__cadSession);
 const snap=()=>page.evaluate(async()=>{const s=window.__cadSession,{nativeSourceWitness}=await import('/tests/native-source-witness.mjs');return {witness:await nativeSourceWitness(s),history:s.commandHistory.undoCount,redo:s.commandHistory.redoCount,dirty:s.isDirty(),key:s.recoveryRecordKey,sourceName:s.sourceName};});
 const rack=await readFile('test/benchmark-piping-rack.dxf');
 try{
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await ready();
  for(let i=0;i<12;i++){
   const name='P2C-recovery-'+i+'.dxf';await page.locator('#hifi-input-pcf').setInputFiles({name,mimeType:'application/dxf',buffer:rack});await page.waitForFunction(n=>window.__cadSession.sourceName===n,name);
   const before=await snap();
   await page.evaluate(async i=>{const s=window.__cadSession,{MoveEntitiesCommand}=await import('/core/commands/cad/index.js'),e=s.document.entities.find(x=>x.type==='LINE');await s.submitCommand(new MoveEntitiesCommand([e.id],i+1,2,3));if(i%3===1)await s.submitUndo();if(i%3===2)await s.submitSave('recovery-export.dxf');await s.recoveryJournal.whenIdle();},i);
   const saved=await snap();assert.ok(saved.key);const record=await page.evaluate(async key=>{const m=await import('/runtime/cad/native-recovery-journal.js'),db=await m.openNativeRecoveryDb();try{const row=await m.readRecoveryRecord(db,key);return {revision:row.revision,dirty:row.dirty,mode:row.mode};}finally{db.close();}},saved.key);assert.equal(record.revision,saved.witness.revision);assert.equal(record.dirty,saved.dirty);assert.equal(record.mode,'checkpoint');
   await page.reload({waitUntil:'domcontentloaded'});await ready();await page.locator('#hifi-btn-project-recover').click();
   const alternate=page.getByRole('button',{name:'Recover DXF',exact:true});if(await alternate.isVisible())await alternate.click();
   const dialog=page.getByRole('dialog').filter({hasText:'Recover native DXF'});await dialog.waitFor({state:'visible'});const select=dialog.getByLabel('Native recovery snapshot');await page.waitForFunction(key=>[...document.querySelectorAll('dialog select option')].some(o=>o.value===key),saved.key);await select.selectOption(saved.key);await dialog.getByRole('button',{name:'Restore DXF',exact:true}).click();await page.waitForFunction(n=>window.__cadSession.sourceName===n,name);await dialog.waitFor({state:'hidden'});
   const restored=await snap();assert.deepEqual(restored.witness,saved.witness);assert.equal(restored.history,saved.history);assert.equal(restored.redo,saved.redo);assert.equal(restored.dirty,saved.dirty);
   rows.push({case:i+1,mode:['dirty','undone','saved'][i%3],revision:restored.witness.revision,history:restored.history,dirty:restored.dirty,exact:true});console.log('P2C_RECOVERY_CASE '+JSON.stringify(rows.at(-1)));
  }
  assert.deepEqual(errors,[]);observed={status:'PASS',rows,errors};
 }catch(e){observed={status:'FAIL',rows,errors,error:e.stack||e.message};await page.screenshot({path:dir+'/P2C-failure.png'}).catch(()=>{});}
 finally{await writeFile(dir+'/pr45-p2c-browser.json',JSON.stringify(observed,null,2));await page.close();}
 console.log('P2C_BROWSER '+JSON.stringify(observed));return observed;
}
