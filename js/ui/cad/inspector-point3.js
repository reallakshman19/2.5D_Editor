import {affinePoint,ocsAffine,inverseOcsPoint} from '../../../geometry/cad/affine3d.js';
// Native circle/arc centers and INSERT insertion points are OCS.
const ocsField=(e,k)=>Boolean(e&&((['CIRCLE','ARC'].includes(e.type)&&k==='center')||(e.type==='INSERT'&&k==='insertionPoint')));
export function inspectorPoint3(entity,field,point){
 if(!point)return point;const p={x:point.x,y:point.y,z:point.z??0};
 return ocsField(entity,field)?affinePoint(p,ocsAffine(entity.geometry?.extrusion)):p;
}
export function inspectorPointPatch(entity,field,displayPoint,axis,value){
 if(!['x','y','z'].includes(axis)||!Number.isFinite(value))return null;
 if(!ocsField(entity,field))return {[axis]:value};
 return inverseOcsPoint({...displayPoint,[axis]:value},ocsAffine(entity.geometry?.extrusion));
}
