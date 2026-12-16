import {sourceSpanFeature} from './shared-working-plane.js';
// Exact source points only. Project for acquisition, never reconstruct XYZ from screen.
export function rankSourceFeatures(features,cursor,aperture,project,anchor,plane,visible){
 if(!Number.isFinite(aperture)||aperture<=0||![cursor?.x,cursor?.y].every(Number.isFinite))throw Error('Enter a positive snap aperture in CSS pixels');
 const rows=[];
 for(const f of eligibleSourceFeatures(features,anchor,plane,visible)){const point=f.point,p=project(point);if(!p||p.visible===false||![p.x,p.y,p.depth].every(Number.isFinite))continue;const distancePx=Math.hypot(p.x-cursor.x,p.y-cursor.y);if(distancePx<=aperture)rows.push({...f,point,distancePx,depth:p.depth});}
 return rows.sort((a,b)=>a.distancePx-b.distancePx||a.depth-b.depth||a.key.localeCompare(b.key));
}
export function sourceFeatureRows(portModel){
 const rows=[...portModel.ports.values()].map(p=>({key:p.key,ownerId:p.ownerId,sourceId:p.sourceId,role:p.role,point:p.point}));
 for(const owner of portModel.byId.values()){if(owner.type!=='PIPE'){const cp=owner.component?.geometry?.cp;if(['ELBOW','BEND','TEE','EQUAL-TEE','REDUCING-TEE','OLET'].includes(owner.type)&&owner.ports.length>=2&&['x','y','z'].every(k=>Number.isFinite(cp?.[k])))rows.push({key:JSON.stringify([owner.id,'FITTING_CP']),ownerId:owner.id,sourceId:owner.sourceId,role:'FITTING_CP',point:{x:cp.x,y:cp.y,z:cp.z}});continue;}const a=owner.ports.find(p=>p.role==='EP1'),b=owner.ports.find(p=>p.role==='EP2');if(!a||!b)continue;rows.push({key:JSON.stringify([owner.id,'MIDPOINT']),ownerId:owner.id,sourceId:owner.sourceId,role:'MIDPOINT',span:[a.point,b.point],point:Object.fromEntries(['x','y','z'].map(k=>[k,a.point[k]+(b.point[k]-a.point[k])/2]))});}
 return rows;
}

// Both the acquisition overlay and ranking use the same source/plane filter.
export function eligibleSourceFeatures(features,anchor,plane,visible){
 const rows=[];for(const f of features){if(visible&&!visible.has(f.ownerId))continue;const add=row=>{try{const point=sourceSpanFeature([row.point,row.point],'start',anchor,plane);rows.push({...row,point});}catch{/* exact source feature is outside the working plane */}};add(f);if(f.role==='MIDPOINT'&&f.span){const [a,b]=f.span,axes=['x','y','z'],d=axes.map(k=>b[k]-a[k]),length2=d.reduce((v,x)=>v+x*x,0),t=axes.reduce((v,k,i)=>v+(anchor?.[k]-a[k])*d[i],0)/length2;if(Number.isFinite(t)&&t>0&&t<1&&t!==.5){const {span,...row}=f;add({...row,key:JSON.stringify([f.ownerId,'PERPENDICULAR']),role:'PERPENDICULAR',point:Object.fromEntries(axes.map((k,i)=>[k,a[k]+t*d[i]]))});}}}return rows;
}
export function sourceNdcToCss(ndc,width,height,depth,perspective=false){
 if(![ndc?.x,ndc?.y,ndc?.z,width,height,depth].every(Number.isFinite)||width<=0||height<=0)return null;
 return {x:(ndc.x+1)*width/2,y:(1-ndc.y)*height/2,depth,visible:(!perspective||depth>0)&&Math.abs(ndc.x)<=1&&Math.abs(ndc.y)<=1&&ndc.z>=-1&&ndc.z<=1};
}
