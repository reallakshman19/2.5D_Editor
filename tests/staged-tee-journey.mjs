import assert from 'node:assert/strict';
// Designer journey for a tee whose catalogue row gives no weld-end wall or branch OD.
// The editor refuses such a row on a straight pipe, so the tee is drawn with the TEE
// tool from the row's published lengths, and the row is saved later as a reference.
// A saved project has no undefined fields; drop only those so that every other value,
// null and empty text included, is still compared exactly after reopening.
export const withoutUndefined=v=>Array.isArray(v)?v.map(withoutUndefined):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).map(([k,x])=>[k,withoutUndefined(x)])):v;
export async function refuseCatalogueTeeInsertion(page,{row,station,read}){
 const form=page.getByRole('form',{name:'3D catalogue insertion'}),before=await read();
 await page.getByRole('dialog',{name:'Component catalogue'}).getByRole('button',{name:'Use in insertion',exact:true}).click();
 await form.waitFor({state:'visible'});await form.getByTestId('catalogue-tee-insertion-guidance').waitFor();
 await form.getByLabel('Catalogue insertion station mm').fill(String(station));await form.getByLabel('Catalogue insertion orientation').selectOption('Z+');
 await form.getByRole('button',{name:'Preview insertion',exact:true}).click();
 await form.getByText(/^Catalogue tee not inserted: weld-end dimensions not verified/).waitFor({timeout:20000});
 assert.equal(await form.getByRole('button',{name:'Apply insertion',exact:true}).isDisabled(),true,'A refused tee cannot be applied');
 assert.deepEqual((await read()).model,before.model,'Refused catalogue tee must leave the model unchanged');
 await form.getByRole('button',{name:'Cancel',exact:true}).click();await form.waitFor({state:'detached'});
 return {type:'TEE',record:row.id,refused:true};
}
export async function placeGeometryTee(page,{row,host,station,pipe,read}){
 const before=await read(),hud=page.locator('.hud-overlay[data-hud-mode="insert-component"]');
 await page.locator('#hifi-tool-tee').click();
 // The tool takes tees of the catalogue; this one has sizes of its own, so they are entered by hand.
 await page.locator('.edit-strip').getByLabel('How',{exact:true}).selectOption({label:'Enter sizes by hand…'});await hud.waitFor({state:'visible'});
 await page.waitForFunction(id=>{const c=window.__hudApi.getState().insertContext;return c?.component==='TEE'&&c.segmentId===id;},host.segmentId,{timeout:10000});
 // Direction first: a change of identity clears dimensions typed for another fitting.
 await hud.locator('[data-field="facing"]').selectOption('Z+');
 const values={stationMm:station,length:row.length,branchLength:row.branchCenterToEnd,odMm:pipe.odMm,wallThicknessMm:pipe.wallThicknessMm,branchOdMm:pipe.odMm,branchWallThicknessMm:pipe.wallThicknessMm};
 for(const [field,value] of Object.entries(values))await hud.locator('[data-field="'+field+'"]').fill(String(value));
 await page.waitForFunction(()=>window.__hudApi.getState().placementPreview?.portCount===3,null,{timeout:20000});
 assert.deepEqual((await read()).model,before.model,'Preview must be pure');
 await hud.locator('[data-action="commit-insert"]').click();
 await page.waitForFunction(n=>window.__viewerShell.getRouteEngine().getDerivedComponents().length===n,before.components.length+2,{timeout:20000});
 await page.keyboard.press('Escape');await page.waitForFunction(()=>window.__hudApi.getState().mode==='idle');
 return {type:'TEE',source:'geometry',...values};
}
export async function saveCatalogueTeeReference(page,{row,teeId,select,read}){
 const before=await read(),dialog=page.getByRole('dialog',{name:'Component catalogue'});
 await select(teeId);await page.getByRole('button',{name:'Replace from catalogue',exact:true}).click();await dialog.waitFor();
 await dialog.getByLabel('Catalogue family').selectOption('FITTING');await dialog.getByLabel('Catalogue nominal size').fill('');await dialog.getByLabel('Catalogue search').fill(row.id);
 await dialog.locator('[data-record-id='+JSON.stringify(row.id)+']').click({timeout:20000});
 const replace=dialog.getByRole('button',{name:'Replace at existing ports',exact:true});
 await dialog.getByText(/^3 physical ports\./).waitFor({timeout:20000});
 assert.equal(await replace.isDisabled(),true,'Unverified weld ends cannot be adopted');
 await dialog.getByRole('button',{name:'Keep existing geometry and save reference',exact:true}).click();await dialog.waitFor({state:'detached'});
 const after=await read(),was=before.components.find(c=>c.id===teeId),is=after.components.find(c=>c.id===teeId);
 assert.equal(is.reference,row.id);assert.ok(!is.record,'A reference is not a catalogue assignment');
 assert.deepEqual(after.components.map(c=>c.id===teeId?{...c,reference:null}:c),before.components.map(c=>c.id===teeId?{...was,reference:null}:c),'Saving a reference must not change geometry');
 return {type:'TEE catalogue reference',record:row.id};
}
