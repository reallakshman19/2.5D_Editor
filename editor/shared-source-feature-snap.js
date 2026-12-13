import {sourceSpanFeature} from './shared-working-plane.js';
// Exact source points only. Project for acquisition, never reconstruct XYZ from screen.
export function rankSourceFeatures(features,cursor,aperture,project,anchor,plane,visible){
 if(!Number.isFinite(aperture)||aperture<=0||![cursor?.x,cursor?.y].every(Number.isFinite))throw Error('Enter a positive snap aperture in CSS pixels');
 const rows=[];
 for(const f of features){if(visible&&!visible.has(f.ownerId))continue;let point;try{point=sourceSpanFeature([f.point,f.point],'start',anchor,plane);}catch{continue;}const p=project(point);if(!p||p.visible===false||![p.x,p.y,p.depth].every(Number.isFinite))continue;const distancePx=Math.hypot(p.x-cursor.x,p.y-cursor.y);if(distancePx<=aperture)rows.push({...f,point,distancePx,depth:p.depth});}
 return rows.sort((a,b)=>a.distancePx-b.distancePx||a.depth-b.depth||a.key.localeCompare(b.key));
}
export function sourceFeatureRows(portModel){
 const rows=[...portModel.ports.values()].map(p=>({key:p.key,ownerId:p.ownerId,sourceId:p.sourceId,role:p.role,point:p.point}));
 for(const owner of portModel.byId.values()){if(owner.type!=='PIPE')continue;const a=owner.ports.find(p=>p.role==='EP1'),b=owner.ports.find(p=>p.role==='EP2');if(!a||!b)continue;rows.push({key:JSON.stringify([owner.id,'MIDPOINT']),ownerId:owner.id,sourceId:owner.sourceId,role:'MIDPOINT',point:Object.fromEntries(['x','y','z'].map(k=>[k,a.point[k]+(b.point[k]-a.point[k])/2]))});}
 return rows;
}
