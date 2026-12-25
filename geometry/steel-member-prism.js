// The closed solid of a steel member or cable tray from its catalogue section. No three.js here: the exports use it too.
import {supportPrism} from './support-polygon-prism.js';
import {placedSteelOutline} from '../core/engineering/steel-section-outline.js';
import {readSteelMember,steelBody,steelFrame} from '../core/engineering/steel-member.js';
const outlines=new Map(),text=points=>points.map(p=>p.join(',')).join(';');
function outlineFor(section,point){
 const key=section.id+'|'+point;let value=outlines.get(key);
 if(!value){const o=placedSteelOutline(section,point);value={...o,vertices:text(o.outer),openings:o.holes.map(text).join('|')};outlines.set(key,value);}
 return value;
}
/** The buffers of the solid with what they were made from. Null when the record or the member line is incomplete. */
export function steelPrism(comp,options){
 const g=comp.geometry||{},member=readSteelMember(comp.attributes);if(!g.ep1||!g.ep2||member.problems.length)return null;
 const body=steelBody(g.ep1,g.ep2,member);if(!body)return null;const {start:ep1,end:ep2}=body,frame=steelFrame(ep1,ep2,member.rollDeg);if(!frame)return null;
 const outline=outlineFor(member.section,member.insertionPoint),{axis,right,length}=frame;
 // The shared polygon extrusion kernel; looking along the axis, its normal points back at the viewer.
 const buffers=supportPrism({type:'SUPPORT',geometry:{origin:{x:(ep1.x+ep2.x)/2,y:(ep1.y+ep2.y)/2,z:(ep1.z+ep2.z)/2},supportProfile:'POLYGON_PRISM',supportPrismVertices:outline.vertices,...(outline.openings?{supportPrismHoles:outline.openings}:{}),supportPlateThicknessMm:length,supportPlateOffsetMm:0,supportPlateNormal:{x:-axis.x,y:-axis.y,z:-axis.z},supportPlateLengthDirection:right},attributes:{}},{mesh:true,...options});
 return buffers&&{buffers,member,frame,outline};
}
