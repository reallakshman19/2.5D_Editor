import {discardUnsavedWork} from './unsaved-work-answer.mjs';
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
export async function runPr45R03Runtime(context,address){
 const page=await context.newPage(),errors=[],rows=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await discardUnsavedWork(page);
 const dir='artifacts/three-edit';await mkdir(dir,{recursive:true});
 const run=async(name,fn)=>{try{rows.push({name,status:'PASS',observed:await fn()});}catch(e){rows.push({name,status:'FAIL',error:e.stack||e.message});}console.log('PR45_R03_RUNTIME '+JSON.stringify(rows.at(-1)));await writeFile(dir+'/pr45-r03-runtime.json',JSON.stringify({rows,errors},null,2));};
 try{
  await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell&&!!window.__cadCoordinator);
  const bytes=await readFile('test/benchmark-piping-rack.dxf');
  await run('CF1 actual rack asynchronous acquisition preserves original bytes and published source identity',async()=>{
   await page.locator('#hifi-input-pcf').setInputFiles({name:'benchmark-piping-rack.dxf',mimeType:'application/dxf',buffer:bytes});
   await page.waitForFunction(()=>{const s=window.__cadSession,r=window.__viewerShell.renderer;return s.sourceName==='benchmark-piping-rack.dxf'&&r.getLastCadModel()?.sourceDocument?.documentId===s.document?.id;},null,{timeout:90000});
   const receipt=await page.evaluate(async()=>{const s=window.__cadSession,{DxfDocumentWriter}=await import('/formats/dxf/writer/dxf-document-writer.js'),raw=DxfDocumentWriter.writeBytes(s.document);return {count:s.document.entities.length,primitives:s.renderModel.primitives.length,exact:raw.length===s.authority.originalBytes.length&&raw.every((x,i)=>x===s.authority.originalBytes[i])};});assert.ok(receipt.count>0&&receipt.primitives>0&&receipt.exact);return receipt;
  });
  await run('CF2 ten real worker supersessions retain previously published source',async()=>{
   const result=await page.evaluate(async()=>{const s=window.__cadSession,old=s.document,source=s.authority.originalBytes,rows=[];for(let i=0;i<10;i++){const p=s.loadDxfAsync(source,'retired-'+i+'.dxf');s.cancelPendingLoad();let code;try{await p;}catch(e){code=e.code;}rows.push({code,retained:s.document===old});}return rows;});
   assert.equal(result.length,10);assert.ok(result.every(r=>r.code==='CAD_LOAD_SUPERSEDED'&&r.retained));return result;
  });
  await run('GF1 actual cross-workspace publication matches source revision after rack import',async()=>{
   const before=await page.evaluate(()=>({id:window.__cadSession.document.id,revision:window.__cadSession.document.revision,count:window.__cadSession.document.entities.length}));
   for(let i=0;i<3;i++){await page.locator('#hifi-tab-three-edit').click();await page.waitForFunction(()=>window.__threeEdit.getPublishedRevision()===window.__cadSession.document.revision);await page.locator('#hifi-mode-switch [data-source]').click();}
   const after=await page.evaluate(()=>({id:window.__cadSession.document.id,revision:window.__cadSession.document.revision,count:window.__cadSession.document.entities.length}));assert.deepEqual(after,before);assert.deepEqual(errors,[]);return {transfers:6,...after};
  });
 }finally{await page.close();}
 return {passed:rows.filter(r=>r.status==='PASS').length,failed:rows.filter(r=>r.status==='FAIL').length,rows,errors};
}
