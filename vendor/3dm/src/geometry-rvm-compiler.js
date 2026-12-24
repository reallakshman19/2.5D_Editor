import {selectFacetBudget} from './geometry-tessellation-budget.js';
// Category-independent compiler for authoritative geometry. The legacy pipeline is
// deliberately separate; missing resolved geometry never becomes a guessed cylinder.
import {hashText,SCHEMA,FRAME} from '../vendor/geometry-contract/geometry-contract.mjs';
import {analyzeSourceGeometry,summarizeSourceCoverage} from './geometry-source-coverage.js';
import {normalizeRvmMaterialId} from './rvm-material-layer-contract.js';
import {orientPhysicalMesh} from './rvm-physical-winding.js';
import {facetPayload} from './rvm-facet-group.js';
import {writeRvm,localBboxForPrimitive} from './rvm-writer.js';
import {buildRvmPrimitiveTransform} from './rvm-axis-basis-policy.js';
import {writeAtt} from './att-writer.js';
import {inspectMaterialBoundary,operationSettings} from './geometry-material-operations.js';
import {tessellateAsset,validateTessellation} from './geometry-solid-kernel.js';
import {createReviewTree,reviewText} from './geometry-review-tree.js';

const scalarAttributes=(source)=>Object.fromEntries(Object.entries(source||{}).filter(([k,v])=>['string','number','boolean'].includes(typeof v)&&!['GEOMETRY_REF','BODY_ID','SOURCE_UID','CLASSIFICATION','BODY_ROLE','GEOMETRY_PROVENANCE'].includes(k.toUpperCase())));
const nameFor=(uid,id)=>'G_'+hashText(JSON.stringify([uid,id])).slice(0,32);
function optionsFrom(options){
 if(!options||!Array.isArray(options.originMm)||options.originMm.length!==3||options.originMm.some(v=>typeof v!=='number'||!Number.isFinite(v)))throw Error('Explicit export origin in mm required');
 if(!Array.isArray(options.roles)||!options.roles.length||options.roles.some(r=>!['physical','reference','annotation'].includes(r)))throw Error('Select body roles');
 if(!['hybrid','facets-only','analytic-only','all-facets'].includes(options.profile))throw Error('Select export representation profile');
 if(options.placementToleranceMm!=null&&!(Number.isFinite(options.placementToleranceMm)&&options.placementToleranceMm>0))throw Error('Placement precision tolerance must be positive mm');
 if(options.materialId==null)throw Error('Explicit material ID required (0 = viewer default)');
 if(options.profile==='all-facets'||options.tessellation)validateTessellation(options.tessellation);
 if(options.materialValidation)operationSettings(options.materialValidation);
 if(options.file)options={...options,file:Object.fromEntries(Object.entries(options.file).map(([k,v])=>[k,reviewText(v)]))};
 return {...options,materialId:normalizeRvmMaterialId(options.materialId)};
}
function primitiveFor(entry,opts,name,meshCache,ledger){
 const {body}=entry,{asset,transform}=body,kind=asset.kind,mesh=kind==='mesh';
 if(mesh&&opts.profile==='analytic-only')throw Error('Facet body excluded by selected analytic profile');
 if(!mesh&&opts.profile==='facets-only')throw Error('Analytic body has no resolved facets; not silently tessellated');
 // Code 4 existing writer requires a qualified candidate. Do not infer it from
 // arbitrary geometry; source kernel should provide the resolved mesh instead.
 const tessellate=(!mesh&&opts.profile==='all-facets')||(kind==='elbow'&&opts.profile==='hybrid'&&!!opts.tessellation);
 if(kind==='elbow'&&!tessellate)throw Error('Native elbow code 4 not qualified; configure hybrid tessellation or all-facets');
 const primitive={...asset.parameters,kind:mesh||tessellate?'facet':kind,name,center:transform.originMm.map((x,i)=>x-opts.originMm[i]),basis:transform.basis,direction:transform.basis.z,material:opts.materialId};
 if(mesh||tessellate){
  const precision=opts.tessellation?.chordErrorMm!=null?selectFacetBudget(asset,opts.tessellation):null;
  if(precision){primitive.facetPrecision=precision;if(precision.achievedMm==null||precision.achievedMm>precision.requestedMm)ledger.push({uid:entry.uid,bodyId:body.id,status:'source-warning',message:precision.achievedMm==null?'Source mesh retained; analytic chord error is unverified':'Configured chord error budget exceeds segment cap capability; body retained',facetPrecision:precision});}
  // A physical body and a reference may share the same source asset, but
  // orientation repair belongs only to physical export representation.
  let cached=meshCache.get(asset);if(!cached){cached=new Map();meshCache.set(asset,cached);}
  const category=body.role==='physical'?'physical':'nonphysical';
  if(!cached.has(category)){
   const resolved=mesh?asset.parameters:tessellateAsset(asset,opts.tessellation);
   const oriented=body.role==='physical'?orientPhysicalMesh(resolved):{mesh:resolved,reversedShells:0,warnings:[]};
   facetPayload({mesh:oriented.mesh});cached.set(category,oriented);
  }
  const oriented=cached.get(category);primitive.mesh=oriented.mesh;
  for(const message of oriented.warnings)ledger.push({uid:entry.uid,bodyId:body.id,status:'source-warning',message});
  if(oriented.reversedShells){
   primitive.windingReversedShells=oriented.reversedShells;
   ledger.push({uid:entry.uid,bodyId:body.id,status:'source-warning',message:'Inward exterior shell winding corrected for RVM export; source asset retained',reversedShells:oriented.reversedShells});
  }
 }
 const checkFloats=v=>{if(typeof v==='number'&&!Number.isFinite(Math.fround(v)))throw Error('Value exceeds float32 representation');if(Array.isArray(v))v.forEach(checkFloats);};
 checkFloats(primitive.center.map(x=>x*.001));for(const val of Object.values(asset.parameters))checkFloats(val);
 return primitive;
}
// Maximum float32 matrix rounding displacement for any point in the local
// primitive AABB (including corners). This is a placement bound, not a
// claim that the tessellation or dimensions are exact.
export function placementRoundoffMm(primitive){
 const m=buildRvmPrimitiveTransform(primitive),bbox=localBboxForPrimitive(primitive),d=m.map(x=>(Math.fround(x)-x)*1000);
 const magnitude=[0,1,2].map(i=>Math.max(Math.abs(bbox[i]),Math.abs(bbox[i+3])));
 return Math.hypot(...[0,1,2].map(i=>Math.abs(d[i+9])+magnitude.reduce((sum,v,j)=>sum+Math.abs(d[3*j+i])*v,0)));
}
export function buildGeometryRvmModel(doc,options){
 const opts=optionsFrom(options),{bodies,issues,occurrences}=analyzeSourceGeometry(doc),ledger=[...issues],children=[],review=createReviewTree(doc,bodies,opts),meshCache=new WeakMap(),authority=new Map(occurrences.map(o=>[o.uid,o.sourceAuthority]));
 for(const entry of bodies){
  const {uid,body,classification,attributes}=entry,place=review.placeOf(uid,body),name=place?.name??nameFor(uid,body.id);
  if(!opts.roles.includes(body.role)){ledger.push({uid,bodyId:body.id,status:'excluded-role'});continue;}
  try{
   if(body.asset.resolution?.warning)ledger.push({uid,bodyId:body.id,status:'source-warning',message:String(body.asset.resolution.warning)});
   if(body.role==='physical'&&body.asset.kind==='mesh'){
    if(opts.materialValidation)inspectMaterialBoundary(body,opts.materialValidation);
    else if(body.asset.parameters.topology!=='closed')ledger.push({uid,bodyId:body.id,status:'source-warning',message:'Physical mesh has '+body.asset.parameters.topology+' topology; written as a surface, not certified closed material'});
   }
   const primitive=primitiveFor(entry,opts,name,meshCache,ledger);
   if(opts.placementToleranceMm!=null){const bound=placementRoundoffMm(primitive);if(bound>opts.placementToleranceMm)ledger.push({uid,bodyId:body.id,status:'source-warning',message:'Float32 placement roundoff bound exceeds configured tolerance; consider export rebase; body retained',placementRoundoffBoundMm:bound,toleranceMm:opts.placementToleranceMm});}
   const node={name,reviewName:name,material:opts.materialId,layer:'GEOMETRY',primitives:[primitive],children:[],attributes:{
    ...scalarAttributes(attributes),SOURCE_UID:uid,BODY_ID:body.id,CLASSIFICATION:classification||'',BODY_ROLE:body.role,GEOMETRY_REF:body.geometryRef,GEOMETRY_PROVENANCE:body.provenance,SOURCE_GEOMETRY_AUTHORITY:authority.get(uid),...(primitive.windingReversedShells?{RVM_WINDING_REVERSED:primitive.windingReversedShells}:{})}};
   if(place)place.add(node,primitive);else children.push(node);
   ledger.push({uid,bodyId:body.id,status:'written',geometryRef:body.geometryRef,reviewName:name,kind:primitive.kind,...(primitive.facetPrecision?{facetPrecision:primitive.facetPrecision}:{}),...(primitive.windingReversedShells?{reversedShells:primitive.windingReversedShells}:{})});
  }catch(error){ledger.push({uid,bodyId:body.id,status:'unresolved',message:error.message});}
 }
 const counts={};for(const row of ledger)counts[row.status]=(counts[row.status]||0)+1;
 children.push(...review.groups);const rootName=opts.file?.name||'GEOMETRY',root={name:rootName,reviewName:rootName,material:opts.materialId,layer:'GEOMETRY',primitives:[],children,attributes:{GEOMETRY_SCHEMA:SCHEMA,FRAME,REBASE_MM:opts.originMm.join(','),PROFILE:opts.profile}};
 const audit={schema:'geometry-rvm-audit/1',options:opts,counts,bodyCount:bodies.length,complete:!ledger.some(r=>!['written','excluded-role'].includes(r.status)),sourceCoverage:summarizeSourceCoverage(occurrences,bodies,ledger),ledger};
 return {root,audit,...(opts.file?{file:opts.file}:{})};
}
export function compileGeometryRvm(doc,options){
 const model=buildGeometryRvmModel(doc,options);
 // A valid empty RVM is not represented as successful physical conversion.
 if(!model.root.children.length)return {rvm:null,att:null,audit:model.audit};
 const rvm=writeRvm(model),att=writeAtt(model);
 return {rvm,att,audit:{...model.audit,rvmBytes:rvm.byteLength}};
}
