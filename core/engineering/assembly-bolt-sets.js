// One bolt set per bolted joint, derived from the assembly's own flange and gasket records.
// It is never stored: replacing, moving or removing the assembly changes its bolting with it.
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const count=v=>Number.isSafeInteger(v)&&v>0;
// Through-bolted joints clamp the middle part between one flange pair, so they take one long set.
const THROUGH=new Set(['WAFER_VALVE','OPEN_LINE_BLANK','CLOSED_LINE_BLANK']);
const JOINTS={
 FLANGED_VALVE:[['INLET_FLANGE','INLET_GASKET'],['OUTLET_FLANGE','OUTLET_GASKET']],
 FLANGE_PAIR:[['INLET_FLANGE','GASKET']],TERMINAL_BLIND:[['INLET_FLANGE','GASKET']],
 WAFER_VALVE:[['INLET_FLANGE','INLET_GASKET']],OPEN_LINE_BLANK:[['INLET_FLANGE','INLET_GASKET']],CLOSED_LINE_BLANK:[['INLET_FLANGE','INLET_GASKET']],
};
export function boltSetDefinition(kind,gasketRole,flange,valve){
 const wafer=kind==='WAFER_VALVE'?valve:null,warnings=[];
 const quantity=count(wafer?.waferBoltCount)?wafer.waferBoltCount:count(flange?.flangeBoltCount)?flange.flangeBoltCount:null;
 // A wafer record that gives its own bolt diameter is not relabelled with the flange inch size.
 const waferDia=positive(wafer?.waferBoltDiaMm)?wafer.waferBoltDiaMm:null;
 const diameterMm=waferDia??(positive(flange?.flangeBoltDiaMm)?flange.flangeBoltDiaMm:null);
 const sizeUnc=waferDia!==null&&waferDia!==flange?.flangeBoltDiaMm?null:flange?.flangeBoltSizeUnc||null;
 const lengthMm=positive(wafer?.waferBoltLengthMm)?wafer.waferBoltLengthMm:null;
 if(quantity===null)warnings.push('Bolt quantity is not in the flange source record');
 if(diameterMm===null)warnings.push('Bolt diameter is not in the flange source record');
 if(lengthMm===null)warnings.push('Bolt length is not in the catalogue source; specify it before procurement');
 if(wafer&&count(wafer.waferBoltCount)&&count(flange?.flangeBoltCount)&&wafer.waferBoltCount!==flange.flangeBoltCount)warnings.push('Wafer valve and flange bolt counts differ');
 return {role:'BOLT_SET',gasketRole,kind,through:THROUGH.has(kind),quantity,diameterMm,sizeUnc,lengthMm,
  size:flange?.size??'',rating:flange?.rating??'',flangeRecordId:flange?.catalogueRecordId??flange?.id??null,warnings};
}
// One line per bolt set, with unknown values named rather than guessed.
export function boltSetText(set){
 const joint=set.gasketRole.replaceAll('_',' ').toLowerCase(),size=[set.diameterMm!==null?'M'+set.diameterMm:'diameter unknown',set.sizeUnc?set.sizeUnc+' in':null].filter(Boolean).join(' / ');
 return 'Bolt set at '+joint+': '+(set.quantity??'unknown quantity')+' × '+size+', '+(set.lengthMm!==null?set.lengthMm+' mm long':'length not in source');
}
export function plannedBoltSets(kind,flange,valve){return (JOINTS[kind]||[]).map(([,gasket])=>boltSetDefinition(kind,gasket,flange,valve));}

function component(set,{assemblyId,gasketId,origin,flange,routeId}){
 const a={
  SIZE:set.size,RATING:set.rating,SUBTYPE:'BOLT_SET','ASSEMBLY-ID':assemblyId,'ASSEMBLY-ROLE':set.role,'ASSEMBLY-KIND':set.kind,ROUTE_ID:routeId,
  ...(set.quantity!==null?{'BOLT-QUANTITY':set.quantity}:{}),...(set.diameterMm!==null?{'BOLT-DIA':set.diameterMm}:{}),
  ...(set.sizeUnc?{'BOLT-SIZE-UNC':set.sizeUnc}:{}),...(set.lengthMm!==null?{'BOLT-LENGTH':set.lengthMm}:{}),
 };
 for(const k of ['PIPELINE-REFERENCE','PIPING-CLASS'])if(flange?.attributes?.[k])a[k]=flange.attributes[k];
 a['BOLT-SOURCE-FLANGE']=set.flangeRecordId||'';
 a['ENGINEERING-WARNING']=set.warnings.join('; ');if(!set.warnings.length)delete a['ENGINEERING-WARNING'];
 return {id:gasketId+':BOLTS',type:'BOLT',label:'Bolt set',geometry:{origin},attributes:a,metadata:{derived:'ASSEMBLY_BOLT_SET',assemblyId,...(set.warnings.length?{warnings:set.warnings}:{})}};
}
// `project(record)` returns the normal component projection of an attachment record.
export function* deriveAssemblyBoltSets(route,project,assemblyIds=null){
 const groups=new Map();
 for(const e of route.engineering||[]){
  const id=e.payload?.assemblyId;if(!id||assemblyIds&&!assemblyIds.has(id))continue;
  if(!groups.has(id))groups.set(id,new Map());groups.get(id).set(e.payload.assemblyRole,e);
 }
 for(const [assemblyId,roles] of groups){
  const kind=roles.values().next().value.payload.assemblyKind;
  for(const [flangeRole,gasketRole] of JOINTS[kind]||[]){
   const flange=roles.get(flangeRole),gasket=roles.get(gasketRole);if(!flange||!gasket)continue;
   const g=project(gasket).geometry||{},origin=g.origin||(g.ep1&&g.ep2?{x:(g.ep1.x+g.ep2.x)/2,y:(g.ep1.y+g.ep2.y)/2,z:(g.ep1.z+g.ep2.z)/2}:gasket.lastPoint);
   const set=boltSetDefinition(kind,gasketRole,{...flange.payload,...flange.properties},roles.get('WAFER_VALVE')?.payload);
   yield component(set,{assemblyId,gasketId:gasket.id,origin,flange:project(flange),routeId:route.id});
  }
 }
}
