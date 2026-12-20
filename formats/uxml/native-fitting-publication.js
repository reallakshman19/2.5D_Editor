// Extend the existing native adapter; leave vendored schema and source graph intact.
const xyz=['x','y','z'],finite=p=>p&&xyz.every(k=>Number.isFinite(p[k]));
const delta=(a,b)=>xyz.map(k=>a[k]-b[k]);
const length=v=>Math.hypot(...v);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const byRole=(rows,role)=>{const matches=rows.filter(a=>a.role===role&&finite(a.point));return matches.length===1?matches[0]:null;};
import {validEquipmentJoint} from '../../core/engineering/equipment-joint-projection.js';
import {publishOutletAnalysisDatums} from './native-outlet-analysis-datums.js';
const near=(a,b)=>finite(a)&&finite(b)&&length(delta(a,b))<=1e-6;
const point=(p,v,s)=>({x:p.x+v.x*s,y:p.y+v.y*s,z:p.z+v.z*s});
const same=(a,b)=>Math.abs(a-b)<=1e-6;
// Validate the already authored and corroborated joint against live faces.
// This is a midspan attachment declaration, never an invented endpoint pair.
function outletHost(c,original,ceg,owned,root,face,hostSegments){
 const j=validEquipmentJoint(original?.derived?.engineeringGeometry?.equipmentJoint);
 if(!j||j.nozzleId!==c.id||j.axialSlope||j.tangentialSlope)return null;
 const host=ceg.components?.[j.shellId],g=host?.derived?.engineeringGeometry||{};
 if(host?.type!=='PIPE')return null;
 const joints=[...(g.equipmentJoints||[]),g.equipmentJoint].filter(Boolean).map(validEquipmentJoint).filter(Boolean);
 if(!joints.some(k=>JSON.stringify(k)===JSON.stringify(j)))return null;
 const a=byRole(owned.get(host.id)||[],'EP1'),b=byRole(owned.get(host.id)||[],'EP2');
 if(!a||!b||!same(length(delta(a.point,b.point)),j.shellLengthMm)||!near(point(a.point,j.axis,j.shellLengthMm),b.point))return null;
 if(!same(Number(g.odMm),2*j.shellRadiusMm)||!same(Number(g.wallThicknessMm),j.shellRadiusMm-j.shellInnerRadiusMm))return null;
 const og=original.derived.engineeringGeometry;
 if(!same(Number(og.odMm),2*j.neckOuterRadiusMm)||!same(Number(og.wallThicknessMm),j.neckOuterRadiusMm-j.neckInnerRadiusMm))return null;
 const centre=point(a.point,j.axis,j.stationMm);
 if(!near(point(centre,j.normal,j.shellRadiusMm),root.point)||!near(point(centre,j.normal,j.faceDistanceMm),face.point))return null;
 const spans=hostSegments.get(host.id)||[];
 if(spans.length!==1||spans[0].startAnchorId!==a.id||spans[0].endAnchorId!==b.id)return null;
 return {version:1,kind:'MIDSPAN_RADIAL_OUTLET',confidence:'EXPLICIT_ENGINEERING',hostComponentId:host.id,hostSegmentId:spans[0].id,hostStartAnchorId:a.id,hostEndAnchorId:b.id,stationMm:j.stationMm,fraction:j.stationMm/j.shellLengthMm,centerlinePointMm:centre,outletComponentId:c.id,rootAnchorId:root.id,outletFaceAnchorId:face.id};
}

export function publishNativeFittings(adapter,ceg){
 const owned=new Map(),anchorIds=new Set(adapter.anchors.map(a=>a.id)),existingPorts=new Set(adapter.ports.map(p=>p.componentId)),hostSegments=new Map(),previewIds=new Set(),linked=new Set((ceg.topologyLinks||[]).flatMap(l=>l.anchorIds||[]));
 for(const s of adapter.segments){if(!hostSegments.has(s.componentId))hostSegments.set(s.componentId,[]);hostSegments.get(s.componentId).push(s);}
 for(const a of adapter.anchors){if(!owned.has(a.componentId))owned.set(a.componentId,[]);owned.get(a.componentId).push(a);}
 for(const c of adapter.components){
  const original=ceg.components?.[c.id],attrs=original?.attributes||{},rows=owned.get(c.id)||[];
  const ep1=byRole(rows,'EP1'),ep2=byRole(rows,'EP2'),cp=byRole(rows,'CP');
  if(c.type==='ELBOW'&&ep1&&ep2&&cp){
   // A visual route corner has no physically trimmed pipe endpoints. Never
   // promote its display-only tangent length to an analysis bend.
   const declaredPreview=original?.derived?.engineeringGeometryStatus==='VISUAL_CORNER_ONLY';
   if(declaredPreview||attrs.PREV_SEGMENT_ID&&attrs.NEXT_SEGMENT_ID&&!attrs.ENGINEERING_ATTACHMENT_ID&&attrs['ENGINEERING-BEND-BASIS']!=='EXPLICIT_ROUTE_RADIUS'){
    c.diagnostics=[...(c.diagnostics||[]),{severity:'WARNING',code:'ENGINEERING_PREVIEW_BEND',message:'Unconverted route corner: authored bend geometry and incidence are unresolved'}];
    // Keep the CEG anchors for visual/corner SIF readers. An unlinked
    // overlay is not an extra physical segment or a pair of open ends.
    const hasLinks=(c.anchorIds||[]).some(id=>linked.has(id));
    if(declaredPreview||!hasLinks){previewIds.add(c.id);c.portIds=[];c.segmentIds=[];
     if(hasLinks)c.diagnostics.push({severity:'WARNING',code:'ENGINEERING_PREVIEW_BEND_SOURCE_LINK_CONFLICT',message:'Source links retained as explicit references; a visual corner does not publish physical ports or a bend segment'});
     const {arcLengthMm,developedLengthMm,centerlineRadiusMm,angleDeg,...rest}=c.derived?.dimensions||{};
     c.derived={...c.derived,dimensions:rest,engineeringGeometryStatus:'VISUAL_CORNER_ONLY'};
    }
    continue;
   }
   const g=original?.derived?.engineeringGeometry||{},u=delta(cp.point,ep1.point),w=delta(ep2.point,cp.point),a=length(u),b=length(w);
   if(!(a>0&&b>0&&Math.abs(a-b)<=1e-6*Math.max(a,b))||!(Number(g.odMm)>0))continue;
   const angle=Math.acos(Math.max(-1,Math.min(1,dot(u,w)/(a*b)))),radius=(a+b)/2/Math.tan(angle/2);
   if(!(angle>1e-8&&angle<Math.PI-1e-8&&Number.isFinite(radius)&&radius>Number(g.odMm)/2))continue;
   const d={...c.derived?.dimensions,centerlineRadiusMm:radius,bendRadiusMm:Math.round(radius*1e9)/1e9,angleDeg:Math.round(angle*180/Math.PI*1e9)/1e9,arcLengthMm:radius*angle,developedLengthMm:radius*angle};
   // Explicitly dimensioned derived bend uses arc-based metal mass once.
   if(attrs['ENGINEERING-BEND-BASIS']==='EXPLICIT_ROUTE_RADIUS'){
    const od=Number(g.odMm),wall=Number(g.wallThicknessMm),rho=Number(attrs['MATERIAL-DENSITY-KG-M3']),w=Number(attrs['DRY-MASS-KG']??attrs.WEIGHT??attrs.dryMassKg);
    if(!(w>0)&&od>2*wall&&wall>0&&rho>0&&[ep1,ep2].every(p=>linked.has(p.id))){
     d.weightKg=Math.round(Math.PI/4*(od**2-(od-2*wall)**2)*1e-9*radius*angle*rho*1000)/1000;d.weightBasis='ARC_ESTIMATE';delete d.materialDensityKgM3;delete d.weightKgPerM;
    }
   }
   c.derived={...c.derived,dimensions:d};
  }
  // A straight-bore saddle has two physical faces, not a tee's three
  // endpoints. The root is a host attachment, not an invented pipe endpoint.
  if(c.type!=='OLET'||attrs['ENGINEERING-OUTLET-PROFILE']!=='AUTHORED_STRAIGHT_BORE')continue;
  // Prior derived host declarations cannot survive a changed or deleted host.
  const {engineeringOutletHost:historical,engineeringOutletHostStatus:previousStatus,...liveDerived}=c.derived||{};c.derived={...liveDerived,engineeringOutletHostStatus:'UNRESOLVED'};
  if(existingPorts.has(c.id)||!ep1||!ep2||!(length(delta(ep1.point,ep2.point))>0))continue;
  const root={id:c.id+':OLET_HEADER_TAP',componentId:c.id,anchorId:ep1.id,role:'OLET_HEADER_TAP',bore:c.bore,connectsTo:'ENDPOINT',maxDegree:1,diagnostics:[]};
  const face={id:c.id+':OLET_BRANCH_OUT',componentId:c.id,anchorId:ep2.id,role:'OLET_BRANCH_OUT',bore:c.bore,connectsTo:'ENDPOINT',maxDegree:1,diagnostics:[]};
  const span={id:c.id+':SEG',componentId:c.id,type:'OLET_BRANCH',startAnchorId:ep1.id,endAnchorId:ep2.id,supportAnchorId:'',bore:c.bore,length:length(delta(ep1.point,ep2.point)),lengthUnit:'MM',diagnostics:[]};
  adapter.ports.push(root,face);adapter.segments.push(span);c.portIds=[root.id,face.id];c.segmentIds=[span.id];
  const host=outletHost(c,original,ceg,owned,ep1,ep2,hostSegments);
  if(host){
   c.derived={...c.derived,engineeringOutletHost:host,engineeringOutletHostStatus:'EXPLICIT_ENGINEERING'};
   // The validated joint uses stable occurrence IDs. Refresh its parallel
   // editor route/segment declaration from the current host, not the old file.
   const ha=ceg.components[host.hostComponentId].attributes||{};
   if(typeof ha.ROUTE_ID==='string'&&ha.ROUTE_ID&&typeof ha.SEGMENT_ID==='string'&&ha.SEGMENT_ID){
    c.derived.engineeringAttributes={...c.derived.engineeringAttributes,ROUTE_ID:ha.ROUTE_ID,'ENGINEERING-HOST-SEGMENT':ha.SEGMENT_ID,'ENGINEERING-HOST-STATION-FRACTION':host.fraction};
   }
   publishOutletAnalysisDatums(adapter,c,rows,host,ep2,anchorIds);
  }
  c.diagnostics=[...(c.diagnostics||[]),{severity:'WARNING',code:'ENGINEERING_OLET_HOST_INCIDENCE',message:host?'Explicit host station published; consumer must interpret midspan incidence (not a reciprocal endpoint)':'Physical outlet faces retained; host station unresolved'}];
 }
 if(previewIds.size){adapter.ports=adapter.ports.filter(p=>!previewIds.has(p.componentId));adapter.segments=adapter.segments.filter(s=>!previewIds.has(s.componentId));}
 return adapter;
}
