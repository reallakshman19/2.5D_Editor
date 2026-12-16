import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {parseProject} from '../core/engineering/project-format.js';
import {attachThreeEditEvidence} from './three-edit-browser-evidence.mjs';
// Actual archived project, real mounted inspector controls and engine, no fake DOM.
export async function runM02ScopedRigidBrowser(context,address){
 const root=process.env.PR41_BENCHMARK;if(!root)throw Error('Supply immutable PR41_BENCHMARK');
 const bytes=await readFile(join(root,'PR41-original.eng25d')),original=parseProject(bytes.toString()).project.model,receipts=[];
 for(const width of [1100,1440,1920]){
  const page=await context.newPage(),evidence=await attachThreeEditEvidence(page,'M02-scope-'+width),errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{
   await page.setViewportSize({width,height:900});await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell?.getRouteEngine?.(),null,{timeout:60000});await page.locator('#hifi-btn-piping').click();page.once('dialog',d=>d.accept());await page.locator('#hifi-input-project').setInputFiles({name:'PR41-original.eng25d',mimeType:'application/json',buffer:bytes});
   await page.waitForFunction(m=>JSON.stringify(window.__viewerShell.getRouteEngine().getRoutes())===JSON.stringify(m.routes),original,{timeout:60000});
   const before=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model),id=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getDerivedComponents().find(c=>c.type==='PIPE').id);
   await page.locator('#hifi-tab-three-edit').click();await page.waitForFunction(()=>!!window.__threeEdit?.renderer);await page.evaluate(id=>window.__threeEdit.select(id),id);
   const panel=page.locator('#hifi-panel-three-edit');await panel.getByRole('button',{name:'Edit attachment',exact:true}).click();const scope=panel.locator('details:has(> summary:text-is("Inspect engineering edit scope"))');await scope.locator('summary').click();await scope.getByLabel('Engineering edit scope').selectOption('network');await scope.getByRole('button',{name:'Inspect source scope',exact:true}).click();await scope.getByText('20 occurrences · 1 routes', {exact:false}).waitFor();
   await scope.getByLabel('Scoped engineering motion').selectOption('translate');for(const [axis,value] of [['X','123'],['Y','-45'],['Z','67']])await scope.getByLabel('Scope delta '+axis+' (mm)').fill(value);
   const apply=scope.getByRole('button',{name:'Apply selected scope edit'});await scope.getByRole('button',{name:'Preview selected scope edit'}).click();await page.waitForFunction(()=>window.__threeEdit.renderer._scene.getObjectByName('three-edit-prepared-network-preview')?.userData.changedRows>0);assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model),before);assert.equal(await apply.isEnabled(),true);await evidence.capture('M02-'+width+'-scope-preview');
   await scope.getByRole('button',{name:'Cancel scope edit preview'}).click();assert.equal(await apply.isEnabled(),false);assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model),before);await scope.getByRole('button',{name:'Preview selected scope edit'}).click();await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='Apply selected scope edit'&&!b.disabled));await apply.click();
   await page.waitForFunction(m=>window.__viewerShell.getRouteEngine().getRoutes()[0].nodes[0].x===m.routes[0].nodes[0].x+123,before);const after=await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model);for(const r of before.routes){const moved=after.routes.find(x=>x.id===r.id);for(const n of r.nodes){const q=moved.nodes.find(x=>x.id===n.id);assert.equal(q.x,n.x+123);assert.equal(q.y,n.y-45);assert.equal(q.z,n.z+67);}}assert.deepEqual(after.connections,before.connections);await evidence.capture('M02-'+width+'-scope-applied');
   await panel.getByRole('button',{name:'Undo',exact:true}).click();await page.waitForFunction(m=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model)===JSON.stringify(m),before);assert.deepEqual(errors,[]);receipts.push({width,occurrences:20,previewPure:true,cancelPure:true,sourceMove:true,undoExact:true});
  }catch(e){await evidence.failure(e);throw e;}finally{await page.close();}
 }
 await writeFile(join(process.cwd(),'artifacts','three-edit','M02-scope-receipts.json'),JSON.stringify(receipts,null,2));return receipts;
}
