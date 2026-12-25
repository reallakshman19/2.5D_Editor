// The steel in a model, without cable tray, in the plain form the file writers use.
import {STEEL_MEMBER,isTrayMember} from './steel-member.js';
import {isTrayRoute} from './steel-member-edit.js';
import {routeModelToComponents} from '../../editor/route-engine-utils.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
/** @returns {{members:Object[],projectId:string,loose:number}} `loose` counts steel items without two ends. */
export function steelExportMembers(model,routeIds=null){
 const routes=(model.routes||[]).filter(r=>r.segments?.some(s=>s.kind===STEEL_MEMBER)&&!isTrayRoute(r)),wanted=routeIds&&new Set(routeIds),members=[];let loose=0;
 for(const c of routeModelToComponents(wanted?routes.filter(r=>wanted.has(r.id)):routes,[])){
  if(c.type!==STEEL_MEMBER)continue;const {ep1,ep2}=c.geometry,a=c.attributes;
  if(!finite(ep1)||!finite(ep2)||!(Math.hypot(ep2.x-ep1.x,ep2.y-ep1.y,ep2.z-ep1.z)>1e-6)){loose++;continue;}
  members.push({id:a.ROUTE_ID,segmentId:a.SEGMENT_ID,attributes:a,start:{x:ep1.x,y:ep1.y,z:ep1.z},end:{x:ep2.x,y:ep2.y,z:ep2.z}});
 }
 const seen=new Map();for(const m of members)seen.set(m.id,(seen.get(m.id)||0)+1);
 for(const m of members){if(seen.get(m.id)>1)m.id+='/'+m.segmentId;delete m.segmentId;}
 if(!wanted)loose+=(model.components||[]).filter(c=>c.type===STEEL_MEMBER&&!isTrayMember(c.attributes)).length;
 // The first steel member names the project: routes keep their order, and new ones go to the end.
 return {members,projectId:routes[0]?.id??'steel-model',loose};
}
