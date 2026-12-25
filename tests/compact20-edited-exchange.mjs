import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
const output='artifacts/three-edit/',keys=['x','y','z'],sections=['Components','Anchors','Ports','Segments','Supports'];
const distance=(a,b)=>Math.hypot(...keys.map(k=>a[k]-b[k]));
async function download(page,panel,label){const [d]=await Promise.all([page.waitForEvent('download'),panel.getByRole('button',{name:label,exact:true}).click()]);return readFile(await d.path());}
async function nativeRows(page,xml){return page.evaluate(({xml,sections})=>{const d=new DOMParser().parseFromString(xml,'application/xml');if(d.querySelector('parsererror'))throw Error('Invalid UXML');return Object.fromEntries(sections.map(k=>[k,[...d.querySelectorAll(k+' > Item')].map(x=>JSON.parse(x.getAttribute('data')))]));},{xml,sections});}
export async function captureCompactExchange(page,panel,read,label){
 const snapshot=await read(),project=await download(page,panel,'Save project'),xml=await download(page,panel,'Export UXML');await writeFile(output+label+'.solidplan',project);await writeFile(output+label+'.uxml',xml);const native=await nativeRows(page,xml.toString('utf8'));assert.deepEqual((await read()).model,snapshot.model,'Save and export are pure');return {label,snapshot,project,native};
}
const sorted=xs=>[...xs].sort((a,b)=>a.id.localeCompare(b.id));
export function verifyEditedExchange(before,after,op,pivot){
 assert.equal(op.kind,'rotate');assert.equal(op.axis,'Z');
 const angle=op.value*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),vector=p=>({x:c*p.x-s*p.y,y:s*p.x+c*p.y,z:p.z}),point=p=>{const d=vector(Object.fromEntries(keys.map(k=>[k,p[k]-pivot[k]])));return Object.fromEntries(keys.map(k=>[k,d[k]+pivot[k]]));};
 const near=(a,b,label)=>assert.ok(a&&b&&keys.every(k=>Number.isFinite(a[k])&&Number.isFinite(b[k]))&&distance(a,b)<1e-5,label);
 const counts={Components:20,Anchors:42,Ports:39,Segments:20,Supports:2};for(const k of sections){assert.equal(before[k].length,counts[k]);assert.equal(after[k].length,counts[k]);assert.equal(new Set(after[k].map(x=>x.id)).size,counts[k]);assert.deepEqual(sorted(after[k]).map(x=>x.id),sorted(before[k]).map(x=>x.id),k+' identity');}
 let maxAnchorErrorMm=0,frames=0;
 for(const a of before.Anchors){const b=after.Anchors.find(x=>x.id===a.id),want=point(a.point);near(b.point,want,'Rotated native anchor '+a.id);maxAnchorErrorMm=Math.max(maxAnchorErrorMm,distance(b.point,want));for(const k of ['componentId','role','sourceField','confidence'])assert.equal(b[k],a[k]);}
 for(const a of before.Components){const b=after.Components.find(x=>x.id===a.id);for(const k of ['type','anchorIds','portIds','segmentIds','sourceRefs'])assert.deepEqual(b[k],a[k]);assert.equal(b.rawAttributes['CATALOGUE-RECORD-ID'],a.rawAttributes['CATALOGUE-RECORD-ID']);assert.equal(b.rawAttributes['CATALOGUE-FIELD-SOURCES'],a.rawAttributes['CATALOGUE-FIELD-SOURCES']);assert.deepEqual(b.derived.engineeringTopologyLinks,a.derived.engineeringTopologyLinks);const g=a.derived.engineeringGeometry,h=b.derived.engineeringGeometry;
  for(const k of Object.keys(g||{})){if(['fittingRadialReference','supportPlateNormal','supportPlateLengthDirection'].includes(k)){near(h[k],vector(g[k]),'Rotated physical frame '+a.id+' '+k);frames++;}else if(k==='flangeBoltClockDeg'){assert.ok(Math.abs(h[k]-g[k])<1e-6,'Flange local clock');}else if(typeof g[k]==='number'||typeof g[k]==='string')assert.equal(h[k],g[k],a.id+' '+k);}
 }
 for(const k of ['Ports','Segments'])assert.deepEqual(sorted(after[k]),sorted(before[k]),k+' exact incidence');
 for(const a of before.Supports){const b=after.Supports.find(x=>x.id===a.id);assert.equal(b.componentId,a.componentId);assert.equal(b.supportAnchorId,a.supportAnchorId);assert.equal(b.hostCandidates.length,a.hostCandidates.length);for(const [i,h] of a.hostCandidates.entries()){const n=b.hostCandidates[i];for(const k of ['componentId','segmentId','confidence'])assert.equal(n[k],h[k]);for(const k of ['stationMm','distanceMm'])assert.ok(Math.abs(n[k]-h[k])<1e-5,'Support '+k);}}
 return {counts,maxAnchorErrorMm,frames,sourceIdsPreserved:true,incidencePreserved:true,physicalDimensionsPreserved:true,supportHostsPreserved:true};
}
export async function reopenCompactExchange(page,panel,read,exchange,evidence){
 await page.evaluate(()=>{window.__pr41BeforeReopen=window.__viewerShell.getRouteEngine().getState().model;});await page.locator('#hifi-input-project').setInputFiles({name:exchange.label+'.solidplan',mimeType:'application/json',buffer:exchange.project});await page.waitForFunction(()=>window.__viewerShell.getRouteEngine().getState().model!==window.__pr41BeforeReopen);assert.deepEqual((await read()).model,exchange.snapshot.model,'Exact edited project reopening');await page.locator('#hifi-tab-three-edit').click();await page.waitForFunction(()=>window.__threeEdit.getComponents().length===20);const xml=await download(page,panel,'Export UXML');await writeFile(output+exchange.label+'-reopened.uxml',xml);const reopened=await nativeRows(page,xml.toString('utf8'));for(const k of sections)assert.deepEqual(sorted(reopened[k]),sorted(exchange.native[k]),'Reopened '+k);await evidence.capture(exchange.label+'-reopened');
}
