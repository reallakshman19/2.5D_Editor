import {EngineeringDiagnostics} from './network-diagnostics.js';
import {createTeeWeldFitReview} from './tee-catalogue-fit.js';
import {explicitOutsideDiameter} from './physical-dimensions.js';
import {classQualificationContext,routeClassResults} from './piping-class-validation.js';
import {authoredPipeSpecificationValues} from './connected-pipe-specification.js';
import {projectDimensionGuides} from './associative-dimension.js';
import {projectVesselGeometry} from './vessel-projection.js';
const record=(a={})=>a.catalogueRecordId||a['CATALOGUE-RECORD-ID']||a.custom?.['CATALOGUE-RECORD-ID'];
const isReviewable=t=>['PIPE','TEE','OLET','ELBOW','BEND','REDUCER','VALVE','FLANGE','GASKET','SUPPORT','NOZZLE','COUPLING','UNION','STRAINER','FILTER'].includes(t);
const caveats={
 UXML:'UXML transfers modeled engineering records. The receiver may interpret restraints, preview bends and other advisory geometry differently. File transfer does not establish solver readiness.',
 PCF:'PCF is a piping interchange file. It is not an editable project or a complete structural, catalogue or analysis record.',
 DXF:'DXF transfers CAD geometry. Do not use it as proof that a receiver reconstructed the piping network, catalogue assignments or supports.',
 NATIVE:'Native DXF retains the drafting geometry. A geometry-only drawing may not produce UXML or usable piping semantics.',
 PROJECT:'Save Project keeps the editor’s native model and edit history. It does not make unresolved details or catalogue references valid.'
};
export async function reviewEngineeringExport({model,format,native=false,yieldControl=async()=>{},signal}){
 if(native)return {format,source:'Native CAD',findings:[],counts:{},checks:[],classPins:[],caveat:format==='DXF'?caveats.NATIVE:caveats.NATIVE+' Use Export DXF to keep native drafting geometry.'};
 const d=new EngineeringDiagnostics(),findings=[],counts={};
 for(const r of model.routes||[])d.updateRoute(r);
 d.updateInline(model.components||[]);d.updateConnections(model.connections||[]);
 const t=await d.result({topologyOnly:true,maxRows:40,yieldControl});
 const names={OPEN_END:'Open ends (may be intentional)',ISOLATED_NODE:'Isolated nodes',MISSING_ENDPOINT:'Missing endpoints',BROKEN_LINK:'Broken links',MISSING_FITTING_PORT:'Missing fitting ports',UNRESOLVED_ATTACHMENT:'Unresolved attachments',CONNECTION_GAP:'Existing connection gaps',INVALID_NODE:'Invalid nodes',ZERO_LENGTH:'Zero-length spans'};
 for(const [k,label] of Object.entries(names))if(t.counts[k])counts[label]=t.counts[k];
 if(t.missingOD)counts['Pipe spans without outside diameter']=t.missingOD;
 findings.push(...t.rows.filter(x=>names[x.code]).map(x=>({code:'topology.'+x.code,id:[x.routeId,x.entityId].filter(Boolean).join(' / '),text:x.detail})));
 const checkLabels=new Map(Object.entries(names).map(([code,label])=>[label,'topology.'+code]));
 checkLabels.set('Pipe spans without outside diameter','geometry.MISSING_OD');
 const flag=(label,id,detail=label,priority=false,code='geometry.'+label)=>{checkLabels.set(label,code);counts[label]=(counts[label]||0)+1;if(priority){findings.unshift({id,text:detail,code});if(findings.length>80)findings.pop();}else if(findings.length<80)findings.push({id,text:detail,code});};
 const reviewTee=createTeeWeldFitReview(model);
 const source=model.uxmlSource;
 const projection=new Map(source?.projectionIds||[]);
 const visualCorners=[];
 const inspect=(type,id,a={},sourceRecord)=>{
  if(isReviewable(type)&&!record(a))flag('No catalogue record assigned',id,undefined,false,'catalogue.UNASSIGNED');
  const status=String(a.geometryStatus??a.placementStatus??a['ENGINEERING-PLACEMENT-STATUS']??'');
  // The retained native writer marker distinguishes untrimmed route corners from physical bends.
  if(type==='ELBOW'&&sourceRecord?.type==='ELBOW'&&sourceRecord.derived?.engineeringGeometryStatus==='VISUAL_CORNER_ONLY'){
   visualCorners.push(id);return;
  }
  if(/GEOMETRY[_ -]ONLY|VISUAL[_ -]ONLY|LAYOUT[_ -]ONLY/i.test(status))flag('Geometry-only record; check fit and authority',id,undefined,false,'geometry.VISUAL_ONLY');
 };
 const registry=new Map((model.specifications||[]).map(row=>[row.id,row])),classPins=new Map(),classValidation={PASS:0,FAIL:0,UNKNOWN:0,sampled:[]},missingOD=[];
 let work=0;
 for(const [i,r] of (model.routes||[]).entries()){
  for(const s of r.segments||[])if(!s.kind||s.kind==='PIPE'){
   const value=authoredPipeSpecificationValues(r.spec,s.properties);
   const id=r.id+' / '+s.id;
   inspect('PIPE',id,value);
   if(value.custom?.['CATALOGUE-IDENTITY']){
    let pinned;
    try{pinned=JSON.parse(value.custom['CATALOGUE-IDENTITY']);}catch{}
    if(!pinned||pinned.size!==value.size||pinned.schedule!==value.schedule||pinned.odMm!==explicitOutsideDiameter(value)||
       pinned.wallThicknessMm!==value.wallThicknessMm) {
     flag('Pipe section differs from its catalogue identity',id,undefined,false,'catalogue.SECTION_CHANGED');
    }
   }
   if(missingOD.length<40&&!explicitOutsideDiameter(value))missingOD.push({code:'geometry.MISSING_OD',id:r.id+' / '+s.id,text:'Authored pipe outside diameter is unavailable'});
   if(++work%4096===0){signal?.throwIfAborted();await yieldControl();}
  }
  for(const e of r.engineering||[]){
   const id=r.id+' / '+e.id,tee=reviewTee(r.id,e);
   if(tee&&tee.status!=='MATCH')flag('Tee weld fit needs review',id,tee.message,true,'geometry.TEE_WELD_FIT');
   inspect(e.type,id,{...e.payload,...e.properties,...(e.geometryStatus!=null?{geometryStatus:e.geometryStatus}:{})});
  }
  const context=classQualificationContext(r,registry);
  if(context.id){const pin=JSON.stringify([context.id,context.revision]);if(!classPins.has(pin))classPins.set(pin,
   {id:context.id,revision:context.revision,qualification:context.pack,catalogueRules:r.specBase?.catalogueRules??registry.get(context.id)?.values?.catalogueRules??[],reason:context.reason||null});}
  for(const row of routeClassResults(r,context)){
   classValidation[row.status]++;
   if(row.status!=='PASS'&&classValidation.sampled.length<40)classValidation.sampled.push({routeId:r.id,entityId:row.id,...row});
   if(++work%4096===0){signal?.throwIfAborted();await yieldControl();}
  }
  if(i%32===31)await yieldControl();
 }
 for(const c of model.components||[]){
  const sourceId=c.metadata?.uxmlImported?projection.get(c.id):null;
  inspect(c.type,c.id,c.attributes,sourceId?source.graph?.components?.[sourceId]:undefined);
 }
 const drafts={associativeDimensions:0,brokenReferences:0,vesselHeads:0,mountedNozzles:0,vesselSaddles:0,brokenMounts:0};
 for(const guide of projectDimensionGuides(model.routes||[],model.components||[],model.guides||[]))if(guide.association){
  drafts.associativeDimensions++;
  if(guide.attributes['ENGINEERING-DIMENSION-STATUS']==='BROKEN'){
   drafts.brokenReferences++;
   flag('Broken dimension reference',guide.id,guide.attributes['ENGINEERING-WARNING'],true,'drafting.BROKEN_DIMENSION');
  }
 }
 for(const c of projectVesselGeometry(model.components||[])){
  drafts.vesselHeads+=Object.keys(c.geometry?.vesselHeads||{}).length;
  if(c.metadata?.vesselMount?.kind==='HEAD_CROWN')drafts.mountedNozzles++;
  if(c.metadata?.vesselMount?.kind==='SADDLE')drafts.vesselSaddles++;
  if(c.metadata?.vesselReferenceStatus==='BROKEN'){
   drafts.brokenMounts++;
   flag('Unresolved vessel mounting reference',c.id,c.attributes['ENGINEERING-WARNING'],true,'equipment.BROKEN_MOUNT');
  }
 }
 if(visualCorners.length){
  const label='Source visual-only corners; not verified physical elbows';
  counts[label]=visualCorners.length;
  checkLabels.set(label,'geometry.SOURCE_VISUAL_CORNER');
  findings.unshift(...visualCorners.slice(0,12).map(id=>({id,text:label,code:'geometry.SOURCE_VISUAL_CORNER'})));
  findings.length=Math.min(findings.length,80);
 }
 findings.push(...missingOD);
 const checks=Object.entries(counts).map(([label,count])=>({id:checkLabels.get(label),label,count}));
 if(classValidation.FAIL)checks.push({id:'class.FAIL',label:'Piping class conflicts',count:classValidation.FAIL});
 if(classValidation.UNKNOWN)checks.push({id:'class.UNKNOWN',label:'Piping class qualification unknown',count:classValidation.UNKNOWN});
 return {format,source:'Engineering model',findings,counts,checks,classValidation,classPins:[...classPins.values()],drafts,
  topology:{networkCount:t.networkCount,pipeCount:t.pipeCount,missingOD:t.missingOD,omittedFindings:t.omittedRows||0},caveat:caveats[format]??caveats.PROJECT};
}
