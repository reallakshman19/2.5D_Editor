import {createCommand,CommandTypes} from '../editor/command-types.js';
import {isPinnedCatalogueRow} from '../core/engineering/catalogue-authoring.js';
import {effectivePipeSpecification} from '../core/engineering/connected-pipe-specification.js';
import {nominalSizeToDn} from '../core/engineering/nominal-size.js';
import {ASYNC_ROUTE_CONTEXT} from './macro-prepared-route.js';
import {routeEngineOrThrow} from './macro-route-edit-results.js';

const required=['ROUTE','SEGMENT','ID','RECORD','HOST_DN','STATION','DIR','BODY_OD','BORE','RISE'];
const optional=['BRANCH_RECORD','BRANCH_LENGTH'];
const numeric=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
function number(raw,key){
 if(!numeric.test(raw)||!Number.isFinite(Number(raw)))throw Error(key+' must be a finite decimal');
 return Number(raw);
}
function positive(opts,key){
 const value=number(opts.get(key),key);
 if(value<=0)throw Error(key+' must be positive');
 return value;
}
function options(tokens){
 const opts=new Map();
 for(const token of tokens){
  const i=token.indexOf('='),key=token.slice(0,i).toUpperCase();
  if(i<1||!required.includes(key)&&!optional.includes(key))throw Error('Unknown PIPE_OLET option: '+token);
  if(opts.has(key))throw Error('Duplicate PIPE_OLET option: '+key);
  const value=token.slice(i+1);
  if(!value)throw Error('Provide PIPE_OLET '+key);
  opts.set(key,value);
 }
 for(const key of required)if(!opts.has(key))throw Error('PIPE_OLET requires '+key);
 if(opts.has('BRANCH_RECORD')!==opts.has('BRANCH_LENGTH'))throw Error('Specify BRANCH_RECORD and BRANCH_LENGTH together');
 return opts;
}
function direction(raw){
 const axis=/^([XYZ])([+-])$/i.exec(raw),xyz=['x','y','z'];
 if(axis)return Object.fromEntries(xyz.map(k=>[k,k===axis[1].toLowerCase()?(axis[2]==='+'?1:-1):0]));
 const parts=raw.split(',');
 if(parts.length!==3)throw Error('DIR must be X+/Y+/Z+ (or negative) or an XYZ vector');
 const [x,y,z]=parts.map(v=>number(v,'DIR'));
 return {x,y,z};
}
async function exactRow(library,family,id){
 const rows=(await library.loadFamily(family)).filter(r=>r.id===id);
 if(rows.length!==1||!isPinnedCatalogueRow(rows[0],family)||rows[0].dataStatus!=='READY'||library.hasConflict(id)){
  throw Error('No unique ready pinned '+family+' catalogue record: '+id);
 }
 return rows[0];
}
export function registerMacroCatalogueOutlet(register){
 register('PIPE_OLET',(args,ctx)=>{
  if(!ctx[ASYNC_ROUTE_CONTEXT])throw Error('PIPE_OLET requires the asynchronous Macro Terminal or script runner');
  const opts=options(args);
  return createOutlet(opts,ctx);
 });
}
async function createOutlet(opts,ctx){
 if(ctx.getCadCoordinator?.()?.hasDocument?.())throw Error('Use Piping mode for PIPE_OLET');
 const engine=routeEngineOrThrow(ctx),model=engine.getState().model;
 const routeId=opts.get('ROUTE'),segmentId=opts.get('SEGMENT'),id=opts.get('ID');
 const route=model.routes.find(r=>r.id===routeId),segment=route?.segments.find(s=>s.id===segmentId);
 if(!segment||segment.kind&&segment.kind!=='PIPE')throw Error('PIPE_OLET requires an existing authored pipe host');
 if(model.routes.some(r=>r.engineering?.some(e=>e.id===id))||model.components?.some(c=>c.id===id))throw Error('Duplicate outlet occurrence ID: '+id);
 const spec=effectivePipeSpecification(route,segment),hostDn=positive(opts,'HOST_DN');
 const actualDn=nominalSizeToDn(spec.size)??(/^[0-9]+$/.test(String(spec.size))?Number(spec.size):null);
 if(!Number.isInteger(hostDn)||actualDn!==hostDn)throw Error('HOST_DN does not match the selected pipe size');
 const outlet={bodyOdMm:positive(opts,'BODY_OD'),boreMm:positive(opts,'BORE'),riseMm:positive(opts,'RISE'),
  direction:direction(opts.get('DIR')),referenceMassOnly:true};
 const stationMm=positive(opts,'STATION'),library=ctx.getCatalogueLibrary?.();
 if(!library)throw Error('Pinned catalogue unavailable; no outlet was placed');
 const [row,branchPipe]=await Promise.all([exactRow(library,'OLET',opts.get('RECORD')),
  opts.has('BRANCH_RECORD')?exactRow(library,'PIPE',opts.get('BRANCH_RECORD')):null]);
 const current=()=>!ctx.getCadCoordinator?.()?.hasDocument?.()&&ctx.getRouteEngine?.()===engine&&engine.getState().model===model&&ctx.getCatalogueLibrary?.()===library;
 if(!current())throw Error('Engineering project or catalogue changed during lookup; rerun PIPE_OLET');
 if(branchPipe&&(!branchPipe.odMm||!branchPipe.wallThicknessMm||branchPipe.wallThicknessMm*2>=branchPipe.odMm||branchPipe.size!==row.size)){
  throw Error('Exact branch pipe must match outlet size and have valid OD and wall');
 }
 const command=createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,{component:'OLET',routeId,segmentId,id,stationMm,
  outlet:{...outlet,row,...(branchPipe?{branchPipe,branchLengthMm:positive(opts,'BRANCH_LENGTH')}: {})}},{source:'macro-catalogue-outlet'});
 let preview;
 try{preview=await engine.previewFitting(command);}catch(e){
  // Preview never commits; preserve the existing model on an invalid footprint.
  if(e.message==='Prepared fitting missing')throw Error('Outlet profile, station, direction or saddle footprint is incompatible with the selected host');
  throw e;
 }
 if(preview.geometryStatus!=='SADDLE_PROFILE_AUTHORED'||!preview.geometry?.equipmentJoint||!current())throw Error('No current, resolved native outlet preview; model retained');
 const after=await engine.executePrepared([command],{isCurrent:current});
 if(!after?.engineering?.some(e=>e.id===id&&e.type==='OLET'))throw Error('Native outlet placement cancelled');
 const warnings=[...new Set([...preview.warnings,'Catalogue outlet size does not qualify a header size or pressure class; verify supplier fit and connection details.'])];
 return {message:'Native catalogue outlet placed: '+id+' ('+row.id+')',routeId,segmentId,attachmentId:id,catalogueRecordId:row.id,warnings};
}
