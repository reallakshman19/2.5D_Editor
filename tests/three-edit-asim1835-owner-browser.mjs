import {discardUnsavedWork} from './unsaved-work-answer.mjs';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {readAsim1835Fixture} from './three-edit-asim-source.mjs';
import {attachThreeEditEvidence} from './three-edit-browser-evidence.mjs';
const families=[['GASKET'],['ELBOW','BEND'],['OLET','WELDOLET','SOCKOLET','THREADOLET'],['INSTRUMENT'],['VALVE'],['FLANGE','FBLI'],['TEE','EQUAL-TEE','REDUCING-TEE']];
export async function runAsim1835OwnerBrowser(context,address){
 const page=await context.newPage(),evidence=await attachThreeEditEvidence(page,'R03-ASIM1835-owners'),rows=[],errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await discardUnsavedWork(page);
 const three=page.locator('#hifi-panel-three-edit'),viewer=page.locator('#hifi-panel-viewer'),scope=page.getByRole('region',{name:'Delete engineering scope'});
 const view=async v=>{await page.locator(v==='3D'?'#hifi-tab-three-edit':'#hifi-mode-switch [data-source]').click();if(v==='Smart 2D'){await page.locator('#hifi-btn-mode-draft2d').click();await page.locator('#hifi-btn-toggle-stick').click();}await page.evaluate(()=>new Promise(requestAnimationFrame));};
 const openDelete=async(v,id)=>{if(v==='3D'){await page.evaluate(id=>window.__threeEdit.select(id),id);await three.getByRole('button',{name:'Delete',exact:true}).click();}
 else{await page.evaluate(id=>{const s=window.__viewerShell,c=s.getSceneComponents().find(x=>x.id===id);if(!c)throw Error('Missing source owner '+id);s.selectComponent(c);},id);await viewer.getByLabel('Common geometry commands').getByRole('button',{name:'Delete',exact:true}).click();}
 await scope.waitFor({timeout:15000});};
 const unchanged=()=>page.evaluate(()=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model)===window.__r03OwnerBaseline);
 const undo=async v=>{if(v==='3D')await three.getByRole('button',{name:'Undo',exact:true}).click();else await page.locator('#hifi-btn-undo').click();await page.waitForFunction(()=>JSON.stringify(window.__viewerShell.getRouteEngine().getState().model)===window.__r03OwnerBaseline,null,{timeout:30000});};
 try{
  await page.setViewportSize({width:1440,height:900});await page.goto(address.replace('/__engineering-test','/index.html'),{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>!!window.__viewerShell&&!!window.__threeEdit);
  await view('3D');const {bytes,receipt}=readAsim1835Fixture();await page.locator('#hifi-three-edit-import').setInputFiles({name:'ASIM-1835.sjson',mimeType:'application/json',buffer:bytes});
  await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getState().model.uxmlSource?.graph?.document?.sjsonInventory?.rows?.length===4884,null,{timeout:120000});
  await page.waitForFunction(()=>window.__threeEdit.getComponents().length===4608,null,{timeout:120000});
  const owners=await page.evaluate(families=>{const m=window.__viewerShell.getRouteEngine().getState().model;window.__r03OwnerBaseline=JSON.stringify(m);window.__r03OwnerBefore=m;return families.flatMap(types=>m.components.filter(c=>types.includes(c.type)&&Object.values(c.metadata?.portRefs||{}).some(Boolean)).slice(0,3).map(c=>({id:c.id,type:c.type})));},families);assert.ok(owners.length>=7);console.log('P9_ASIM_OWNER_INVENTORY '+JSON.stringify({target:21,available:owners.length,owners}));
  for(const [from,to] of [['3D','Smart 2D'],['Smart 2D','3D']])for(const owner of owners){
   const row={owner,from,to,status:'FAIL'};let current=from;try{
    await view(from);await openDelete(from,owner.id);
    await scope.getByRole('button',{name:'Preview deletion',exact:true}).click();await scope.getByText('Deletion preview:',{exact:false}).waitFor({timeout:30000});assert.ok(await unchanged(),'Preview mutated source');
    await view(to);current=to;await scope.getByText('Deletion preview:',{exact:false}).waitFor({timeout:30000});assert.ok(await unchanged(),'Transfer mutated source');
    await scope.getByRole('button',{name:'Apply deletion',exact:true}).click();
    await page.waitForFunction(id=>!window.__viewerShell.getRouteEngine().getState().model.components.some(c=>c.id===id),owner.id,{timeout:45000});
    row.witness=await page.evaluate(id=>{const e=window.__viewerShell.getRouteEngine(),m=e.getState().model,b=window.__r03OwnerBefore,old=new Map(b.routes.map(r=>[r.id,r])),oldOwners=new Map(b.components.map(c=>[c.id,JSON.stringify(c)])),surviving=new Map(m.routes.map(r=>[r.id,r])),links=new Map(b.connections.map(l=>[l.id,l])),receipt=m.uxmlSource.graph.document.sourceEditReceipts.at(-1);return {removed:b.components.length-m.components.length,sourceId:receipt?.liveId,disposition:receipt?.disposition,unrelated:m.components.every(c=>oldOwners.get(c.id)===JSON.stringify(c)),nodesUnmoved:m.routes.every(r=>r.nodes.every(n=>JSON.stringify(n)===JSON.stringify(old.get(r.id)?.nodes.find(x=>x.id===n.id)))),linksPreserved:m.connections.every(l=>JSON.stringify(l)===JSON.stringify(links.get(l.id))&&[l.a,l.b].every(ref=>surviving.get(ref.routeId)?.nodes.some(n=>n.id===ref.nodeId))),inventory:m.uxmlSource.graph.document.sjsonInventory.rows.length};},owner.id);
    assert.equal(row.witness.removed,1);assert.equal(row.witness.sourceId,owner.id);assert.equal(row.witness.disposition,'retain-open-ends');assert.ok(row.witness.unrelated&&row.witness.nodesUnmoved&&row.witness.linksPreserved);assert.equal(row.witness.inventory,4884);
    await evidence.capture('R03-owner-'+owner.type+'-'+owners.indexOf(owner)+'-'+from+'-to-'+to);await undo(to);assert.ok(await unchanged());row.status='PASS';
   }catch(e){row.error=e.message;await evidence.capture('R03-owner-fail-'+owner.type+'-'+owners.indexOf(owner)+'-'+from).catch(()=>{});if(!await unchanged())await undo(current);if(await scope.isVisible())await scope.getByRole('button',{name:'Cancel',exact:true}).click().catch(()=>{});}
   finally{rows.push(row);console.log('R03_OWNER_BROWSER '+JSON.stringify(row));}
  }
  return {source:receipt,rows,errors,passed:rows.filter(r=>r.status==='PASS').length,failed:rows.filter(r=>r.status==='FAIL').length};
 }catch(e){await evidence.failure(e);return {rows,errors,fatal:e.message,passed:rows.filter(r=>r.status==='PASS').length,failed:rows.filter(r=>r.status==='FAIL').length};}
 finally{await writeFile('artifacts/three-edit/R03-ASIM1835-owner-browser.json',JSON.stringify({rows,errors},null,2));await page.close();}
}
