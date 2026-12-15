// Extend the existing native adapter; leave vendored schema and source graph intact.
const xyz=['x','y','z'],finite=p=>p&&xyz.every(k=>Number.isFinite(p[k]));
const delta=(a,b)=>xyz.map(k=>a[k]-b[k]);
const length=v=>Math.hypot(...v);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const byRole=(rows,role)=>{const matches=rows.filter(a=>a.role===role&&finite(a.point));return matches.length===1?matches[0]:null;};
export function publishNativeFittings(adapter,ceg){
 const owned=new Map(),existingPorts=new Set(adapter.ports.map(p=>p.componentId));
 for(const a of adapter.anchors){if(!owned.has(a.componentId))owned.set(a.componentId,[]);owned.get(a.componentId).push(a);}
 for(const c of adapter.components){
  const original=ceg.components?.[c.id],attrs=original?.attributes||{},rows=owned.get(c.id)||[];
  const ep1=byRole(rows,'EP1'),ep2=byRole(rows,'EP2'),cp=byRole(rows,'CP');
  if(c.type==='ELBOW'&&ep1&&ep2&&cp){
   // A visual route corner has no physically trimmed pipe endpoints. Never
   // promote its display-only tangent length to an analysis bend.
   if(attrs.PREV_SEGMENT_ID&&attrs.NEXT_SEGMENT_ID&&!attrs.ENGINEERING_ATTACHMENT_ID){
    c.diagnostics=[...(c.diagnostics||[]),{severity:'WARNING',code:'ENGINEERING_PREVIEW_BEND',message:'Unconverted route corner: authored bend geometry and incidence are unresolved'}];
    continue;
   }
   const g=original?.derived?.engineeringGeometry||{},u=delta(cp.point,ep1.point),w=delta(ep2.point,cp.point),a=length(u),b=length(w);
   if(!(a>0&&b>0&&Math.abs(a-b)<=1e-6*Math.max(a,b))||!(Number(g.odMm)>0))continue;
   const angle=Math.acos(Math.max(-1,Math.min(1,dot(u,w)/(a*b)))),radius=(a+b)/2/Math.tan(angle/2);
   if(!(angle>1e-8&&angle<Math.PI-1e-8&&Number.isFinite(radius)&&radius>Number(g.odMm)/2))continue;
   const d={...c.derived?.dimensions,centerlineRadiusMm:radius,angleDeg:angle*180/Math.PI,arcLengthMm:radius*angle,developedLengthMm:radius*angle};
   c.derived={...c.derived,dimensions:d};
  }
  // A straight-bore saddle has two physical faces, not a tee's three
  // endpoints. The root is a host attachment, not an invented pipe endpoint.
  if(c.type!=='OLET'||attrs['ENGINEERING-OUTLET-PROFILE']!=='AUTHORED_STRAIGHT_BORE'||existingPorts.has(c.id)||!ep1||!ep2||!(length(delta(ep1.point,ep2.point))>0))continue;
  const root={id:c.id+':OLET_HEADER_TAP',componentId:c.id,anchorId:ep1.id,role:'OLET_HEADER_TAP',bore:c.bore,connectsTo:'ENDPOINT',maxDegree:1,diagnostics:[]};
  const face={id:c.id+':OLET_BRANCH_OUT',componentId:c.id,anchorId:ep2.id,role:'OLET_BRANCH_OUT',bore:c.bore,connectsTo:'ENDPOINT',maxDegree:1,diagnostics:[]};
  const span={id:c.id+':SEG',componentId:c.id,type:'OLET_BRANCH',startAnchorId:ep1.id,endAnchorId:ep2.id,supportAnchorId:'',bore:c.bore,length:length(delta(ep1.point,ep2.point)),lengthUnit:'MM',diagnostics:[]};
  adapter.ports.push(root,face);adapter.segments.push(span);c.portIds=[root.id,face.id];c.segmentIds=[span.id];
  c.diagnostics=[...(c.diagnostics||[]),{severity:'WARNING',code:'ENGINEERING_OLET_HOST_INCIDENCE',message:'Physical outlet faces retained; host station requires explicit downstream incidence interpretation'}];
 }
 return adapter;
}
