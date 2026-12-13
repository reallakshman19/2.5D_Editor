import assert from 'node:assert/strict';
export async function auditSharedGeometryViews(page,evidence){
 const ids=await page.evaluate(()=>window.__threeEdit.getComponents().filter(c=>c.type==='PIPE'&&c.attributes?.ROUTE_ID).slice(0,2).map(c=>c.id));assert.equal(ids.length,2);
 await page.evaluate(ids=>{window.__threeEdit.select(ids[0]);window.__threeEdit.select(ids[1],true);},ids);
 await page.locator('#hifi-tab-viewer').click();assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getSharedSelection()),ids);
 await page.locator('#hifi-btn-mode-draft2d').click();assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getSharedSelection()),ids);
 await page.locator('#hifi-btn-toggle-stick').click();assert.deepEqual(await page.evaluate(()=>window.__viewerShell.getSharedSelection()),ids);
 await page.evaluate(id=>{const s=window.__viewerShell;s.selectComponent(s.getSceneComponents().find(c=>c.id===id));},ids[0]);
 await page.locator('#hifi-tab-three-edit').click();assert.deepEqual(await page.evaluate(()=>window.__threeEdit.getSelection()),[ids[0]]);
 await evidence.capture('shared-cross-view-source-selection');
 return {ids,views:['2D','2.5D','3D'],selectionPreserved:true};
}
