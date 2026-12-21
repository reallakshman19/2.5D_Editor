import {EngineeringDiagnostics} from './network-diagnostics.js';
import {createTeeWeldFitReview} from './tee-catalogue-fit.js';
const record=(a={})=>a.catalogueRecordId??a['CATALOGUE-RECORD-ID'];
const isReviewable=t=>['PIPE','TEE','OLET','ELBOW','BEND','REDUCER','VALVE','FLANGE','GASKET','SUPPORT','NOZZLE','COUPLING','UNION','STRAINER','FILTER'].includes(t);
const caveats={
 UXML:'UXML transfers modeled engineering records. The receiver may interpret restraints, preview bends and other advisory geometry differently. File transfer does not establish solver readiness.',
 PCF:'PCF is a piping interchange file. It is not an editable project or a complete structural, catalogue or analysis record.',
 DXF:'DXF transfers CAD geometry. Do not use it as proof that a receiver reconstructed the piping network, catalogue assignments or supports.',
 NATIVE:'Native DXF retains the drafting geometry. A geometry-only drawing may not produce UXML or usable piping semantics.',
 PROJECT:'Save Project keeps the editor’s native model and edit history. It does not make unresolved details or catalogue references valid.'
};
export async function reviewEngineeringExport({model,format,native=false,yieldControl=async()=>{}}){
 if(native)return {format,source:'Native CAD',findings:[],counts:{},caveat:format==='DXF'?caveats.NATIVE:caveats.NATIVE+' Use Export DXF to keep native drafting geometry.'};
 const d=new EngineeringDiagnostics(),findings=[],counts={};
 for(const r of model.routes||[])d.updateRoute(r);
 d.updateInline(model.components||[]);d.updateConnections(model.connections||[]);
 const t=await d.result({topologyOnly:true,maxRows:40,yieldControl});
 const names={OPEN_END:'Open ends (may be intentional)',ISOLATED_NODE:'Isolated nodes',MISSING_ENDPOINT:'Missing endpoints',BROKEN_LINK:'Broken links',MISSING_FITTING_PORT:'Missing fitting ports',UNRESOLVED_ATTACHMENT:'Unresolved attachments',CONNECTION_GAP:'Existing connection gaps',INVALID_NODE:'Invalid nodes',ZERO_LENGTH:'Zero-length spans'};
 for(const [k,label] of Object.entries(names))if(t.counts[k])counts[label]=t.counts[k];
 if(t.missingOD)counts['Pipe spans without outside diameter']=t.missingOD;
 findings.push(...t.rows.filter(x=>names[x.code]).map(x=>({id:[x.routeId,x.entityId].filter(Boolean).join(' / '),text:x.detail})));
 const flag=(label,id,detail=label,priority=false)=>{counts[label]=(counts[label]||0)+1;if(priority){findings.unshift({id,text:detail});if(findings.length>60)findings.pop();}else if(findings.length<60)findings.push({id,text:detail});};
 const reviewTee=createTeeWeldFitReview(model);
 const source=model.uxmlSource;
 const projection=new Map(source?.projectionIds||[]);
 const visualCorners=[];
 const inspect=(type,id,a={},sourceRecord)=>{
  if(isReviewable(type)&&!record(a))flag('No catalogue record assigned',id);
  const status=String(a.geometryStatus??a.placementStatus??a['ENGINEERING-PLACEMENT-STATUS']??'');
  // The retained native writer marker distinguishes untrimmed route corners from physical bends.
  if(type==='ELBOW'&&sourceRecord?.type==='ELBOW'&&sourceRecord.derived?.engineeringGeometryStatus==='VISUAL_CORNER_ONLY'){
   visualCorners.push(id);return;
  }
  if(/GEOMETRY[_ -]ONLY|VISUAL[_ -]ONLY|LAYOUT[_ -]ONLY/i.test(status))flag('Geometry-only record; check fit and authority',id);
 };
 for(const [i,r] of (model.routes||[]).entries()){
  for(const s of r.segments||[])if(!s.kind||s.kind==='PIPE')inspect('PIPE',r.id+' / '+s.id,{...r.spec,...s.properties});
  for(const e of r.engineering||[]){
   const id=r.id+' / '+e.id,tee=reviewTee(r.id,e);
   if(tee&&tee.status!=='MATCH')flag('Tee weld fit needs review',id,tee.message,true);
   inspect(e.type,id,{...e.payload,...e.properties,...(e.geometryStatus!=null?{geometryStatus:e.geometryStatus}:{})});
  }
  if(i%32===31)await yieldControl();
 }
 for(const c of model.components||[]){
  const sourceId=c.metadata?.uxmlImported?projection.get(c.id):null;
  inspect(c.type,c.id,c.attributes,sourceId?source.graph?.components?.[sourceId]:undefined);
 }
 if(visualCorners.length){
  const label='Source visual-only corners; not verified physical elbows';
  counts[label]=visualCorners.length;
  findings.unshift(...visualCorners.slice(0,12).map(id=>({id,text:label})));
  findings.length=Math.min(findings.length,60);
 }
 return {format,source:'Engineering model',findings,counts,caveat:caveats[format]??caveats.PROJECT};
}
