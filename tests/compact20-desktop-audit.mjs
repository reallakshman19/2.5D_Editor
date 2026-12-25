import {discardUnsavedWork} from './unsaved-work-answer.mjs';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {attachThreeEditEvidence} from './three-edit-browser-evidence.mjs';
import {auditDesktopNavigation} from './compact20-desktop-navigation.mjs';
import {auditDesktopCommands} from './compact20-desktop-commands.mjs';
import {auditDesktopNativeTools} from './compact20-desktop-native.mjs';
import {reconcileCompactPhysical} from './compact20-physical-reconciliation.mjs';
import {auditSpatialGuideApplies} from './compact20-desktop-spatial-guides.mjs';

const expected={
 'R22-final.solidplan':'f3519a0a8b439624ecfbbea7464d8c1d2a3b0d3d473bf4b60ccfa1228615d01a',
 'R22-final.uxml':'dc9e77769519cad8ebb2663f3185e4c9448b0d8d3255f5c16b95d3532992b7ea',
 'R22-staged20-receipt.json':'02b558de0ff3a66637ce251e3d203e6be15a39ab7640f6d556ba3a11922f982a'
};
export async function runDesktopToolAudit(context,address,{width=1440,height=900}={}){
 const output='artifacts/three-edit/desktop-audit/'+width+'x'+height;
 const files={},hashes={};for(const [name,hash] of Object.entries(expected)){files[name]=gunzipSync(await readFile(new URL('./fixtures/pr41-benchmark/'+name+'.gz',import.meta.url)));hashes[name]={bytes:files[name].length,sha256:createHash('sha256').update(files[name]).digest('hex')};assert.equal(hashes[name].sha256,hash,'Pinned benchmark '+name);}
 const reference=JSON.parse(files['R22-staged20-receipt.json']);assert.equal(reference.status,'PASS');assert.equal(reference.native.items,20);assert.equal(reference.native.anchors,42);
 await mkdir(output,{recursive:true});
 const page=await context.newPage(),evidence=await attachThreeEditEvidence(page,'desktop-audit-'+width+'x'+height),rows=[],errors=[],inventory=[];
 const report={viewport:{width,height},reference:{run:49130723963,hashes},rows,errors,inventory};const persist=()=>writeFile(join(output,'receipt.json'),JSON.stringify(report,null,2));
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{if(d.type()==='confirm')await d.accept();else await d.dismiss();});await discardUnsavedWork(page);
 const read=()=>page.evaluate(()=>{const e=window.__viewerShell.getRouteEngine();return {model:e.getState().model,components:e.getDerivedComponents().map(c=>({id:c.id,type:c.type,geometry:c.geometry,attributes:c.attributes})),selection:window.__viewerShell.getSharedSelection()};});
 const panel=page.locator('#hifi-panel-three-edit'),btn=label=>panel.getByRole('button',{name:label,exact:true});
 const frames=()=>page.evaluate(async()=>{await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);});
 const load=async()=>{await page.locator('#hifi-tab-three-edit').click();const before=await page.evaluate(()=>{const s=window.__viewerShell;window.__desktopBefore=s.getRouteEngine().getState().model;});const chooser=page.waitForEvent('filechooser');await btn('Open project').click();await(await chooser).setFiles({name:'R22-final.solidplan',mimeType:'application/json',buffer:files['R22-final.solidplan']});await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getState().model!==window.__desktopBefore&&window.__threeEdit.getComponents().length===20,null,{timeout:20000});await frames();};
 const capture=async name=>{await page.screenshot({path:join(output,name.replace(/[^a-z0-9_-]+/gi,'-')+'.png')});};
 const run=async(group,name,fn,{reset=false}={})=>{const row={viewport:{width,height},group,name,status:'FAIL'};try{if(reset)await load();const errorCount=errors.length;row.observed=await fn();assert.equal(errors.length,errorCount,'Uncaught page error');row.status='PASS';}catch(e){row.error=String(e.message||e);row.stack=e.stack||null;await capture('FAIL-'+group+'-'+name).catch(()=>{});}finally{rows.push(row);console.log('PR41_DESKTOP_TOOL '+JSON.stringify(row));await persist();}return row;};
 const native=async xml=>page.evaluate(xml=>{const d=new DOMParser().parseFromString(xml,'application/xml');if(d.querySelector('parsererror'))throw Error('Invalid UXML');const sections=['Components','Anchors','Ports','Segments','Supports'];return Object.fromEntries(sections.map(k=>[k,[...d.querySelectorAll(k+' > Item')].map(x=>JSON.parse(x.getAttribute('data'))).sort((a,b)=>a.id.localeCompare(b.id))]));},xml);
 const download=async(label)=>{const d=page.waitForEvent('download');await btn(label).click();const file=await d;return {name:file.suggestedFilename(),bytes:await readFile(await file.path())};};
 const select=async(type,index=0)=>{const id=(await read()).components.filter(c=>c.type===type)[index]?.id;assert.ok(id,'Benchmark owner '+type);const q=panel.getByLabel('Search 3D model');await q.fill(id);const row=panel.locator('[data-source-id='+JSON.stringify(id)+']');if(!await row.isVisible()){const details=panel.locator('.three-edit-tree details').filter({has:row});if(await details.count())await details.locator('summary').click();}await row.click({timeout:6000});await page.waitForFunction(id=>window.__viewerShell.getSharedSelection().at(-1)===id,id);await q.fill('');return id;};
 try{
  await page.setViewportSize({width,height});await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell&&!!window.__threeEdit);
  await load();const original=await read();assert.equal(original.components.length,20);
  const pinnedNative=await native(files['R22-final.uxml'].toString('utf8')),exported=await download('Export UXML'),expectedNative=await native(exported.bytes.toString('utf8'));report.physicalReconciliation=reconcileCompactPhysical(expectedNative,pinnedNative,reference);report.baseline={components:20,anchors:42,ports:39,segments:20,supports:2};await persist();await capture('00-pinned-model');
  const recordInventory=async view=>{const actual=await page.evaluate(view=>{const root=document.querySelector(view==='3D'?'#hifi-panel-three-edit':'#hifi-panel-viewer');const selector=view==='3D'?'.three-edit-toolbar button,.three-edit-toolbar select,.three-edit-views button,.three-edit-pick-controls select,.three-edit-panel-collapse': '#hifi-viewer-toolbar button,#hifi-viewer-toolbar select,#hifi-viewer-toolbar input,#hifi-left-palette button,#hifi-right-viewbar button,#hifi-inspector-toggle,#hifi-canvas-snapbar button';return [...root.querySelectorAll(selector)].filter(n=>n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden').map(n=>({id:n.dataset.commandId||n.id||n.getAttribute('aria-label')||n.textContent.trim(),label:n.getAttribute('aria-label')||n.title||n.textContent.trim(),tag:n.tagName,disabled:n.disabled}));},view);inventory.push({view,controls:actual});};
  await recordInventory('3D');
  const ctx={page,panel,btn,read,load,frames,capture,run,select,download,native,original,expectedNative,recordInventory,files};
  await auditDesktopNavigation(ctx);await auditDesktopCommands(ctx);await auditSpatialGuideApplies(ctx);await auditDesktopNativeTools(ctx);
  report.summary={passed:rows.filter(r=>r.status==='PASS').length,failed:rows.filter(r=>r.status==='FAIL').length,observations:rows.length,errors:errors.length};return report;
 }catch(e){report.fatal=String(e.stack||e);await capture('FATAL').catch(()=>{});return report;}finally{await persist();await page.close();}
}
