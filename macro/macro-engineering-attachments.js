import {createCommand,CommandTypes} from '../editor/command-types.js';
import {physicalGeometryFields} from '../core/engineering/physical-dimensions.js';
import {routeDependencies,routeNode,routeSegment} from '../core/engineering/route-dependencies.js';
import {routeAttachmentToComponent,uid} from '../editor/route-engine-utils.js';
import {ASYNC_ROUTE_CONTEXT,afterRouteOperation} from './macro-prepared-route.js';
import {parseMacroRouteKv,routeEngineOrThrow,routeIdFromOptsOrActive} from './macro-route-edit-results.js';
import {clearMacroActiveRouteId,getMacroActiveRouteId} from './macro-route-session.js';

const routeOptions=['ROUTE','ROUTE_ID','ROUTEID'];
const insertionOptions=new Set([...routeOptions,'TYPE','SEGMENT','SEGMENT_ID','STATION','ID','NAME','SUBTYPE','KIND','LENGTH','BRANCH_LENGTH','BRANCH_SIZE','FACING','BRANCH_DIRECTION','ECCENTRIC_FACING','ECCENTRIC_DIRECTION','ISONOTE','SIZE','SCHEDULE','PIPING_CLASS','RATING','MATERIAL','INSULATION','DRY_MASS_KG']);
function dryMassKg(raw){
 if(!/^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:e[+-]?[0-9]+)?$/i.test(raw)||!Number.isFinite(Number(raw)))throw Error('DRY_MASS_KG must be a nonnegative number in kg');
 return Number(raw);
}
function assertUniqueOptions(args){
 const seen=new Set();
 for(const arg of args){
  const separator=arg.indexOf('=');
  if(separator<=0)continue;
  const key=arg.slice(0,separator).trim().toUpperCase();
  if(seen.has(key))throw Error('Duplicate macro option: '+key);
  seen.add(key);
 }
}
function runPrepared(engine,ctx,command){
 return ctx[ASYNC_ROUTE_CONTEXT]&&engine.executePrepared?engine.executePrepared([command]):engine.execute(command);
}
export function registerEngineeringAttachmentMacros(register){
 const insert=(args,ctx,supportOnly=false)=>{
  assertUniqueOptions(args);
  const {opts,values}=parseMacroRouteKv(args),engine=routeEngineOrThrow(ctx),routeId=routeIdFromOptsOrActive(engine,opts,'PIPE_ATTACHMENT',ctx);
  const component=supportOnly?'SUPPORT':String(opts.TYPE||values[0]||'').toUpperCase();
  if(!['VALVE','FLANGE','TEE','REDUCER','SUPPORT'].includes(component))throw Error('PIPE_ATTACHMENT requires VALVE, FLANGE, TEE, REDUCER or SUPPORT');
  const segmentId=opts.SEGMENT||opts.SEGMENT_ID,stationMm=opts.STATION;
  if(!segmentId)throw Error('Specify SEGMENT=pipe-segment-id');
  const id=opts.ID||opts.NAME||uid('attached'),payload={routeId,segmentId,id,component,stationMm,subtype:opts.SUBTYPE||opts.KIND||'',supportType:opts.KIND,supportName:opts.NAME,
   length:opts.LENGTH,branchLength:opts.BRANCH_LENGTH,branchSize:opts.BRANCH_SIZE,facing:opts.FACING||'AUTO',branchDirection:opts.BRANCH_DIRECTION,eccentricFacing:opts.ECCENTRIC_FACING,eccentricDirection:opts.ECCENTRIC_DIRECTION,isonote:opts.ISONOTE,provenance:'macro-manual'};
  // Missing optional property values inherit from the host route.
  for(const [key,option] of [['size','SIZE'],['schedule','SCHEDULE'],['pipingClass','PIPING_CLASS'],['rating','RATING'],['material','MATERIAL'],['insulation','INSULATION']])if(opts[option]!==undefined)payload[key]=opts[option];
  if(values.length>(supportOnly||opts.TYPE?0:1))throw Error('Unexpected pipe attachment argument');
  if(opts.DRY_MASS_KG!==undefined)payload.dryMassKg=dryMassKg(opts.DRY_MASS_KG);
  const dimensions={};for(const [k,v] of Object.entries(opts)){const name=k.toUpperCase().replaceAll('_','');const field=['odMm','wallThicknessMm','branchOdMm','branchWallThicknessMm','reducerSmallOdMm','reducerSmallWallThicknessMm','faceToFaceMm','flangeOdMm','flangeThicknessMm','flangeBoreMm','flangeHubBaseOdMm','flangeHubEndOdMm','flangeHubLengthMm','flangeBoltCircleMm','flangeBoltHoleMm','flangeBoltCount','flangeBoltClockDeg','valveProfile','valveSections','valveBodyOdMm','valveBoreMm','valveEndOdMm','valveBodyLengthMm','valveEndLengthMm','supportProfile','supportPrismVertices','supportPrismHoles','supportSolidParts','supportUnionMaxWork','supportUnionToleranceUm','supportPlateLengthMm','supportPlateWidthMm','supportPlateThicknessMm','supportPlateOffsetMm','supportPlateAzimuthDeg'].find(s=>s.toUpperCase()===name);if(field)dimensions[field]=v;else if(!insertionOptions.has(k))throw Error('Unknown pipe attachment option: '+k+(k==='WEIGHT'?' (use DRY_MASS_KG)':''));}
  Object.assign(payload,physicalGeometryFields(dimensions));if(payload.length==null&&payload.faceToFaceMm>0)payload.length=payload.faceToFaceMm;
  const command=createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,payload,{source:'macro-pipe-attachment'});
  const result=runPrepared(engine,ctx,command);
  return afterRouteOperation(result,value=>{
   if(!value)throw Error('Pipe attachment cancelled');
   const route=engine.getRoutes().find(r=>r.id===routeId),index=route&&routeDependencies(route),record=route?.engineering?.[index?.attachments.get(id)];
   const c=record&&routeAttachmentToComponent(route,record,{nodes:{get:n=>routeNode(route,n,index)},segments:{get:s=>routeSegment(route,s,index)}}),warnings=c?.metadata?.warnings||[];if(c)ctx.lastEntities=[c];
   return {message:component+' attached: '+id+(warnings.length?' · '+warnings.join('; '):''),routeId,segmentId,attachmentId:id,warnings};
  });
 };
 register('PIPE_ATTACHMENT',(args,ctx)=>insert(args,ctx));
 register('PIPE_SUPPORT',(args,ctx)=>insert(args,ctx,true));
 register('PIPE_MASS',(args,ctx)=>{
  assertUniqueOptions(args);
  const {opts,values}=parseMacroRouteKv(args),engine=routeEngineOrThrow(ctx);
  if(values.length||Object.keys(opts).some(k=>!routeOptions.includes(k)&&!['ID','DRY_MASS_KG'].includes(k))||!opts.ID||opts.DRY_MASS_KG===undefined)throw Error('Usage: PIPE_MASS ROUTE=route-id ID=attachment-id DRY_MASS_KG=number|CLEAR');
  const routeId=routeIdFromOptsOrActive(engine,opts,'PIPE_MASS',ctx),id=opts.ID;
  const route=engine.getRoutes().find(r=>r.id===routeId);
  if(!route?.engineering?.some(record=>record.id===id))throw Error('No engineering attachment '+id+' in route '+routeId);
  const value=opts.DRY_MASS_KG.toUpperCase()==='CLEAR'?null:dryMassKg(opts.DRY_MASS_KG);
  const command=createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId,id,key:'dryMassKg',value},{source:'macro-pipe-mass'});
  return afterRouteOperation(runPrepared(engine,ctx,command),result=>{
   if(!result)throw Error('Pipe mass change cancelled');
   return {message:value===null?'Explicit dry mass cleared: '+id:'Dry mass set: '+id+' = '+value+' kg',routeId,attachmentId:id,dryMassKg:value};
  });
 });
 for(const [name,action] of [['ENG_UNDO','undo'],['ENG_REDO','redo']])register(name,(args,ctx)=>{
  if(args.length)throw Error('Usage: '+name);
  if(ctx.routeState?.active)throw Error('End the active ROUTE draft before '+name);
  const engine=routeEngineOrThrow(ctx),method=ctx[ASYNC_ROUTE_CONTEXT]&&engine[action+'Async']?action+'Async':action;
  return afterRouteOperation(engine[method](),changed=>{
   if(changed){
    ctx.lastEntities=[];ctx.lastPoint=null;
    const id=getMacroActiveRouteId(ctx);
    if(id&&!engine.getRoutes().some(route=>route.id===id))clearMacroActiveRouteId(ctx);
   }
   return {message:changed?name+' applied':name+': Nothing to '+action,changed:Boolean(changed)};
  });
 });
 register('TEE_BRANCH',(args,ctx)=>{const {opts,values}=parseMacroRouteKv(args),engine=routeEngineOrThrow(ctx),routeId=routeIdFromOptsOrActive(engine,opts,'TEE_BRANCH',ctx),id=opts.ID||values[0],raw=opts.DELTA||values[1];if(!id||!raw)throw Error('Usage: TEE_BRANCH ID=tee-id DELTA=dx,dy,dz');const d=String(raw).split(',').map(Number);if(d.length!==3||d.some(v=>!Number.isFinite(v)))throw Error('Specify finite XYZ branch displacement');const command=createCommand(CommandTypes.EXTEND_TEE_BRANCH,{routeId,id,dx:d[0],dy:d[1],dz:d[2],nodeId:uid('node'),segmentId:uid('segment')},{source:'macro-tee-branch'});return afterRouteOperation(ctx[ASYNC_ROUTE_CONTEXT]?engine.executePrepared([command]):engine.execute(command),route=>({message:'Tee branch extended: '+id,routeId,attachmentId:id,segmentId:command.payload.segmentId}));});
}
