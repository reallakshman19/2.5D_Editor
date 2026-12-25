// A steel member is one route with two nodes and one STEEL-MEMBER segment. Its record
// lives in the route's own fields, so project save and undo carry it unchanged.
import {createEmptyRoute,createRouteNode} from '../../editor/route-contract.js';
import {isTray,sectionVersion,steelSection} from '../../data/catalogue/steel-catalogue.js';
import {STEEL_INSERTION_POINTS} from './steel-section-outline.js';
export const STEEL_MEMBER='STEEL-MEMBER';
export const STEEL_FIELDS=Object.freeze({section:'STEEL-SECTION',catalogue:'STEEL-CATALOGUE',rollDeg:'STEEL-ROLL-DEG',insertionPoint:'STEEL-INSERTION-POINT',mark:'STEEL-MARK',cutStartMm:'STEEL-CUT-START-MM',cutEndMm:'STEEL-CUT-END-MM'});
export const DEFAULT_INSERTION_POINT='CENTROID';
export const MIN_STEEL_MM=1;
export const STEEL_PROPERTY_ROWS=Object.freeze([['Steel mark','mark'],['Steel section','section'],['Roll (degrees)','rollDeg'],['Insertion point','insertionPoint'],['Cut-back at start (mm)','cutStartMm'],['Cut-back at end (mm)','cutEndMm'],['Steel catalogue','catalogue']].map(([label,key])=>[label,STEEL_FIELDS[key]]));
/** Cable tray is a member with a tray section: same tools, but it is not steel in any count or export. */
export const isTrayMember=attributes=>isTray(steelSection(attributes?.[STEEL_FIELDS.section]));
export const steelPropertyRows=attributes=>{const tray=isTrayMember(attributes);return STEEL_PROPERTY_ROWS.map(([label,key])=>[tray?label.replace('Steel ','Tray '):label,attributes[key]]);};
const blank=v=>v===undefined||v===null||String(v).trim()==='';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);

/** Reads the record from component attributes. `problems` stop the shape; `warnings` do not. */
export function readSteelMember(attributes={}){
 const a=attributes,F=STEEL_FIELDS,problems=[],warnings=[],sectionId=blank(a[F.section])?null:String(a[F.section]).trim(),section=sectionId?steelSection(sectionId):null;
 if(!sectionId)problems.push('No steel section assigned');
 else if(!section)problems.push('Steel section '+sectionId+' is not in the catalogue');
 const roll=blank(a[F.rollDeg])?0:Number(a[F.rollDeg]);
 if(!Number.isFinite(roll))problems.push('Steel roll angle is not a number: '+a[F.rollDeg]);
 const insertionPoint=blank(a[F.insertionPoint])?DEFAULT_INSERTION_POINT:String(a[F.insertionPoint]).trim().toUpperCase();
 if(!STEEL_INSERTION_POINTS.includes(insertionPoint))problems.push('Unknown steel insertion point: '+a[F.insertionPoint]);
 const cut=key=>{const v=blank(a[F[key]])?0:Number(a[F[key]]);if(Number.isFinite(v)&&v>=0)return v;problems.push('Steel cut-back is not a length of 0 mm or more: '+a[F[key]]);return 0;},cutStartMm=cut('cutStartMm'),cutEndMm=cut('cutEndMm');
 const catalogue=blank(a[F.catalogue])?null:String(a[F.catalogue]).trim();
 const version=sectionVersion(section);
 if(section&&catalogue!==version)warnings.push((catalogue?'Steel section was assigned from '+catalogue:'Steel section has no catalogue version')+'; drawn from '+version);
 const grade=[a['MATERIAL-GRADE'],a.MATERIAL].find(v=>!blank(v));
 return {sectionId,section,catalogue,rollDeg:Number.isFinite(roll)?roll:null,insertionPoint,cutStartMm,cutEndMm,grade:grade===undefined?null:String(grade),mark:blank(a[F.mark])?null:String(a[F.mark]),problems,warnings};
}

/** Where the steel itself starts and ends: the member line less the two cut-backs. Null when nothing is left. */
export function steelBody(start,end,{cutStartMm=0,cutEndMm=0}={}){
 const d={x:end.x-start.x,y:end.y-start.y,z:end.z-start.z},length=Math.hypot(d.x,d.y,d.z),lengthMm=length-cutStartMm-cutEndMm;if(!(length>1e-6)||lengthMm<MIN_STEEL_MM)return null;
 const at=s=>({x:start.x+d.x*s/length,y:start.y+d.y*s/length,z:start.z+d.z*s/length});
 return {start:cutStartMm?at(cutStartMm):start,end:cutEndMm?at(length-cutEndMm):end,lengthMm:cutStartMm||cutEndMm?lengthMm:length};
}

/** What a steel segment adds to the shared segment-to-component projection. */
export function steelProjection(attributes){
 const m=readSteelMember(attributes),text=[...m.problems.map(p=>p+'; only the member line is drawn'),...m.warnings];
 return {attributes:text.length?{'ENGINEERING-WARNING':text.join('; ')}:{},warnings:text};
}

export function createSteelMemberRoute({id,section,start,end,grade,rollDeg=0,insertionPoint=DEFAULT_INSERTION_POINT,mark,pipeline}={}){
 if(blank(id))throw Error('A steel member needs an ID');
 if(!finite(start)||!finite(end))throw Error('A steel member needs two finite end points');
 if(!(Math.hypot(end.x-start.x,end.y-start.y,end.z-start.z)>1e-6))throw Error('The two ends of a steel member are the same point');
 if(blank(grade))throw Error('A steel member needs a grade');
 if(typeof rollDeg!=='number')throw Error('Steel roll angle must be a number');
 const F=STEEL_FIELDS,custom={[F.section]:section,[F.catalogue]:sectionVersion(steelSection(section)),[F.rollDeg]:rollDeg,[F.insertionPoint]:insertionPoint,...(blank(mark)?{}:{[F.mark]:String(mark)})};
 const read=readSteelMember(custom);if(read.problems.length)throw Error(read.problems.join('; '));
 custom[F.section]=read.section.id;custom[F.insertionPoint]=read.insertionPoint;
 const route=createEmptyRoute(String(id),{pipeline:pipeline??(isTray(read.section)?'CABLE TRAY':'STEEL'),material:String(grade),custom});
 route.nodes=[createRouteNode('start',start.x,start.y,start.z),createRouteNode('end',end.x,end.y,end.z)];
 // No stored orientation: the projection then derives it from the live end points.
 route.segments=[{id:'member',from:'start',to:'end',kind:STEEL_MEMBER}];
 return route;
}

/**
 * Member axes in model coordinates. `up` is as close to vertical as the member allows;
 * for a plumb member (within 1 in 1000) it is model +Y. Roll turns the section clockwise
 * as seen looking from start to end.
 */
export function steelFrame(a,b,rollDeg=0){
 const v={x:b.x-a.x,y:b.y-a.y,z:b.z-a.z},length=Math.hypot(v.x,v.y,v.z);if(!(length>1e-6))return null;
 const axis={x:v.x/length,y:v.y/length,z:v.z/length},plumb=Math.hypot(axis.x,axis.y)<1e-3,ref=plumb?{x:0,y:1,z:0}:{x:0,y:0,z:1};
 const d=ref.x*axis.x+ref.y*axis.y+ref.z*axis.z,p={x:ref.x-d*axis.x,y:ref.y-d*axis.y,z:ref.z-d*axis.z},m=Math.hypot(p.x,p.y,p.z);
 const up0={x:p.x/m,y:p.y/m,z:p.z/m},right0={x:axis.y*up0.z-axis.z*up0.y,y:axis.z*up0.x-axis.x*up0.z,z:axis.x*up0.y-axis.y*up0.x};
 const c=Math.cos(rollDeg*Math.PI/180),s=Math.sin(rollDeg*Math.PI/180),mix=(p,q,i,j)=>({x:p.x*i+q.x*j,y:p.y*i+q.y*j,z:p.z*i+q.z*j});
 return {axis,length,right:mix(right0,up0,c,-s),up:mix(up0,right0,c,s)};
}
