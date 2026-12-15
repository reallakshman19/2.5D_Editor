import assert from 'node:assert/strict';
// Exercise the real catalogue and network transaction using an alternate pinned
// schedule. Restore the unchanged historical model before the next tool test.
export async function auditCataloguePipeApplies(c){
 const {page,btn,read,run,select}=c;
 const dialog=page.getByRole('dialog',{name:'Component catalogue'});
 for(const scope of ['SPAN','LINE'])await run('3D engineering apply','Catalogue pipe '+scope,async()=>{
  const id=await select('PIPE'),before=await read(),owner=before.components.find(x=>x.id===id),route=before.model.routes.find(r=>r.id===owner.attributes.ROUTE_ID),segment=route.segments.find(s=>s.id===owner.attributes.SEGMENT_ID);
  const size=String(segment.properties?.size??route.spec.size),old=owner.attributes['CATALOGUE-RECORD-ID'];
  const row=await page.evaluate(async({size,old})=>{const {createCatalogueLibrary}=await import('/data/catalogue/library.js'),lib=createCatalogueLibrary();return (await lib.loadFamily('PIPE')).find(r=>r.id!==old&&r.size===size&&r.source&&r.schedule&&r.odMm>0&&r.wallThicknessMm>0&&r.wallThicknessMm<r.odMm/2&&!lib.hasConflict(r.id));},{size,old});assert.ok(row,'Alternate actual pinned source pipe');
  const expected=scope==='SPAN'?[segment.id]:route.segments.filter(s=>s.kind==='PIPE'&&String(s.properties?.size??route.spec.size)===size&&s.properties?.custom?.['CATALOGUE-RECORD-ID']!==row.id).map(s=>s.id);assert.ok(expected.length>=(scope==='LINE'?2:1));
  await btn('Catalogue').click();await dialog.getByLabel('Catalogue family').selectOption('PIPE');await dialog.getByLabel('Catalogue nominal size').fill('');await dialog.getByLabel('Catalogue search').fill(row.id);await dialog.locator('[data-record-id='+JSON.stringify(row.id)+']').click({timeout:20000});
  const spanButton=dialog.getByRole('button',{name:'Apply exact pipe record to selected span',exact:true}),lineButton=dialog.getByTestId('catalogue-apply-pipe-line');await spanButton.waitFor();await lineButton.waitFor();assert.deepEqual((await read()).model,before.model,'Catalogue selection is pure');
  await (scope==='SPAN'?spanButton:lineButton).click();await dialog.waitFor({state:'detached'});
  await page.waitForFunction(({routeId,ids,record})=>{const r=window.__viewerShell.getRouteEngine().getState().model.routes.find(r=>r.id===routeId);return ids.every(id=>r.segments.find(s=>s.id===id)?.properties?.custom?.['CATALOGUE-RECORD-ID']===record);},{routeId:route.id,ids:expected,record:row.id});
  const after=await read(),r=after.model.routes.find(x=>x.id===route.id);assert.deepEqual(r.nodes,route.nodes);assert.deepEqual(r.engineering,route.engineering);assert.deepEqual(after.model.connections,before.model.connections);assert.deepEqual(after.model.routes.filter(x=>x.id!==route.id),before.model.routes.filter(x=>x.id!==route.id));
  assert.deepEqual(r.segments.filter(s=>!expected.includes(s.id)),route.segments.filter(s=>!expected.includes(s.id)));for(const s of r.segments.filter(s=>expected.includes(s.id))){assert.equal(s.properties.odMm,row.odMm);assert.equal(s.properties.wallThicknessMm,row.wallThicknessMm);assert.equal(s.properties.schedule,row.schedule);}
  await btn('Undo').click();await page.waitForFunction(m=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model)===JSON.stringify(m),before.model);assert.deepEqual((await read()).model,before.model);return {scope,record:row.id,affected:expected,undo:true};
 },{reset:true});
}
