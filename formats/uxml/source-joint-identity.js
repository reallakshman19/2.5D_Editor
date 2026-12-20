// Preserve a verified native joint through editable route-ID namespace changes.
// This is identity transport only; no diameter, station or geometry is inferred.
import {validateNativeEquipmentGeometry} from '../../core/engineering/native-equipment-authority.js';
const attrs=c=>({...c?.derived?.engineeringAttributes,...c?.attributes});
const geom=c=>c?.derived?.engineeringGeometry;
const checked=(c,g)=>{const geometry=structuredClone(geom(c)||{});return validateNativeEquipmentGeometry(c,g,geometry).length===0?geometry.equipmentJoint||geometry.equipmentJoints?.[0]||null:null;};
const ep=(c,g,role)=>c?.anchorIds?.map(id=>g.anchors[id]).find(a=>a?.role===role)?.point;
const same=(a,b)=>a&&b&&['x','y','z'].every(k=>Number.isFinite(a[k])&&Number.isFinite(b[k])&&Math.abs(a[k]-b[k])<=1e-6);
const fixed=(old,live,original,current)=>['EP1','EP2'].every(r=>same(ep(old,original,r),ep(live,current,r)));
export function remapUnchangedSourceJointIdentity(current,original){
 const source={...original,components:Object.fromEntries(Object.entries(original.components||{}).map(([id,c])=>[id,{...c,attributes:attrs(c)}]))};
 let result=current;
 for(const [id,nozzle] of Object.entries(current.components||{})){
  const old=source.components[id],oldJoint=geom(old)?.equipmentJoint,joint=geom(nozzle)?.equipmentJoint;
  if(old?.type!=='OLET'||nozzle.type!=='OLET'||!oldJoint||!joint||joint.nozzleId!==id||oldJoint.shellId!==joint.shellId)continue;
  const oldHost=source.components[oldJoint.shellId],host=current.components[joint.shellId];
  if(oldHost?.type!=='PIPE'||host?.type!=='PIPE'||!fixed(old,nozzle,source,current)||!fixed(oldHost,host,source,current)||!checked(old,source)||!checked(oldHost,source))continue;
  const h=attrs(host),a=attrs(nozzle),prior=attrs(old),f=Number(prior['ENGINEERING-HOST-STATION-FRACTION']);
  if(!h.ROUTE_ID||!h.SEGMENT_ID||!Number.isFinite(f)||Math.abs(f*joint.shellLengthMm-joint.stationMm)>1e-6)continue;
  // Do not overwrite a conflicting live ownership assertion. The imported
  // old host segment is a known source alias, not a new current assignment.
  if((a.ROUTE_ID&&a.ROUTE_ID!==h.ROUTE_ID)||(a['ENGINEERING-HOST-SEGMENT']&&![h.SEGMENT_ID,prior['ENGINEERING-HOST-SEGMENT']].includes(a['ENGINEERING-HOST-SEGMENT']))||
   (a['ENGINEERING-HOST-STATION-FRACTION']!=null&&Math.abs(Number(a['ENGINEERING-HOST-STATION-FRACTION'])-f)>1e-9))continue;
  const attributes={...a,ROUTE_ID:h.ROUTE_ID,ENGINEERING_ATTACHMENT_ID:id,'ENGINEERING-HOST-SEGMENT':h.SEGMENT_ID,'ENGINEERING-HOST-STATION-FRACTION':f,'ENGINEERING-ATTACHMENT':JSON.stringify({segmentId:h.SEGMENT_ID,fraction:f})};
  const candidate={...nozzle,attributes,derived:{...nozzle.derived,engineeringAttributes:attributes}};
  const graph={...result,components:{...result.components,[id]:candidate}};
  if(checked(candidate,graph)&&checked(host,graph))result=graph;
 }
 return result;
}
