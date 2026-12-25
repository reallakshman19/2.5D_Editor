// Where pipes can get a tee: a run goes straight on, and the end of another run lies on it. The run that goes on
// often has no point of its own there, when the branch was drawn from the middle of a pipe.
import {teeProblem} from '../core/engineering/tee-fit.js';
import {isPointOnSegment,isSamePoint,isSteel,teeCandidate} from './route-engine-utils.js';
import {routeNodeIndex} from './route-metrics.js';

/** The ends of a run: its points with one pipe. */
function ends(route){
 const pipes=new Map();for(const s of route.segments||[])for(const id of [s.from,s.to])pipes.set(id,pipes.has(id)?null:s);
 return (route.nodes||[]).filter(n=>pipes.get(n.id)).map(node=>({node,pipe:pipes.get(node.id)}));
}
function joint(run,nodeIndex,{branch,node,pipe}){
 const own=(run.nodes||[]).find(n=>isSamePoint(n,node)),segs=run.segments||[];
 if(own){const prevSeg=segs.find(s=>s.to===own.id),nextSeg=segs.find(s=>s.from===own.id);return prevSeg&&nextSeg?teeCandidate(run,branch,pipe,{node:own,point:own,prevSeg,nextSeg,nodeIndex}):null;}
 const split=segs.find(s=>nodeIndex[s.from]&&nodeIndex[s.to]&&isPointOnSegment(node,nodeIndex[s.from],nodeIndex[s.to]));
 return split?teeCandidate(run,branch,pipe,{point:node,split,nodeIndex}):null;
}
function* joints(runs,branches){
 const tips=branches.flatMap(branch=>ends(branch).map(end=>({...end,branch})));
 for(const run of runs){
  const nodeIndex=routeNodeIndex(run),box=['x','y','z'].map(k=>{const v=(run.nodes||[]).map(n=>n[k]);return [k,Math.min(...v)-1,Math.max(...v)+1];});
  for(const tip of tips)if(tip.branch!==run&&box.every(([k,from,to])=>tip.node[k]>from&&tip.node[k]<to)){const j=joint(run,nodeIndex,tip);if(j)yield j;}
 }
}
/**
 * The place for a tee at the selected pipe: as the run that goes on, then as the branch, then elsewhere on its run.
 * Only without a selected pipe does it look at the other runs. A place where no tee fits comes last, with its problem.
 */
export function findTeeJoint(routes,{routeId=null,segmentId=null,anywhere=false}={}){
 const pipes=(routes||[]).filter(r=>!isSteel(r)),own=pipes.filter(r=>r.id===routeId),on=j=>[j.prevSeg,j.nextSeg,j.intersectedSegment,j.branchSeg].some(s=>s?.id===segmentId);
 let misfit=null;
 const pick=list=>{for(const j of list){const problem=teeProblem(routes,j);if(!problem)return j;misfit??={...j,problem};}return null;};
 const near=[...joints(own,pipes),...joints(pipes,own)];
 return pick(segmentId?[...near.filter(on),...near.filter(j=>!on(j))]:near)||(anywhere?pick(joints(pipes,pipes)):null)||misfit;
}
