// Add any number of steel members, or assign catalogue data to any number of existing ones.
// Moving, copying and deleting are in steel-frame-edit.js; all go through EDIT_STEEL_MEMBERS. Everything is checked first, so it applies completely or not at all.
import {STEEL_MEMBER,STEEL_FIELDS,MIN_STEEL_MM,isTrayMember,readSteelMember,steelBody} from './steel-member.js';
import {sectionVersion,steelSection} from '../../data/catalogue/steel-catalogue.js';
import {setRouteSpecificationProperty} from './specification-registry.js';
import {copyRouteForProperty} from '../../editor/route-copy-on-write.js';
const F=STEEL_FIELDS,assignable=['section','grade','rollDeg','insertionPoint','mark','cutStartMm','cutEndMm'],blank=v=>v===undefined||v===null||String(v).trim()==='';
const finite=n=>n&&[n.x,n.y,n.z].every(Number.isFinite);
export const isSteelRoute=route=>route?.segments?.length===1&&route.segments[0].kind===STEEL_MEMBER;
/** For a route with a member in it, also one that was split into spans. */
export const isTrayRoute=route=>isTrayMember({...route.spec?.custom,...route.segments?.find(s=>s.kind===STEEL_MEMBER)?.properties?.custom});
export const recordOf=route=>{const p=route.segments[0].properties||{};return readSteelMember({...route.spec?.custom,MATERIAL:p.material??route.spec?.material,...p.custom});};

export function assignSteel(route,values){
 let next=copyRouteForProperty(route),segment=next.segments[0];
 const set=(key,value)=>{
  setRouteSpecificationProperty(next,key,value);
  // A value typed on the segment itself would otherwise hide the one assigned here.
  if(segment.properties&&(Object.hasOwn(segment.properties,key)||Object.hasOwn(segment.properties.custom||{},key))){
   segment=structuredClone(segment);delete segment.properties[key];if(segment.properties.custom)delete segment.properties.custom[key];
   if(key==='material')delete segment.properties.materialDensityKgM3;
   next={...next,segments:[segment]};
  }
 };
 if(Object.hasOwn(values,'section')){const section=steelSection(values.section);set(F.section,section?.id??values.section);set(F.catalogue,sectionVersion(section));}
 if(Object.hasOwn(values,'grade'))set('material',values.grade);
 if(Object.hasOwn(values,'rollDeg'))set(F.rollDeg,values.rollDeg);
 if(Object.hasOwn(values,'insertionPoint'))set(F.insertionPoint,values.insertionPoint);
 if(Object.hasOwn(values,'mark'))set(F.mark,blank(values.mark)?null:String(values.mark).trim());
 for(const key of ['cutStartMm','cutEndMm'])if(Object.hasOwn(values,key))set(F[key],values[key]||null);
 return next;
}
/** Refuses a member whose cut-backs leave no steel. */
export function checkSteelLength(route,name=route.id){
 const s=route.segments[0],[a,b]=[s.from,s.to].map(id=>route.nodes.find(n=>n.id===id));
 if(!steelBody(a,b,recordOf(route)))throw Error(name+' would be shorter than '+MIN_STEEL_MM+' mm after its cut-backs');
}

/** Refuses values that no steel member can have. */
export function checkSteelValues(routeIds,values){
 const keys=Object.keys(values||{}),ids=new Set(routeIds||[]);
 if(!keys.length||keys.some(k=>!assignable.includes(k)))throw Error('Choose the steel values to assign');
 if(!ids.size)throw Error('No steel members selected');
 if(keys.includes('grade')&&blank(values.grade))throw Error('A steel member needs a grade');
 if(keys.includes('rollDeg')&&typeof values.rollDeg!=='number')throw Error('Steel roll angle must be a number');
 for(const k of ['cutStartMm','cutEndMm'])if(keys.includes(k)&&!(Number.isFinite(values[k])&&values[k]>=0))throw Error('A cut-back must be a length of 0 mm or more');
 return {keys,ids};
}
/** A new section, facing or insertion point: the members that sit on it are cut again, see steel-change-plan.js. */
export const isSteelChange=p=>p?.operation==='assign'&&['section','rollDeg','insertionPoint'].some(k=>Object.hasOwn(p.values||{},k))&&!['cutStartMm','cutEndMm'].some(k=>Object.hasOwn(p.values,k));
export function editSteelMembers(routes,{operation,add,routeIds,values}){
 const rows=routes||[],known=new Set(rows.map(r=>r.id));
 if(operation==='add'){
  if(!Array.isArray(add)||!add.length)throw Error('No steel members to add');
  for(const r of add){
   if(!r?.id||known.has(r.id))throw Error('Steel member identity is missing or already used: '+r?.id);known.add(r.id);
   if(!isSteelRoute(r)||r.nodes?.length!==2||!r.nodes.every(finite))throw Error('Not a steel member: '+r.id);
   const {problems}=recordOf(r);if(problems.length)throw Error(problems.join('; '));
  }
  return [...rows,...add];
 }
 if(operation!=='assign')throw Error('Unknown steel operation: '+operation);
 const {keys,ids}=checkSteelValues(routeIds,values);
 let found=0;
 const next=rows.map(r=>{if(!ids.has(r.id))return r;found++;if(!isSteelRoute(r))throw Error('Not a steel member: '+r.id);const e=assignSteel(r,values),{problems,mark}=recordOf(e);if(problems.length)throw Error(problems.join('; '));if(keys.includes('cutStartMm')||keys.includes('cutEndMm'))checkSteelLength(e,mark||e.id);return e;});
 if(found!==ids.size)throw Error('A selected steel member no longer exists');
 return next;
}
