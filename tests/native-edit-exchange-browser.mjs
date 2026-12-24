import {discardUnsavedWork} from './unsaved-work-answer.mjs';
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {attachThreeEditEvidence} from './three-edit-browser-evidence.mjs';
import {makeNativeLineFixture,nativeEditCases,expectedNativeLines,readNativeLines,verifyNativeLines,sourceForCase,targetIndices} from './native-edit-exchange-witness.mjs';
export async function runNativeEditExchanges(context,address){
 const results=[];let page=null,evidence=null;
 const start=async()=>{page=await context.newPage();page.on('dialog',d=>d.accept());await discardUnsavedWork(page);evidence=await attachThreeEditEvidence(page,'native-edit-exchange');await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell?.getCadSession?.());};
 // Do not re-click an already active workspace: a same-tab click can
 // restart its initialization without representing a cross-view transfer.
 const tab=async view=>{const id=view==='3D'?'#hifi-tab-three-edit':'#hifi-mode-switch [data-source]',button=page.locator(id);await button.waitFor({state:'visible'});if(!await button.evaluate(b=>b.classList.contains('active')))await button.click();await page.waitForFunction(id=>document.querySelector(id)?.classList.contains('active'),id);};
 const panel=view=>page.locator(view==='3D'?'#hifi-panel-three-edit':'#hifi-panel-viewer');
 // 3D Edit has the numeric panel; the drawing has the bar beside the selection with its value box.
 const controls=view=>panel(view).locator(view==='3D'?'fieldset.common-native-wcs':'.edit-box');
 const command=(view,label)=>panel(view).getByRole('button',{name:view==='3D'?label:label+' selection',exact:true});
 const names=view=>view==='3D'?{axis:'Rotation axis',angle:'Angle (deg)'}:{axis:'Turn about',angle:'Angle'};
 const origin=async form=>{for(const k of ['X','Y','Z'])await form.getByLabel('Pivot '+k,{exact:true}).fill('0');};
 const load=async(bytes,name)=>{await page.locator('#hifi-input-pcf').setInputFiles({name,mimeType:'application/dxf',buffer:Buffer.from(bytes)});await page.waitForFunction(name=>window.__viewerShell.getCadSession().sourceName===name&&window.__viewerShell.getCadSession().hasDocument(),name);};
 const snapshot=()=>page.evaluate(()=>{const d=window.__viewerShell.getCadSession().document;return {revision:d.revision,rows:d.entities.filter(e=>!e.state?.deleted&&e.type==='LINE').map(e=>({id:e.id,start:e.geometry.start,end:e.geometry.end}))};});
 const history=async(view,label)=>{const rev=(await snapshot()).revision;if(view==='3D')await panel(view).getByRole('button',{name:label,exact:true}).click();else await page.locator('#hifi-btn-'+label.toLowerCase()).click();await page.waitForFunction(r=>window.__viewerShell.getCadSession().document.revision>r,rev);};
 await mkdir('artifacts/three-edit',{recursive:true});
 try{for(const c of nativeEditCases()){
  try{
   if(!page)await start();await tab('Viewer');await load(makeNativeLineFixture(c),c.label+'-input.dxf');
   const before=await snapshot(),original=sourceForCase(c);verifyNativeLines(before.rows,original);
   const ids=targetIndices(c).map(i=>before.rows.find(r=>['x','y','z'].every(k=>r.start[k]===original[i].start[k]&&r.end[k]===original[i].end[k])).id);await page.evaluate(ids=>window.__viewerShell.setSharedSelection(ids,ids.at(-1)),ids);await page.locator('#hifi-btn-mode-draft2d').click();await tab(c.from);
   const label=c.op[0].toUpperCase()+c.op.slice(1);const to=c.from==='3D'?'Viewer':'3D';
   // The bar deletes at once, so a deletion can only wait for its Apply in 3D Edit.
   const begun=c.op!=='delete'||c.from==='3D';
   if(begun){
    await command(c.from,label).click();const form=controls(c.from),n=names(c.from);await form.waitFor({state:'visible'});
    if(c.op==='move'||c.op==='copy'){if(c.from==='3D')await form.getByLabel('Axis lock').selectOption('XYZ');for(const k of ['X','Y','Z'])await form.getByLabel('Δ'+k,{exact:true}).fill(k===c.axis.toUpperCase()?String(c.delta):'0');}
    if(c.op==='rotate'){await form.getByLabel(n.axis,{exact:true}).selectOption(c.axis.toUpperCase());if(c.from==='3D')await origin(form);await form.getByLabel(n.angle,{exact:true}).fill(String(c.angle));}
    if(c.from==='3D')await form.getByRole('button',{name:'Preview',exact:true}).click();assert.deepEqual(await snapshot(),before);
   }
   await tab(to);const resumed=controls(to),m=names(to);if(c.op==='delete')await command(to,label).waitFor({state:'visible'});else await resumed.waitFor({state:'visible'});assert.deepEqual(await snapshot(),before);assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getSharedSelection()),ids);
   if(c.op==='move'||c.op==='copy')for(const k of ['X','Y','Z'])assert.equal(Number(await resumed.getByLabel('Δ'+k,{exact:true}).inputValue()),k===c.axis.toUpperCase()?c.delta:0);
   if(c.op==='rotate'){assert.equal(await resumed.getByLabel(m.axis,{exact:true}).inputValue(),c.axis.toUpperCase());assert.equal(await resumed.getByLabel(m.angle,{exact:true}).inputValue(),String(c.angle));if(to==='3D')await origin(resumed);}
   if(c.op==='delete')await command(to,label).click();
   if(c.op!=='delete'||to==='3D')await resumed.getByRole('button',{name:c.op==='copy'&&to==='Viewer'?'Copy':'Apply',exact:true}).click();
   await page.waitForFunction(r=>window.__viewerShell.getCadSession().document.revision>r,before.revision);const after=await snapshot();assert.ok(after.revision>before.revision,'Apply must create a native revision');verifyNativeLines(after.rows,expectedNativeLines(c));
   await tab(c.from);await history(c.from,'Undo');verifyNativeLines((await snapshot()).rows,original);await history(c.from,'Redo');verifyNativeLines((await snapshot()).rows,expectedNativeLines(c));
   await tab('3D');const [download]=await Promise.all([page.waitForEvent('download'),panel('3D').getByRole('button',{name:'Save DXF',exact:true}).click()]);const bytes=await readFile(await download.path()),raw=readNativeLines(bytes.toString('utf8'));assert.equal(raw.insunits,4,'Native millimetre unit');verifyNativeLines(raw.rows,expectedNativeLines(c),{handles:true});
   await load(bytes,c.label+'-reopened.dxf');const reopened=await snapshot();verifyNativeLines(reopened.rows,expectedNativeLines(c));
   results.push({label:c.label,from:c.from,to,status:'PASS',sourceHandles:original.map(r=>r.handle),selectedHandles:targetIndices(c).map(i=>original[i].handle),bytes:bytes.length,handles:raw.rows.map(r=>r.handle),rows:raw.rows,previewPure:true,history:true});console.log('R14_NATIVE_EDIT_EXCHANGE '+JSON.stringify(results.at(-1)));
  }catch(e){results.push({label:c.label,status:'FAIL',message:e.message});console.error('R14_NATIVE_EDIT_EXCHANGE '+JSON.stringify(results.at(-1)));await evidence?.failure(e).catch(()=>{});await page?.close().catch(()=>{});page=null;evidence=null;}
  await writeFile('artifacts/three-edit/R14-native-edited-exchanges.json',JSON.stringify(results,null,2));
 }}finally{await page?.close();}
 assert.equal(results.filter(r=>r.status==='PASS').length,12,'Distinct actual edited DXF exchanges');return results;
}
