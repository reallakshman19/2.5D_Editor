import { editableLinearDimension } from '../../geometry/cad/linear-dimension.js';

/** Horizontal source-plane capability shared by snaps, grips and the 2D kernel. */
export function sourceVertices(entity) {
 const g=entity.geometry,threeD=g.is3D || Boolean(entity.attributes?.flags & 8);
 return (g.vertices || []).map(v=>({...v,z:threeD ? v.z ?? 0 : g.elevation ?? v.z ?? 0}));
}
export function insertionAnchor(entity) {
 const g=entity.geometry;
 return entity.type==='TEXT' && (entity.attributes?.horizJust || entity.attributes?.vertJust) && g.alignmentPoint ? g.alignmentPoint : g.insertionPoint || g.point;
}
export function sourcePlaneZ(entity) {
 const g=entity?.geometry;if(!g)return null;
 if(entity.type==='DIMENSION')return editableLinearDimension(entity)?.z ?? null;
 const n=g.extrusion;if(n && (n.x || n.y || n.z!==1))return null;
 const points=g.start ? [g.start,g.end] : g.center ? [g.center] : g.vertices ? sourceVertices(entity) : g.controlPoints?.length ? g.controlPoints : g.fitPoints?.length ? g.fitPoints : [insertionAnchor(entity)].filter(Boolean);
 if(!points.length || points.some(p=>!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z ?? 0)))return null;
 const z=points[0].z ?? 0;return points.every(p=>Math.abs((p.z ?? 0)-z)<1e-8) ? z : null;
}

// Only supported spatial grip geometry; do not broaden the planar snap kernel.
export function isSpatialGripEntity(entity){
 const g=entity?.geometry,ex=g?.extrusion,flags=entity?.attributes?.flags??0;
 if(!g||ex&&(ex.x||ex.y||ex.z!==1))return false;
 const points=entity.type==='LINE'?[g.start,g.end]:entity.type==='POLYLINE'&&(flags&8)&&!(flags&80)?g.vertices:null;
 return Array.isArray(points)&&points.length>=2&&points.every(p=>p&&[p.x,p.y,p.z??0].every(Number.isFinite));
}
export function supportsSourceGrip(entity){return isSpatialGripEntity(entity)||sourcePlaneZ(entity)!=null;}
