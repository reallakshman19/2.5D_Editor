// Independent analytical benchmark, in explicit millimetres. No production import.
export const points=Array.from({length:7},(_,i)=>({x:6000*i,y:0,z:0}));
export const fittings=[{key:'F1',type:'FLANGE',x:3000},{key:'V1',type:'VALVE',x:9000},{key:'F2',type:'FLANGE',x:15000},{key:'T1',type:'TEE',x:21000},{key:'R1',type:'REDUCER',x:33000}];
export const supportStations=[1000,27000],branchLengths=[1500,1500];
const p=(x,y=0,z=0)=>({x,y,z});
export const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
export function expectedOccurrences(stage,rows){
 if(![6,18,20].includes(stage))throw Error('Unknown milestone');
 const expected=[];
 for(let i=0;i<6;i++){
  const a=points[i].x,b=points[i+1].x,f=fittings.find(f=>f.x>a&&f.x<b);
  if(stage===6||!f){expected.push({type:'PIPE',ep1:p(a),ep2:p(b)});continue;}
  const r=rows[f.key],length=r?.length;
  if(!(length>0&&length<b-a))throw Error('Invalid explicit catalogue face length '+f.key);
  const ep1=p(f.x-length/2),ep2=p(f.x+length/2);
  expected.push({type:'PIPE',ep1:p(a),ep2:ep1},{type:f.type,ep1,ep2,key:f.key,...(f.type==='TEE'?{reference:r.id,bp:p(f.x,0,r.branchCenterToEnd)}:{record:r.id})},{type:'PIPE',ep1:ep2,ep2:p(b)});
 }
 if(stage>=18){const z=rows.T1.branchCenterToEnd;if(!(z>0))throw Error('Missing explicit tee branch takeout');expected.push({type:'PIPE',ep1:p(21000,0,z),ep2:p(21000,0,z+1500)},{type:'PIPE',ep1:p(21000,0,z+1500),ep2:p(21000,0,z+3000)});}
 if(stage===20)for(const x of supportStations)expected.push({type:'SUPPORT',origin:p(x),record:rows.S1.id});
 return expected;
}
const near=(a,b)=>!!a&&!!b&&[a.x,a.y,a.z,b.x,b.y,b.z].every(Number.isFinite)&&distance(a,b)<=1e-5;
export function inspectOccurrences(expected,actual){
 const remaining=[...actual],matches=[],errors=[],ids=new Set();
 for(const c of actual){if(ids.has(c.id))errors.push('Duplicate identity '+c.id);ids.add(c.id);}
 for(const row of expected){const hits=remaining.filter(c=>c.type===row.type&&(!row.record||c.record===row.record)&&(!row.reference||c.reference===row.reference&&!c.record)&&(row.origin?near(row.origin,c.origin):near(row.ep1,c.ep1)&&near(row.ep2,c.ep2))&&(!row.bp||near(row.bp,c.bp)));if(hits.length!==1){errors.push('Expected unique '+JSON.stringify(row)+'; got '+hits.length);continue;}const hit=hits[0];matches.push({expected:row,actual:hit});remaining.splice(remaining.indexOf(hit),1);}
 if(remaining.length)errors.push('Unexpected occurrences '+remaining.map(c=>c.id).join(','));
 return {matches,errors};
}
// Connectivity by explicit route-node identities, never coincidence.
export function inspectConnectivity(model){
 const adjacency=new Map(),errors=[],key=(r,n)=>JSON.stringify([r,n]),add=(a,b)=>{if(!adjacency.has(a))adjacency.set(a,new Set());if(!adjacency.has(b))adjacency.set(b,new Set());adjacency.get(a).add(b);adjacency.get(b).add(a);},routes=new Map(model.routes.map(r=>[r.id,r]));
 for(const r of model.routes){const nodes=new Set(r.nodes.map(n=>n.id)),segments=new Set(r.segments.map(s=>s.id));for(const s of r.segments){if(!nodes.has(s.from)||!nodes.has(s.to)||s.from===s.to)errors.push('Bad segment '+s.id);else add(key(r.id,s.from),key(r.id,s.to));}for(const a of r.engineering||[]){const ports=Object.values(a.ports||{});if(ports.length){if(ports.some(n=>!nodes.has(n))||new Set(ports).size!==ports.length)errors.push('Bad fitting ports '+a.id);else for(const n of ports.slice(1))add(key(r.id,ports[0]),key(r.id,n));}else if(a.type==='SUPPORT'&&(!segments.has(a.anchor?.segmentId)||!Number.isFinite(a.anchor?.fraction)||a.anchor.fraction<0||a.anchor.fraction>1))errors.push('Bad support host '+a.id);}}
 for(const l of model.connections||[]){if(!routes.get(l.a?.routeId)?.nodes.some(n=>n.id===l.a.nodeId)||!routes.get(l.b?.routeId)?.nodes.some(n=>n.id===l.b.nodeId))errors.push('Dangling explicit connection '+l.id);else add(key(l.a.routeId,l.a.nodeId),key(l.b.routeId,l.b.nodeId));}
 const visited=new Set();let networks=0;for(const n of adjacency.keys()){if(visited.has(n))continue;networks++;const todo=[n];visited.add(n);while(todo.length)for(const b of adjacency.get(todo.pop()))if(!visited.has(b)){visited.add(b);todo.push(b);}}
 return {networks,connectedNodes:visited.size,errors};
}
