import {inspectOccurrences,inspectConnectivity} from './staged20-witness.mjs';
// Independent hand-calculated geometry in millimetres.
export const p=(x,y=0,z=0)=>({x,y,z});
export const points=[p(0),p(2400),p(2400,1800),p(2400,1800,1200),p(2400,1800,2400)];
export const stations={assembly:p(1200),tee:p(2400,900),reducer:p(2400,1800,1800),supports:[p(300),p(2400,1450)]};
export const installedGasketMm=3.2;
export const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const near=(a,b)=>!!a&&!!b&&distance(a,b)<1e-5;
const pipe=(a,b)=>({type:'PIPE',ep1:a,ep2:b});
const part=(type,ep1,ep2,record,more={})=>({type,ep1,ep2,record,...more});
export function expectedCompact(stage,r){
 const d=r.E.centerToEnd,e1a=p(2400-d),e1b=p(2400,d),e2a=p(2400,1800-d),e2b=p(2400,1800,d),mid=p(2400,1800,1200),last=p(2400,1800,2400);
 const result=[part('ELBOW',e1a,e1b,r.E.id),part('ELBOW',e2a,e2b,r.E.id),pipe(e2b,mid)];
 if(stage===6)return [...result,pipe(points[0],e1a),pipe(e1b,e2a),pipe(mid,last)];
 const lengths=[r.F1.length,installedGasketMm,r.V1.faceToFaceMm,installedGasketMm,r.F1.length],records=[r.F1,r.G,r.V1,r.G,r.F1],types=['FLANGE','GASKET','VALVE','GASKET','FLANGE'];
 let x=1200-lengths.reduce((a,b)=>a+b,0)/2;result.push(pipe(points[0],p(x)));for(let i=0;i<5;i++){result.push(part(types[i],p(x),p(x+lengths[i]),records[i].id));x+=lengths[i];}result.push(pipe(p(x),e1a));
 const a=p(2400,900-r.T1.length/2),b=p(2400,900+r.T1.length/2),t=p(2400,900,r.T1.branchCenterToEnd),t1=p(2400,900,t.z+900),t2=p(2400,900,t.z+1500);
 result.push(pipe(e1b,a),part('TEE',a,b,undefined,{bp:t,...(stage>=18?{reference:r.T1.id}:{})}),pipe(b,e2a),pipe(t,t1),pipe(t1,t2));
 const c=p(2400,1800,1800-r.R1.length/2),d2=p(2400,1800,1800+r.R1.length/2);result.push(pipe(mid,c),part('REDUCER',c,d2,r.R1.id),pipe(d2,last));
 if(stage===20)for(const origin of stations.supports)result.push({type:'SUPPORT',origin,record:r.S1.id});
 return result;
}
export function inspectCompact(stage,r,snapshot){
 const expected=expectedCompact(stage,r),geometry=inspectOccurrences(expected,snapshot.components),connectivity=inspectConnectivity(snapshot.model),errors=[...geometry.errors,...connectivity.errors];
 if(expected.length!==stage||snapshot.components.length!==stage)errors.push('Wrong milestone count');
 if(connectivity.networks!==1)errors.push('Not one explicit connected network');
 if(stage>=18){
  const gs=snapshot.components.filter(c=>c.type==='GASKET');if(gs.length!==2||gs.some(c=>Math.abs(distance(c.ep1,c.ep2)-installedGasketMm)>1e-5))errors.push('Installed gasket thickness differs');
  const es=snapshot.components.filter(c=>c.type==='ELBOW');if(es.length!==2||es.some(c=>Math.abs(distance(c.ep1,c.ep2)-Math.SQRT2*r.E.centerToEnd)>1e-5))errors.push('Elbow takeout differs');
  const down=snapshot.components.find(c=>c.type==='PIPE'&&near(c.ep2,points.at(-1))),red=snapshot.components.find(c=>c.type==='REDUCER');if(!down||!red||![down.odMm,red.smallOdMm,red.odMm].every(Number.isFinite)||Math.abs(down.odMm-r.Pout.odMm)>1e-6||Math.abs(red.smallOdMm-r.Pout.odMm)>1e-6||Math.abs(red.odMm-r.P.odMm)>1e-6)errors.push('Reducer/pipe diameter differs');
 }
 if(stage===20)for(const support of snapshot.components.filter(c=>c.type==='SUPPORT')){
  const route=snapshot.model.routes.find(x=>x.id===support.routeId),rec=route?.engineering.find(x=>x.id===support.id),seg=route?.segments.find(x=>x.id===rec?.anchor?.segmentId),a=route?.nodes.find(n=>n.id===seg?.from),b=route?.nodes.find(n=>n.id===seg?.to),f=rec?.anchor?.fraction;
  if(!a||!b||!Number.isFinite(f)||!near(support.origin,p(a.x+(b.x-a.x)*f,a.y+(b.y-a.y)*f,a.z+(b.z-a.z)*f)))errors.push('Support anchor/XYZ differs '+support.id);
 }
 return {geometry,connectivity,errors};
}
