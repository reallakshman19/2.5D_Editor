import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {parseProject} from '../core/engineering/project-format.js';
import {compareEngineeringRevisions} from '../core/engineering/model-revision-comparison.js';
import {revisionGeometryPaths} from '../js/ui/engineering-revision-geometry-view.js';

// Real mounted workspace, original/rotated archived projects, native file
// input, actual DOM actions and downloaded change-register bytes. Never
// replace the current model through the comparison operation.
export async function runB05RevisionPanelBrowser(context,address){
 const root=process.env.PR41_BENCHMARK;if(!root)throw Error('Supply immutable PR41_BENCHMARK');
 const original=await readFile(join(root,'PR41-original.eng25d')),rotated=await readFile(join(root,'PR41-rotated.eng25d'));
 const before=parseProject(original.toString()).project.model,after=parseProject(rotated.toString()).project.model,expected=compareEngineeringRevisions(before,after),rows=[];
 for(const width of [1100,1440,1920]){
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{
   await page.setViewportSize({width,height:900});await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>Boolean(window.__viewerShell?.getRouteEngine?.()),{},{timeout:60000});
   await page.locator('#hifi-btn-piping').click();
   page.once('dialog',d=>d.accept());await page.locator('#hifi-input-project').setInputFiles({name:'PR41-rotated.eng25d',mimeType:'application/json',buffer:rotated});
   await page.waitForFunction(model=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model.routes)===JSON.stringify(model.routes),after,{timeout:60000});
   await page.evaluate(()=>{window.__b05Current=window.__viewerShell.getRouteEngine().getState().model;});
   await page.locator('details.designer-project-settings > summary').click();await page.getByRole('button',{name:'Compare project revisions',exact:true}).click();
   const dialog=page.locator('dialog').filter({hasText:'Compare saved baseline with current engineering model'}),compare=dialog.getByRole('button',{name:'Compare',exact:true}),download=dialog.getByRole('button',{name:'Export change register JSON'});
   await compare.click();assert.match(await dialog.innerText(),/Choose a saved baseline project/);assert.equal(await download.isEnabled(),false);
   await dialog.getByLabel('Saved baseline engineering project').setInputFiles({name:'PR41-original.eng25d',mimeType:'application/json',buffer:original});await compare.click();await download.waitFor();await page.waitForFunction(()=>[...document.querySelectorAll('dialog button')].some(b=>b.textContent==='Export change register JSON'&&!b.disabled));
   assert.ok(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model===window.__b05Current));
   for(const [key,value] of Object.entries(expected.counts))assert.match(await dialog.innerText(),new RegExp(key+': '+value+'(?:[^0-9]|$)'));
   await dialog.getByText('Revision geometry — projected source points',{exact:true}).click();const diagram=dialog.locator('svg[aria-label="Before and after projected source geometry"]');
   for(const plane of ['XY','XZ','YZ']){await dialog.getByLabel('Revision projection plane').selectOption(plane);assert.equal(await diagram.locator('polyline,circle').count(),revisionGeometryPaths(expected,plane).length);}
   const change=expected.rows.find(r=>r.status==='modified'&&r.beforeGeometry?.length&&r.afterGeometry?.length);assert.ok(change);await dialog.getByLabel('Revision source occurrence').selectOption(change.id);await dialog.getByLabel('Revision change type').selectOption('modified');assert.equal(await diagram.locator('polyline,circle').count(),revisionGeometryPaths(expected,'YZ',{sourceId:change.id,status:'modified'}).length);
   await dialog.getByLabel('Revision change type').selectOption('removed');assert.match(await dialog.innerText(),/No changed source points available/);
   const getRegister=async()=>{const pending=page.waitForEvent('download');await download.click();return JSON.parse(await readFile(await (await pending).path(),'utf8'));};
   const receipt=await getRegister();assert.deepEqual(receipt.counts,expected.counts);assert.deepEqual(receipt.quantities,expected.quantities);assert.deepEqual(receipt.lineage,expected.lineage);
   // Programmatically submit an actual engine mutation while modal remains
   // mounted, then confirm exported stale status; no fake UI event receipt.
   await page.evaluate(async()=>{const e=window.__viewerShell.getRouteEngine(),route=e.getRoutes().find(r=>r.nodes.length>1);await e.executePrepared([{type:'ROUTE_NODE_MOVE',payload:{routeId:route.id,nodeId:route.nodes.at(-1).id,dx:0,dy:0,dz:25}}]);});
   assert.ok(await page.evaluate(()=>window.__viewerShell.getRouteEngine().getState().model!==window.__b05Current));assert.equal((await getRegister()).staleCurrentModel,true);
   await dialog.getByRole('button',{name:'Close',exact:true}).click();assert.equal(await dialog.count(),0);assert.deepEqual(errors,[]);
   rows.push({width,counts:receipt.counts,projections:3,filter:true,download:true,stale:true,closed:true,errors});
  }finally{await page.close();}
 }
 return rows;
}
