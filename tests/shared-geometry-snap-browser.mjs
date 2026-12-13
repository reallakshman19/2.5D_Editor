import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
// Thirty actual source picks; no source mutation until a separate explicit Apply.
export async function auditGraphicalSourceSnaps(page,evidence,form,baseline,ownerId){
 const results=[];const snapshot=()=>page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model);
 try{
  for(const [mode,button,preset] of [['plan','#hifi-btn-mode-draft2d','plan'],['stick','#hifi-btn-toggle-stick','iso-ne'],['solid','#hifi-btn-mode-3d','iso-ne']]){
   await page.locator(button).click();await page.evaluate(p=>{const r=window.__viewerShell.renderer;r.setView(p);r.renderNow();},preset);
   const seen=[];
   for(let i=0;i<10;i++){
    await form.getByLabel('Source feature snap aperture px').fill('15');await form.getByRole('button',{name:'Pick source feature in view',exact:true}).click();await page.getByRole('region',{name:'Source feature acquisition'}).waitFor();assert.equal(await form.isVisible(),false);
    const target=await page.evaluate(async({seen,ownerId,i})=>{const s=window.__viewerShell,r=s.renderer,{toThree}=await import('/geometry/pipe-geometry.js'),{topofixPortModel}=await import('/core/engineering/topofix-port-audit.js'),{sourceFeatureRows}=await import('/editor/shared-source-feature-snap.js'),canvas=r._renderer.domElement,rect=canvas.getBoundingClientRect(),all=sourceFeatureRows(topofixPortModel(s.getRouteEngine().getState().model));r._camera.updateMatrixWorld(true);const rows=all.filter(f=>!seen.includes(f.key)&&(i%2===0?f.role==='MIDPOINT':f.role!=='MIDPOINT'));rows.sort((a,b)=>Number(b.ownerId===ownerId)-Number(a.ownerId===ownerId));for(const f of rows){const p=toThree(f.point).project(r._camera),x=rect.left+(p.x+1)*rect.width/2,y=rect.top+(1-p.y)*rect.height/2;if(Math.abs(p.x)<=1&&Math.abs(p.y)<=1&&Math.abs(p.z)<=1&&document.elementFromPoint(x,y)===canvas)return {x,y,key:f.key,point:f.point,role:f.role};}throw Error('No unobstructed distinct source feature in '+i+' acquisition');},{seen,ownerId,i});
    if(i===0)await evidence.capture('CM03-'+mode+'-armed-source-markers');const start=Date.now();await page.mouse.click(target.x,target.y);await form.waitFor({state:'visible'});const features=form.getByLabel('Picked source feature');await features.waitFor({state:'visible'});const choice=await features.locator('option').evaluateAll((nodes,key)=>nodes.find(n=>n.dataset.featureKey===key)?.value,target.key);assert.ok(choice!==undefined,'Exact source feature identity offered');await features.selectOption(choice);await form.getByRole('button',{name:'Use picked source feature',exact:true}).click();for(const k of ['x','y','z'])assert.ok(Math.abs(Number(await form.getByLabel('Viewport endpoint '+k.toUpperCase()+' mm').inputValue())-target.point[k])<1e-6);seen.push(target.key);results.push({mode,key:target.key,role:target.role,point:target.point,interactionMs:Date.now()-start});
   }
   assert.deepEqual(await snapshot(),baseline);await evidence.capture('CM03-'+mode+'-exact-source-pick');
   const values=await Promise.all(['X','Y','Z'].map(k=>form.getByLabel('Viewport endpoint '+k+' mm').inputValue()));await form.getByRole('button',{name:'Pick source feature in view',exact:true}).click();await page.getByRole('button',{name:'Cancel source pick',exact:true}).click();await form.waitFor({state:'visible'});assert.deepEqual(await Promise.all(['X','Y','Z'].map(k=>form.getByLabel('Viewport endpoint '+k+' mm').inputValue())),values);
  }return results;
 }finally{await writeFile('artifacts/three-edit/R07-graphical-snap-observations.json',JSON.stringify({completed:results.length,results},null,2));}
}
