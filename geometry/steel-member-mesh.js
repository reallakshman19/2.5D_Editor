// Steel members drawn from their catalogue section: a closed solid, a plan/elevation
// outline of the same solid, and a single line for the line diagram.
import * as THREE from 'three';
import {supportPrism} from './support-polygon-prism.js';
import {wallGeometry} from './annular-fitting-geometry.js';
import {toThree} from './pipe-geometry.js';
import {setUserData,themeColor} from '../js/vendor/buildDraftingScene.js';
import {placedSteelOutline} from '../core/engineering/steel-section-outline.js';
import {readSteelMember,steelBody,steelFrame} from '../core/engineering/steel-member.js';
import {createLineLabel} from './labels.js';
import {supportLabelPoint} from './support-label-placement.js';
const FAMILY_COLOR={UC:0x5b8def,HEA:0x5b8def,UB:0x39b6a3,PFC:0xd9a441,UPN:0xd9a441,EA:0xc77dd8,SHS:0x8fb339,RHS:0x8fb339,CHS:0xe07a5f,TRAY:0xa3c26b};
const steelColor=(section,theme)=>['MonochromeTechnical','HighContrastReview'].includes(theme)?themeColor(theme,'generic'):FAMILY_COLOR[section?.family]||themeColor(theme,'generic');
const outlines=new Map(),text=points=>points.map(p=>p.join(',')).join(';');
function outlineFor(section,point){
 const key=section.id+'|'+point;let value=outlines.get(key);
 if(!value){const o=placedSteelOutline(section,point);value={...o,vertices:text(o.outer),openings:o.holes.map(text).join('|')};outlines.set(key,value);}
 return value;
}
const mix=(p,a,q,b,r,c)=>({x:p.x*a+q.x*b+r.x*c,y:p.y*a+q.y*b+r.y*c,z:p.z*a+q.z*b+r.z*c});

/** Closed catalogue solid, or null when the record or the member line is incomplete. */
export function steelSolid(comp){
 const g=comp.geometry||{},member=readSteelMember(comp.attributes);if(!g.ep1||!g.ep2||member.problems.length)return null;
 const body=steelBody(g.ep1,g.ep2,member);if(!body)return null;const {start:ep1,end:ep2}=body,frame=steelFrame(ep1,ep2,member.rollDeg);if(!frame)return null;
 const outline=outlineFor(member.section,member.insertionPoint),{axis,right,length}=frame;
 // The shared polygon extrusion kernel; looking along the axis, its normal points back at the viewer.
 const buffers=supportPrism({type:'SUPPORT',geometry:{origin:{x:(ep1.x+ep2.x)/2,y:(ep1.y+ep2.y)/2,z:(ep1.z+ep2.z)/2},supportProfile:'POLYGON_PRISM',supportPrismVertices:outline.vertices,...(outline.openings?{supportPrismHoles:outline.openings}:{}),supportPlateThicknessMm:length,supportPlateOffsetMm:0,supportPlateNormal:{x:-axis.x,y:-axis.y,z:-axis.z},supportPlateLengthDirection:right},attributes:{}},{mesh:true});
 const indexed=buffers&&wallGeometry(buffers);if(!indexed)return null;
 const geometry=indexed.toNonIndexed();indexed.dispose();geometry.computeVertexNormals();
 Object.assign(geometry.userData,{physicalWall:buffers.closed,physicalSolid:buffers.closed,geometryBasis:['Catalogue section '+member.section.id,member.section.note].filter(Boolean).join('. ')});
 return {geometry,origin:buffers.origin,member,frame,outline};
}
// Smooth hollow sections have no sharp long edge, so add the lines that bound them seen from above and from the side.
function silhouette(solid,ends){
 const {frame,outline,member}=solid,a=member.rollDeg*Math.PI/180,c=Math.cos(a),s=Math.sin(a),h=frame.length/2,views=[p=>p[0]*c+p[1]*s,p=>p[1]*c-p[0]*s],picked=new Set();
 for(const view of views)for(const sign of [1,-1])picked.add(outline.outer.reduce((best,p)=>sign*view(p)>sign*view(best)+1e-9?p:best));
 for(const p of picked)for(const e of [-h,h]){const v=toThree(mix(frame.right,p[0],frame.up,p[1],frame.axis,e));ends.push(v.x,v.y,v.z);}
}
function lines(positions,color,comp,origin){
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
 const line=new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({color}));if(origin)line.position.copy(toThree(origin));
 setUserData(line,comp);const root=new THREE.Group();root.add(line);setUserData(root,comp);return root;
}
function memberLine(comp,theme,{problems=[],section=null}={}){
 const {ep1,ep2}=comp.geometry||{};if(!ep1||!ep2)return null;
 const root=lines([ep1,ep2].flatMap(p=>toThree(p).toArray()),steelColor(section,theme),comp);
 if(problems.length)root.userData.geometryWarning=problems.join('; ')+'; only the member line is drawn';
 return root;
}
/** view: 'solid', 'draft' (plan and elevations) or 'line'. */
export function buildSteelMember(comp,theme,view='solid'){
 if(view==='line')return memberLine(comp,theme,readSteelMember(comp.attributes));
 const solid=steelSolid(comp);if(!solid){const m=readSteelMember(comp.attributes);return memberLine(comp,theme,m.problems.length?m:{...m,problems:['The cut-backs leave no steel']});}
 const color=steelColor(solid.member.section,theme);
 if(view==='draft'){
  const edges=new THREE.EdgesGeometry(solid.geometry,25),positions=[...edges.getAttribute('position').array];edges.dispose();solid.geometry.dispose();
  if(['BOX','TUBE'].includes(solid.member.section.shape))silhouette(solid,positions);
  return lines(positions,color,comp,solid.origin);
 }
 const mesh=new THREE.Mesh(solid.geometry,new THREE.MeshStandardMaterial({color,metalness:.1,roughness:.7}));mesh.position.copy(toThree(solid.origin));setUserData(mesh,comp);return mesh;
}
const LABEL_MIN_SPAN_MM=1000;
/** "C1 · UC 203x203x46", 30% along the member like pipe line labels. */
export function buildSteelLabel(comp){
 const {ep1:a,ep2:b}=comp.geometry||{},m=readSteelMember(comp.attributes),label=[m.mark,m.sectionId].filter(Boolean).join(' · ');
 if(!label||!a||!b||!(Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)>=LABEL_MIN_SPAN_MM))return null;
 const at=supportLabelPoint({x:a.x+(b.x-a.x)*.3,y:a.y+(b.y-a.y)*.3,z:a.z+(b.z-a.z)*.3},m.section?.D||0);return at?createLineLabel(label,at):null;
}
