import {isSolidType} from '../../core/engineering/shape-solid.js';
import {shapeSolid} from '../../core/engineering/shape-solid.js';
import {placedCorners} from '../../core/engineering/placed-object.js';
import {scenePoint,modelPoint} from '../../core/engineering/scene-axes.js';
import {radialEquipmentWallBuffers} from '../../geometry/radial-equipment-wall.js';
import {derivedMeshRecord} from '../../core/engineering/derived-solid.js';
import {componentOutsideDiameter,pipeInnerRatio} from '../../core/engineering/physical-dimensions.js';
import {componentWallBuffers,workerGeometryType,taperedWallBuffers} from '../../geometry/annular-wall-kernel.js';
import {supportSolidAssembly} from '../../geometry/support-solid-assembly.js';
import {supportPrism} from '../../geometry/support-polygon-prism.js';
import {steelPrism} from '../../geometry/steel-member-prism.js';
import {supportAssembly} from '../../geometry/support-assembly-kernel.js';
import {supportPlateProfile} from '../../core/engineering/support-plate.js';
import {componentToGeometryView} from '../../core/geometry/geometry-view.js';
import {writeMeshTags} from './mesh-tags.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const scene=p=>scenePoint(p);
const local=(g,o)=>{const out={...g};for(const k of ['ep1','ep2','cp','bp'])if(finite(g[k]))out[k]={x:g[k].x-o.x,y:g[k].y-o.y,z:g[k].z-o.z};return out;};
function fromBuffers(b,o){
 if(!b||!finite(o))return null;const vertices=[];
 for(let i=0;i<b.positions.length;i+=3){const m=modelPoint({x:b.positions[i],y:b.positions[i+1],z:b.positions[i+2]});vertices.push({x:o.x+m.x,y:o.y+m.y,z:o.z+m.z});}
 return {vertices,indices:b.indices,...((b.closed===false||b.boundaryWarnings?.length)?{warning:[b.closed===false?(b.basis||'non-manifold authored support boundary exported as actual mesh; solid operations may be unresolved'):'',...(b.boundaryWarnings||[])].filter(Boolean).join('; ')}:{})};
}
/** A component of the graph, or a part that brings its own geometry because it is drawn another way. */
export function physicalDxfMesh(component,graph,policy){
 const c={id:component.id,type:component.type,attributes:component.attributes,geometry:component.geometry||componentToGeometryView(component,graph).geometry},g=c.geometry;
 if(c.type==='DERIVED-SOLID'){
  const m=derivedMeshRecord(g.solidMesh);if(!m||!finite(g.origin))return null;const vertices=[];
  for(let i=0;i<m.positionsMm.length;i+=3)vertices.push({x:g.origin.x+m.positionsMm[i],y:g.origin.y+m.positionsMm[i+1],z:g.origin.z+m.positionsMm[i+2]});
  return {vertices,indices:m.indices};
 }
 if(c.type==='SHAPE'){const s=shapeSolid(c);if(!s)return null;const vertices=[];for(let i=0;i<s.positions.length;i+=3)vertices.push({x:s.origin.x+s.positions[i],y:s.origin.y+s.positions[i+1],z:s.origin.z+s.positions[i+2]});return {vertices,indices:s.indices};}
 if(c.type==='PLACED-OBJECT'){const vertices=placedCorners(c);return vertices&&{vertices,indices:[0,2,1,0,3,2,4,5,6,4,6,7,...[0,1,2,3].flatMap(i=>{const j=(i+1)%4;return [i,j,j+4,i,j+4,i+4];})],warning:'placed GLB object written as a box of its size'};}
 if(c.type==='STEEL-MEMBER'){const s=steelPrism(c,{precision:Float64Array});return s&&fromBuffers(s.buffers,s.buffers.origin);}
 if(c.type==='SUPPORT'){
  if(g.vesselSaddle){const packet=componentWallBuffers(c,policy,{precision:Float64Array});return packet&&fromBuffers(packet,packet.origin);}
  if(g.supportProfile==='SOLID_ASSEMBLY'){const b=supportSolidAssembly(c,{mesh:true,precision:Float64Array});return b&&fromBuffers(b,b.origin);}
  if(g.supportProfile==='POLYGON_PRISM'){const b=supportPrism(c,{mesh:true});return b&&fromBuffers(b,b.origin);}
  if(g.supportProfile==='BOX_ASSEMBLY'){const b=supportAssembly(c,{mesh:true});return b&&fromBuffers(b,b.origin);}
  const p=supportPlateProfile(c);if(!p)return null;
  const b=supportAssembly({...c,geometry:{...g,supportProfile:'BOX_ASSEMBLY',supportAssemblySections:[0,0,g.supportPlateOffsetMm,p.length,p.width,p.thickness].join(',')}},{mesh:true});
  return b&&fromBuffers(b,b.origin);
 }
 if(!finite(g.ep1)||!finite(g.ep2))return null;
 const o=g.ep1,copy={...c,geometry:local(g,o)};
 const declared=component.derived?.engineeringGeometry;
 if(['PIPE','OLET'].includes(c.type)&&(declared?.equipmentJoint||declared?.equipmentJoints)&&!(g.equipmentJoint||g.equipmentJoints))return null;
 if(c.type==='OLET'&&(g.equipmentJoint||g.equipmentJoints))return fromBuffers(radialEquipmentWallBuffers(c,Math.max(8,policy.exportDxfPipeRadialSegments)),o);
 if(c.type==='EQUIPMENT-SHELL'&&g.vesselHeads){const packet=componentWallBuffers(c,policy);return packet&&fromBuffers(packet,packet.origin||o);}
 if(['PIPE','NOZZLE','EQUIPMENT-SHELL'].includes(c.type)){
  if(g.equipmentJoint||g.equipmentJoints){const joint=radialEquipmentWallBuffers(c,Math.max(8,policy.exportDxfPipeRadialSegments));return joint?fromBuffers(joint,o):null;}
  const od=componentOutsideDiameter(c),ratio=pipeInnerRatio(c);if(od===null||ratio===null)return null;
  const r=od*.0005,b=taperedWallBuffers(scene(copy.geometry.ep1),scene(copy.geometry.ep2),r,r*ratio,r,r*ratio,policy.exportDxfPipeRadialSegments);
  return fromBuffers(b,o);
 }
 return fromBuffers(componentWallBuffers(copy,policy),o);
}
export function wantsPhysicalDxfMesh(c,policy){
 if(isSolidType(c.type))return true;
 if(['PIPE','NOZZLE','EQUIPMENT-SHELL'].includes(c.type))return policy.exportDxfPipeMeshes===1;
 if(c.type==='STEEL-MEMBER')return policy.exportDxfSteelMeshes===1;
 // The export dispatcher receives canonical graph records, not renderer components.
 return policy.exportDxfFittingMeshes===1&&(c.type==='SUPPORT'||c.type==='OLET'||workerGeometryType(c));
}
export function appendDxfMesh(lines,mesh,layer){
 const {vertices,indices}=mesh,faces=[],edges=new Map();
 for(let i=0;i<indices.length;i+=3){const face=Array.from(indices.slice(i,i+3));faces.push(face);for(let k=0;k<3;k++){const a=face[k],b=face[(k+1)%3],key=Math.min(a,b)+':'+Math.max(a,b);if(!edges.has(key))edges.set(key,[Math.min(a,b),Math.max(a,b)]);}}
 lines.push('0','MESH','8',layer);
 // One crease value per edge, or strict readers repair the solid. All are 0: nothing is smoothed at this level.
 writeMeshTags({vertices,faces,edges:[...edges.values()],creases:Array(edges.size).fill(0)},{},(code,value)=>lines.push(String(code),String(value)));
}
