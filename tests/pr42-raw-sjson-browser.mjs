import {discardUnsavedWork} from './unsaved-work-answer.mjs';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {readRawSjsonFixture} from './three-edit-asim-source.mjs';
import {attachThreeEditEvidence} from './three-edit-browser-evidence.mjs';
// Both real file inputs, shared model publication and real rendered support
// inventories. The full kernel/round-trip witness runs in the adjacent suite.
export async function runRawSjsonSupportBrowser(context,address){
 const {bytes,receipt}=readRawSjsonFixture(),rows=[];
 for(const entry of ['3D','Smart 2D']){
  const page=await context.newPage(),evidence=await attachThreeEditEvidence(page,'A42-raw-'+entry),row={entry,status:'FAIL'};
  try{
   page.on('dialog',d=>d.accept());await discardUnsavedWork(page);
   await page.setViewportSize({width:1440,height:900});await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>!!window.__viewerShell&&!!window.__threeEdit);
   await page.locator(entry==='3D'?'#hifi-tab-three-edit':'#hifi-mode-switch [data-source]').click();
   await page.locator(entry==='3D'?'#hifi-three-edit-import':'#hifi-input-pcf').setInputFiles({name:'Sjson.json',mimeType:'application/json',buffer:bytes});
   await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getState().model.uxmlSource?.graph?.document?.sjsonInventory?.rows?.length===279,null,{timeout:90000});
   row.views=[];
   for(const v of ['3D','Smart 2D']){
    await page.locator(v==='3D'?'#hifi-tab-three-edit':'#hifi-mode-switch [data-source]').click();
    if(v==='Smart 2D'){await page.locator('#hifi-btn-mode-draft2d').click();await page.locator('#hifi-btn-toggle-stick').click();}
    await page.waitForFunction(v=>{const s=v==='3D'?window.__threeEdit.getComponents():window.__viewerShell.getSceneComponents();return s.filter(c=>c.type==='SUPPORT').length===139;},v,{timeout:30000});
    const witness=await page.evaluate(async v=>{
     const {resolveAdvisoryHost}=await import('/core/engineering/advisory-support-association.js'),m=window.__viewerShell.getRouteEngine().getState().model,byRoute=new Map(m.routes.map(r=>[r.id,r])),rows=m.components.filter(c=>c.type==='SUPPORT'),view=(v==='3D'?window.__threeEdit.getComponents():window.__viewerShell.getSceneComponents()).filter(c=>c.type==='SUPPORT'),byId=new Map(view.map(c=>[c.id,c]));
     return {view:v,supports:view.length,matched:rows.filter(c=>{const p=byId.get(c.id)?.geometry?.origin,q=c.geometry.origin;return p&&Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)<=1e-6;}).length,advisory:rows.filter(c=>{const r=byRoute.get(c.metadata?.advisoryHostRouteId);return r&&resolveAdvisoryHost(c,[r]);}).length,strict:rows.filter(c=>c.attributes?.ROUTE_ID||c.metadata?.attachment).length};
    },v);
    assert.equal(witness.supports,139);assert.equal(witness.matched,139);assert.equal(witness.advisory,135);assert.equal(witness.strict,0);
    row.views.push(witness);await evidence.capture('A42-raw-'+entry+'-'+v);
   }
   row.status='PASS';
  }catch(e){row.error=e.message;await evidence.failure(e);}finally{rows.push(row);await page.close();}
 }
 const result={source:receipt,rows,passed:rows.filter(r=>r.status==='PASS').length};await writeFile('artifacts/three-edit/A42-raw-sjson-browser.json',JSON.stringify(result,null,2));return result;
}
