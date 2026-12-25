// A UXML steel member becomes the same one-segment route the editor builds itself, so moving,
// assigning sections and the take-off all work on it. Joints are read from the geometry, as always.
import {createEmptyRoute,createRouteNode} from '../../editor/route-contract.js';
import {engineeringPropertiesFromAttributes} from '../../core/engineering/engineering-properties.js';
import {STEEL_MEMBER,STEEL_FIELDS,readSteelMember} from '../../core/engineering/steel-member.js';
export const isUxmlSteel=c=>{const t=String(c?.type||'').toUpperCase();return t===STEEL_MEMBER||t==='CABLE-TRAY'||t==='CABLE_TRAY';};
const recordFields=new Set(Object.values(STEEL_FIELDS));
// Worked out again from the live member, so a stored copy would only go out of date.
const derived=new Set(['COMPONENT','TYPE','NAME','ORIENTATION','BORE','BRANCH_BORE','LENGTH','ENGINEERING-WARNING','routeId','segmentId']);
/** @returns {{route:Object,projection:string,warnings:string[]}} */
export function steelRouteFromUxml({id,routeId,attributes,start,end,layerId,internal=new Set(),derived:sourceMeta={}}){
 const enriched={...attributes},missing=k=>enriched[k]==null||enriched[k]==='';
 if(missing('STEEL-SECTION')&&sourceMeta.sectionRef)enriched['STEEL-SECTION']=sourceMeta.sectionRef;
 if(missing('MATERIAL')&&sourceMeta.material)enriched.MATERIAL=sourceMeta.material;
 if(missing('STEEL-MARK')&&sourceMeta.memberMark)enriched['STEEL-MARK']=sourceMeta.memberMark;
 if(missing('STEEL-ROLL-DEG')&&sourceMeta.rollDeg!=null)enriched['STEEL-ROLL-DEG']=sourceMeta.rollDeg;
 if(missing('STEEL-INSERTION-POINT')&&sourceMeta.insertionPoint)enriched['STEEL-INSERTION-POINT']=sourceMeta.insertionPoint;
 if(missing('STEEL-CATALOGUE')&&String(enriched['STEEL-SECTION']||'').toUpperCase().startsWith('TRAY'))enriched['STEEL-CATALOGUE']='generic-tray/1';
 const {values,custom}=engineeringPropertiesFromAttributes(enriched),{dryMassKg,...spec}=values,record={},other={};
 for(const [k,v] of Object.entries(custom))if(recordFields.has(k))record[k]=v;else if(!derived.has(k)&&!internal.has(k)&&k!=='PIPELINE-REFERENCE')other[k]=v;
 for(const key of ['rollDeg','cutStartMm','cutEndMm']){const k=STEEL_FIELDS[key],v=record[k];if(typeof v==='string'&&v.trim()!==''&&Number.isFinite(Number(v)))record[k]=Number(v);}
 const pipeline=attributes['PIPELINE-REFERENCE']??(layerId&&layerId!=='default'?layerId:'STEEL');
 const route=createEmptyRoute(routeId,{...spec,pipeline,custom:record}),properties={...(dryMassKg===undefined?{}:{dryMassKg}),...(Object.keys(other).length?{custom:other}:{})};
 route.nodes=[createRouteNode('start',start.x,start.y,start.z),createRouteNode('end',end.x,end.y,end.z)];
 route.segments=[{id:'member',from:'start',to:'end',kind:STEEL_MEMBER,...(Object.keys(properties).length?{properties}:{})}];
 const {problems,warnings}=readSteelMember(enriched);
 return {route,projection:'route:'+routeId+':seg:member',warnings:[...problems.map(p=>p+'; only the member line is drawn'),...warnings]};
}
