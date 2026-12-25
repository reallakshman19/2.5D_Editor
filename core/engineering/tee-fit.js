import {nominalDn} from './nominal-size.js';
const far=(route,s,point)=>{const n=id=>route?.nodes?.find(x=>x.id===id),a=n(s?.from),b=n(s?.to);return a&&b?[a,b].sort((p,q)=>span(q,point)-span(p,point))[0]:null;};
const span=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z),mm=v=>Math.round(v*10)/10+' mm';
const angle=(a,p,b)=>Math.acos(Math.max(-1,Math.min(1,((a.x-p.x)*(b.x-p.x)+(a.y-p.y)*(b.y-p.y)+(a.z-p.z)*(b.z-p.z))/(span(a,p)*span(b,p)))))*180/Math.PI;
const SQUARE=.1; // degrees
/**
 * Says why a tee does not fit where a pipe of another run meets this one, or ''. With its lengths it also needs room:
 * a tee must not get shorter than the catalogue has it.
 * @param {Object[]} routes the runs of the model
 * @param {Object} joint a tee candidate
 * @param {{run?:number, branch?:number}} lengths from the centre to the ends, mm
 */
export function teeProblem(routes,joint,{run=0,branch=0}={}){
 const route=routes.find(r=>r.id===joint.routeId),other=routes.find(r=>r.id===joint.branchRouteId),at=joint.point,split=joint.prevSeg||joint.nextSeg?null:joint.intersectedSegment,ends=id=>route?.nodes?.find(n=>n.id===id);
 const legs=split?[ends(split.from),ends(split.to)]:[joint.prevSeg,joint.nextSeg].map(s=>far(route,s,at)),side=far(other,joint.branchSeg,at);
 if(!legs[0]||!legs[1]||!side||[...legs,side].some(p=>span(p,at)<=1e-6))return 'the pipes there do not make a run with a branch';
 const sizes=[joint.prevSeg,joint.nextSeg].map(s=>nominalDn(s?.properties?.size??route.spec?.size));
 if(!split&&sizes[0]!==sizes[1])return 'the run changes its size there';
 if(nominalDn(joint.branchSize)>(nominalDn(joint.runSize)??Infinity))return 'the branch is larger than the run';
 if(angle(legs[0],at,legs[1])<180-SQUARE)return 'the run turns there, and a tee needs it to go straight on';
 const turn=angle(legs[0],at,side);if(Math.abs(turn-90)>SQUARE)return `the branch meets the run at ${Math.round(Math.min(turn,180-turn)*10)/10}°, and a tee needs 90°`;
 const met=routes.filter(r=>r!==route).reduce((n,r)=>n+(r.segments||[]).filter(s=>[s.from,s.to].some(id=>{const p=r.nodes.find(x=>x.id===id);return p&&span(p,at)<=.001;})).length,0);
 if(met>1)return 'more than three pipes meet there';
 for(const [end,length] of [[legs[0],run],[legs[1],run],[side,branch]])if(length>0&&span(end,at)<=length+1e-6)return `a pipe there is ${mm(span(end,at))} long, and the tee takes ${mm(length)} of it`;
 return '';
}
