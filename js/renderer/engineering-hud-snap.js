import {isVisualRouteCorner} from '../../core/engineering/visual-route-corner.js';
// Engineering points are PCF WCS millimetres, never native DXF planar vertices.
import {SCENE_PER_MM, sceneXYZ} from '../../core/engineering/scene-axes.js';
import {nominalSizeToDn} from '../../core/engineering/nominal-size.js';
import {solidPoints} from '../../core/engineering/solid-outline.js';
import {worldPerCssPixel} from './engineering-screen-pick-policy.js';

const xyz=['x','y','z'];
const finite=p=>p&&xyz.every(k=>Number.isFinite(p[k]));
const vec=(a,b)=>xyz.map(k=>b[k]-a[k]);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const at=(a,d,t)=>Object.fromEntries(xyz.map((k,i)=>[k,a[k]+d[i]*t]));
const distance=(a,b)=>Math.hypot(...vec(a,b));
const clamp=t=>Math.max(0,Math.min(1,t));
const point=p=>({x:p.x,y:p.y,z:p.z});
const nominal=v=>nominalSizeToDn(v)??Number(v);
const priority={INT:0,END:1,MID:2,CEN:3,PERP:4,NEA:5};

export function modelSnapTolerance(renderer,camera,height,pixels,rawPoint){
  const engineering=renderer?._isCadMode===false;
  let depth;
  if(camera?.isPerspectiveCamera){
    const target=renderer?._controls?.target,position=camera.position;
    if(rawPoint&&finite(rawPoint)&&camera.getWorldDirection&&position?.clone){
      const q=position.clone().set(...(engineering?sceneXYZ(rawPoint.x,rawPoint.y,rawPoint.z):xyz.map(k=>rawPoint[k])));
      depth=q.sub(position).dot(camera.getWorldDirection(position.clone()));
    }else depth=position?.distanceTo?.(target);
  }
  const scale=worldPerCssPixel(camera||{},height,depth);
  return scale==null?50:pixels*scale/(engineering?SCENE_PER_MM:1);
}

function engineeringComponents(engine){
  if(typeof engine?.getDerivedComponents==='function')return engine.getDerivedComponents()||[];
  // Compatibility with standalone/older route adapters, not the production projection.
  const spans=(engine?.getRoutes?.()||[]).flatMap(r=>(r.nodes||[]).slice(1).map((b,i)=>({
    id:`route-${r.id}-seg-${i}`,type:'PIPE',geometry:{ep1:r.nodes[i],ep2:b,bore:r.spec?.size??r.size}
  })));
  return spans.concat(engine?.getInlineComponents?.()||[]);
}

function screenProjection(renderer,ndc){
  if(!ndc?.rect||!renderer?.projectWorldToNdc)return null;
  const {width,height}=ndc.rect;
  if(!(width>0&&height>0))return null;
  renderer._camera?.updateMatrixWorld?.(true);
  return p=>{
    const q=renderer.projectWorldToNdc(...sceneXYZ(p.x,p.y,p.z),true);
    if(!q||![q.x,q.y,q.z].every(Number.isFinite)||q.z< -1||q.z>1)return null;
    // Perspective projection is rational in segment parameter; recover
    // clip w from NDC z and the perspective camera projection coefficients.
    const matrix=renderer._camera?.projectionMatrix?.elements;
    const w=renderer._camera?.isPerspectiveCamera&&matrix?matrix[14]/(q.z+matrix[10]):1;
    return {x:(q.x-ndc.x)*width/2,y:(q.y-ndc.y)*height/2,z:q.z,w};
  };
}

// A true spatial intersection, not an apparent intersection of projected pipes.
function intersection(a,b){
  const u=a.d,v=b.d,w=vec(b.a,a.a),uu=dot(u,u),uv=dot(u,v),vv=dot(v,v),uw=dot(u,w),vw=dot(v,w),den=uu*vv-uv*uv;
  if(den<=1e-12*uu*vv)return null;
  const s=(uv*vw-vv*uw)/den,t=(uu*vw-uv*uw)/den;
  if(s< -1e-9||s>1+1e-9||t< -1e-9||t>1+1e-9)return null;
  const p=at(a.a,u,s),q=at(b.a,v,t);
  return distance(p,q)<1e-6?p:null;
}

export function resolveEngineeringSnap({engine,renderer,rawPoint,basePoint,modes,tolerance,pixels,ndc,acceptPoint=()=>true,bore}){
  const project=screenProjection(renderer,ndc),aperture=project?pixels:tolerance;
  const requested=new Set(modes),candidates=[],segments=[];
  const add=(mode,p,owner,portBore)=>{
    if(!requested.has(mode)||!finite(p)||!acceptPoint(p))return;
    const hit=project?.(p);
    if(project&&!hit)return;
    const d=hit?Math.hypot(hit.x,hit.y):distance(rawPoint,p);
    if(d>aperture)return;
    const mismatch=nominal(bore)>0&&nominal(portBore)>0&&Math.abs(nominal(bore)-nominal(portBore))>0.5;
    candidates.push({mode,point:point(p),entityId:owner,distance:d,depth:hit?.z??0,proximity:distance(rawPoint,p),
      ...(mismatch?{warning:`Bore mismatch: ${nominal(bore)} → ${nominal(portBore)} mm`}:{})});
  };
  for(const c of engineeringComponents(engine)){
    if(isVisualRouteCorner(c))continue;
    const g=c.geometry||c,id=c.id;
    if(!id)continue;
    const solid=solidPoints(c);if(solid){for(const p of solid.ends)add('END',p,id);for(const p of solid.middles)add('MID',p,id);for(const p of solid.centres)add('CEN',p,id);continue;}
    const a=g.ep1,b=g.ep2,bp=g.bp;
    add('END',a,id,a?.bore??g.bore??c.attributes?.SIZE);
    add('END',b,id,b?.bore??g.outletBore??g.bore??c.attributes?.SIZE);
    add('END',bp,id,bp?.bore??g.branchBore);
    add('CEN',g.cp,id);
    // Only genuine straight pipe spans have a centerline midpoint or straight-line foot.
    if(c.type!=='PIPE'||!finite(a)||!finite(b))continue;
    const d=vec(a,b),lengthSq=dot(d,d);
    if(lengthSq<1e-12)continue;
    add('MID',at(a,d,.5),id,g.bore);
    const near=clamp(dot(vec(a,rawPoint),d)/lengthSq);
    let screenNear=near,close=distance(rawPoint,at(a,d,near))<=tolerance;
    const pa=project?.(a),pb=project?.(b);
    if(pa&&pb){
      const x=pb.x-pa.x,y=pb.y-pa.y,den=x*x+y*y,f=den?clamp(-(pa.x*x+pa.y*y)/den):0;
      close=Math.hypot(pa.x+f*x,pa.y+f*y)<=pixels;
      const w=(1-f)*pb.w+f*pa.w;
      if(w>0&&Number.isFinite(w))screenNear=f*pa.w/w;
    }
    add('NEA',at(a,d,screenNear),id,g.bore);
    if(finite(basePoint)){
      const t=dot(vec(a,basePoint),d)/lengthSq;
      if(t>=0&&t<=1)add('PERP',at(a,d,t),id,g.bore);
    }
    // Restrict pairwise intersection tests to spans close to the projected cursor.
    if(requested.has('INT')&&close)segments.push({a,d,id});
  }
  for(let i=0;i<segments.length;i++)for(let j=i+1;j<segments.length;j++){
    const p=intersection(segments[i],segments[j]);if(p)add('INT',p,segments[i].id);
  }
  // Discrete features take precedence over continuous NEA; deterministic ties
  // favour the closest model depth, then the nearest visible surface.
  const discrete=candidates.filter(c=>c.mode!=='NEA');
  const pool=discrete.length?discrete:candidates;
  pool.sort((a,b)=>Math.abs(a.distance-b.distance)>1e-6?a.distance-b.distance:
    priority[a.mode]-priority[b.mode]||a.proximity-b.proximity||a.depth-b.depth||a.entityId.localeCompare(b.entityId));
  return pool[0]||null;
}
