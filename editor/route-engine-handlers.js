import {ANNOTATION_KINDS,createGuideAnnotation,annotationPoints,transformGuideAnnotation} from '../geometry/engineering-guide-annotation.js';
import {planGuideEdit} from '../geometry/engineering-guide-transform.js';
import {createPathGuide,samplePathGuide,translatePathGuide} from '../geometry/engineering-path-guide.js';
import {createClosedPlanarGuide,sampleClosedPlanarGuide,translateClosedPlanarGuide} from '../geometry/engineering-planar-guide.js';
import {createPlanarConicGuide,translateConicGuide,sampleConicGuide} from '../geometry/engineering-conic-guide.js';
import {editInlineComponent} from '../core/engineering/inline-component-edit.js';
import {rehostInlineSupport,editHostedSupport} from '../core/engineering/explicit-support-rehost.js';
import {assignSpecification} from '../core/engineering/specification-registry.js';
import {editInlinePort} from '../core/engineering/explicit-inline-port-edit.js';
import {bindNativeCopyPorts} from '../core/engineering/native-copy-port-binding.js';
import {editBoundElbow} from '../core/engineering/bound-elbow-edit.js';
import {refreshNativePipingRoute,refreshNativePipingComponent} from '../formats/dxf/semantic/native-piping-conversion.js';
import {editSteelMembers,isSteelChange} from '../core/engineering/steel-member-edit.js';
import {planSteelChange} from '../core/engineering/steel-change-plan.js';
import {planSolidEdit,applySolidPlan} from '../core/engineering/solid-edit.js';
import {STEEL_EDITS,planSteelEdit,applySteelPlan} from '../core/engineering/steel-frame-edit.js';
import {editEquipmentRecords,equipmentEditScope,equipmentConnectionWarnings} from '../core/engineering/equipment-edit.js';
import {validateVesselMountDeletion} from '../core/engineering/vessel-mounts.js';
import {prepareDimensionGuide} from '../core/engineering/associative-dimension.js';
import {routeInputPoint} from './route-elevation.js';
import {sourceBendWarning} from '../core/engineering/source-bend-validation.js';
import {teeProblem} from '../core/engineering/tee-fit.js';
import {normalizeHostedInsertion,isUnhostedPhysicalComponent} from './hosted-insertion-command.js';
import {transformDerivedSolid} from '../core/engineering/derived-solid-transform.js';
import {editSupportRestraints} from '../core/engineering/support-restraints.js';
import {attachNodeSupport} from './node-support-command.js';
import {reconcileAdvisorySupports,reconcileMovedSupport,advisoryOnly} from '../core/engineering/advisory-support-association.js';
import {componentRecords} from '../core/engineering/network-record-index.js';
import {recordPosition,recordsByIds,replaceFixedRecords,replaceRecordsById} from './fixed-collection-change.js';
import {onLine,partsOfLines,withLineNumber} from '../core/engineering/line-number.js';
import {isSteelRoute} from '../core/engineering/steel-member-edit.js';
import {appendRouteRecord} from './route-append-record.js';
import {protectFittingCommand} from './scoped-route-command.js';
import {splitRouteRecord,editTopologyRecord,deleteRouteRecords} from './local-topology-command.js';
import {editLocalNodes} from './local-node-command.js';
import {recoverFittingIdentities} from '../core/engineering/recover-fitting-identities.js';
import {bindFittingPort} from '../core/engineering/legacy-fitting-ports.js';
import {copyRouteNodes,copyRouteForProperty,copyRouteForTopology} from './route-copy-on-write.js';
import {setRouteSpecificationProperty} from '../core/engineering/specification-registry.js';
import {insertPipeAttachment,trimSegmentEndpoint,segmentFrame,resolvePipeAttachment,createAttachmentLookup,extendTeeBranch,removePipeAttachment,setSupportRestraint} from '../core/engineering/pipe-attachments.js';
import {reviseDesignerProfileField} from '../core/engineering/designer-profile-revision.js';
import {setEngineeringProperty,pressureBasisFor} from '../core/engineering/engineering-properties.js';
import { createEmptyRoute } from '../editor/route-contract.js';
import { CommandTypes } from './command-types.js';
import { getCommandHandler, registerCommandHandler } from './command-handlers.js';
import {
  buildAutoBendPayload, buildAutoTeePayload, buildDiagnostics, classifySegmentOrientation, clone, createRouteNode, createRouteSegment,
  ensureRouteFlags, getRouteOrThrow, isSamePoint, normalizeAxisDelta, normalizeInlineComponent, normalizePoint, patchStateWithRoute,
  pointsEqual, resolveTargetPoint, routeBendCandidate, routeNodeIndex, routeTeeCandidate, routeAttachmentToComponent, uid, isSteel,
} from './route-engine-utils.js';

const defaultHandlersRegistered = () => !!getCommandHandler(CommandTypes.ROUTE_START);
const modelPatch = (state, routes, components, routeId, type) => ({ model: { ...(state.model || {}), routes, components }, diagnostics: buildDiagnostics(state, routeId, type) });

export function registerDefaultRouteHandlers() {
  if (defaultHandlersRegistered()) return;
  registerCommandHandler(CommandTypes.RECOVER_LEGACY_FITTINGS,(state)=>{const result=recoverFittingIdentities(state.model);return {model:{...state.model,components:result.components},diagnostics:{...state.diagnostics,networkWarnings:result.warnings,legacyFittingRecovery:result.recovered}};});
  registerCommandHandler(CommandTypes.EDIT_STEEL_MEMBERS,(state,command)=>{
    const p=command.payload,plan=STEEL_EDITS.includes(p.operation)?planSteelEdit(state.model,p):isSteelChange(p)?planSteelChange(state.model.routes,p):null,routes=plan?applySteelPlan(state.model.routes,plan):editSteelMembers(state.model.routes,p);
    return {model:{...state.model,routes},diagnostics:{...buildDiagnostics(state,state.selection?.activeRouteId,command.type),networkWarnings:plan?.warnings||[]}};
  });
  registerCommandHandler(CommandTypes.EDIT_SOLIDS,(state,command)=>{
    const plan=planSolidEdit(state.model.components,command.payload);
    return {model:{...state.model,components:applySolidPlan(state.model.components,plan)},diagnostics:buildDiagnostics(state,state.selection?.activeRouteId,command.type)};
  });
  registerCommandHandler(CommandTypes.ROUTE_START, (state, command) => {
    const point = routeInputPoint(command.payload), route = createEmptyRoute(command.payload.routeId || uid('route'), command.payload.spec || {});
    route.nodes.push({...createRouteNode(command.payload.nodeId || uid('node'), point.x, point.y, point.z),...point});
    return patchStateWithRoute(state, [...(state.model?.routes || []), route], route.id, command.type);
  });
  registerCommandHandler(CommandTypes.ROUTE_SEGMENT_ADD,(state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),routes=state.model.routes.slice();
    protectFittingCommand(state,command,route.id);const result=appendRouteRecord(route,command);routes[index]=result.route;
    const patch=patchStateWithRoute(state,routes,route.id,command.type);if(result.warnings.length)patch.diagnostics.networkWarnings=result.warnings;return patch;
  });
  registerCommandHandler(CommandTypes.ROUTE_SEGMENT_EDIT, (state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),routes=state.model.routes.slice();
    routes[index]=editLocalNodes(route,command);return patchStateWithRoute(state,routes,route.id,command.type);
  });
  registerCommandHandler(CommandTypes.ROUTE_NODE_MOVE, (state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),routes=state.model.routes.slice();
    routes[index]=editLocalNodes(route,command);return patchStateWithRoute(state,routes,route.id,command.type);
  });
  registerCommandHandler(CommandTypes.ROUTE_POLYLINE_CREATE, (state, command) => {
    const { routeId, points, spec, catalogueClass, recordIdPrefix } = command.payload;
    if (!points || points.length < 2) throw new Error('Polyline requires at least two points');
    let route = createEmptyRoute(routeId || uid('route'), spec || {});
    if(catalogueClass)route=assignSpecification(route,catalogueClass,{retain:true});
    route.nodes = points.map((raw,i)=>{const p=routeInputPoint(raw);return {...createRouteNode(recordIdPrefix?`${recordIdPrefix}/node/${i}`:uid('node'),p.x,p.y,p.z),...p};});
    for (let i = 0; i < route.nodes.length - 1; i++) route.segments.push(createRouteSegment(recordIdPrefix?`${recordIdPrefix}/span/${i}`:uid('segment'), route.nodes[i].id, route.nodes[i + 1].id, 'PIPE', classifySegmentOrientation(route.nodes[i], route.nodes[i + 1])));
    return patchStateWithRoute(state, [...(state.model?.routes || []), route], route.id, command.type);
  });
  registerCommandHandler(CommandTypes.ROUTE_STRETCH, (state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),routes=state.model.routes.slice();
    routes[index]=editLocalNodes(route,command);return patchStateWithRoute(state,routes,route.id,command.type);
  });
  registerCommandHandler(CommandTypes.ROUTE_ROTATE, (state, command) => {
    const { index, route } = getRouteOrThrow(state, command.payload.routeId), nextRoutes = [...(state.model.routes || [])], nextRoute = clone(route);
    const { pivot, angle, axis, nodeIds } = command.payload;
    if (!pivot || angle === undefined) throw new Error('Rotate requires pivot and angle');
    const p = normalizePoint(pivot), rad = angle * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    for (const node of (nodeIds ? nextRoute.nodes.filter((n) => nodeIds.includes(n.id)) : nextRoute.nodes)) {
      const dx = node.x - p.x, dy = node.y - p.y, dz = node.z - p.z;
      if (axis === 'Z') { node.x = p.x + dx * cos - dy * sin; node.y = p.y + dx * sin + dy * cos; }
      else if (axis === 'X') { node.y = p.y + dy * cos - dz * sin; node.z = p.z + dy * sin + dz * cos; }
      else if (axis === 'Y') { node.x = p.x + dx * cos + dz * sin; node.z = p.z - dx * sin + dz * cos; }
    }
    const nodeIndex = routeNodeIndex(nextRoute);
    for (const seg of nextRoute.segments) seg.orientation = classifySegmentOrientation(nodeIndex[seg.from], nodeIndex[seg.to]);
    nextRoutes[index] = nextRoute;
    return patchStateWithRoute(state, nextRoutes, nextRoute.id, command.type);
  });
  registerCommandHandler(CommandTypes.ROUTE_BREAK,(state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),routes=state.model.routes.slice();
    routes[index]=splitRouteRecord(route,command);return patchStateWithRoute(state,routes,route.id,command.type);
  });
  registerCommandHandler(CommandTypes.GUIDE_CREATE, (state, command) => {
    const {id,guideType,points}=command.payload,type=guideType||'LINE';
    if(id&&(state.model.guides||[]).some(g=>g.id===id))throw Error('Guide identity already exists');
    const annotation=ANNOTATION_KINDS.includes(type)?createGuideAnnotation(type,points||[],command.payload.options):null;
    const conic=['CIRCLE','ARC','ELLIPSE'].includes(type)?createPlanarConicGuide(type,points||[],command.payload.options):null,planar=['RECTANGLE','POLYGON'].includes(type)?createClosedPlanarGuide(type,points||[],command.payload.options):null,path=['LINE','POLYLINE','SPLINE'].includes(type)?createPathGuide(type,points||[]):null;
    const guide={id:id||uid('guide'),type,points:annotation?annotationPoints(annotation):conic?sampleConicGuide(conic):planar?sampleClosedPlanarGuide(planar):path?samplePathGuide(path):(points||[]).map(p=>normalizePoint(p)),attributes:{SOURCE:'guide-layer',guideType:type},...(conic?{conic}:{}),...(planar?{planar}:{}),...(path?{path}:{}),...(annotation?{annotation}:{})};
    return {model:{...state.model,guides:[...(state.model?.guides||[]),guide]}};
  });
  registerCommandHandler(CommandTypes.GUIDE_MOVE, (state, command) => {
    const rows=state.model?.guides||[],i=recordPosition(rows,command.payload.id),delta=normalizeAxisDelta(command.payload);
    let guides=rows;
    if(i>=0){const g=rows[i];if(g.association)throw Error('Edit the associative dimension offset to move its display');
      const annotation=g.annotation?transformGuideAnnotation(g.annotation,p=>({x:p.x+delta.dx,y:p.y+delta.dy,z:p.z+delta.dz})):null,conic=g.conic?translateConicGuide(g.conic,delta):null,planar=g.planar?translateClosedPlanarGuide(g.planar,delta):null,path=g.path?translatePathGuide(g.path,delta):null;
      guides=replaceFixedRecords(rows,[[i,{...g,...(conic?{conic}:{}),...(planar?{planar}:{}),...(path?{path}:{}),...(annotation?{annotation}:{}),points:annotation?annotationPoints(annotation):conic?sampleConicGuide(conic):planar?sampleClosedPlanarGuide(planar):path?samplePathGuide(path):g.points.map(p=>({x:p.x+delta.dx,y:p.y+delta.dy,z:p.z+delta.dz}))}]]);
    }
    return {model:{...(state.model||{}),guides}};
  });
  registerCommandHandler(CommandTypes.GUIDE_ASSOCIATE,(state,command)=>{
    const {id,association,replace}=command.payload,rows=state.model.guides||[],i=recordPosition(rows,id);
    const editing=Number.isInteger(i)&&i>=0,prior=editing?rows[i]:null;
    if(!id||Boolean(replace)!==editing||editing&&!prior.association)throw Error('Choose a new dimension ID or an existing associative dimension');
    const guide=prepareDimensionGuide(id,association,state.model,prior);
    return {model:{...state.model,guides:editing?replaceFixedRecords(rows,[[i,guide]]):[...rows,guide]}};
  });
  registerCommandHandler(CommandTypes.GUIDE_TRANSFORM,(state,command)=>({model:{...state.model,guides:planGuideEdit(state.model.guides||[],command.payload)}}));
  registerCommandHandler(CommandTypes.GUIDE_DELETE, (state, command) => {
    const idList = Array.isArray(command.payload.id) ? command.payload.id : [command.payload.id];
    return { model: { ...(state.model || {}), guides: (state.model?.guides || []).filter((g) => !idList.includes(g.id)) } };
  });
  registerCommandHandler(CommandTypes.ROUTE_SPLIT_SEGMENT,(state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),routes=state.model.routes.slice();
    routes[index]=splitRouteRecord(route,command);return patchStateWithRoute(state,routes,route.id,command.type);
  });
  registerCommandHandler(CommandTypes.ROUTE_DELETE, (state, command) => {
    const { routeId, segmentId, nodeId } = command.payload;
    const original=(state.model.routes||[]).find(r=>r.id===routeId),rows=state.model.components||[];
    let patch,next;
    if (segmentId || nodeId) {
      const { index, route } = getRouteOrThrow(state, routeId), nextRoutes = [...(state.model.routes || [])];
      next=deleteRouteRecords(route,{segmentId,nodeId});nextRoutes[index]=next;
      patch=patchStateWithRoute(state,nextRoutes,next.id,command.type);
    }else patch=patchStateWithRoute(state,(state.model.routes||[]).filter(r=>r.id!==routeId),null,command.type);
    if(!original)return patch;
    const components=(componentRecords(rows).scoped.get(routeId)||[]).filter(advisoryOnly);
    const result=reconcileAdvisorySupports({command:{type:'scopedRoute'},originals:[original],components},{routes:next?[next]:[],removedRouteIds:next?[]:[routeId],components:[],warnings:[]});
    if(result.components.length)patch.model.components=replaceRecordsById(rows,result.components);
    if(result.warnings.length)patch.diagnostics.networkWarnings=result.warnings;
    return patch;
  });
  registerCommandHandler(CommandTypes.ROUTE_REPLACE_SPAN,(state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),routes=state.model.routes.slice(),result=editTopologyRecord(route,protectFittingCommand(state,{...command,payload:{...command.payload}}));routes[index]=result.route;const patch=patchStateWithRoute(state,routes,route.id,command.type);patch.diagnostics.networkWarnings=result.warnings;return patch;
  });
  registerCommandHandler(CommandTypes.REPLACE_PIPE_FITTING,(state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),result=editTopologyRecord(route,protectFittingCommand(state,{...command,payload:{...command.payload}})),routes=replaceFixedRecords(state.model.routes,[[index,result.route]]),patch=patchStateWithRoute(state,routes,route.id,command.type);patch.diagnostics.networkWarnings=result.warnings;return patch;
  });
  registerCommandHandler(CommandTypes.INSERT_PIPE_ATTACHMENT,(state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),routes=state.model.routes.slice(),result=editTopologyRecord(route,protectFittingCommand(state,{...command,payload:{...command.payload}}));
    routes[index]=result.route;const patch=patchStateWithRoute(state,routes,route.id,command.type);
    if(result.warnings?.length)patch.diagnostics.networkWarnings=result.warnings;return patch;
  });
  registerCommandHandler(CommandTypes.DELETE_PIPE_ATTACHMENT,(state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),routes=state.model.routes.slice(),result=editTopologyRecord(route,protectFittingCommand(state,{...command,payload:{...command.payload}}));
    routes[index]=result.route;const patch=patchStateWithRoute(state,routes,route.id,command.type);
    if(result.warnings?.length)patch.diagnostics.networkWarnings=result.warnings;return patch;
  });
  registerCommandHandler(CommandTypes.EXTEND_TEE_BRANCH,(state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),routes=state.model.routes.slice(),result=editTopologyRecord(route,protectFittingCommand(state,{...command,payload:{...command.payload}}));
    routes[index]=result.route;const patch=patchStateWithRoute(state,routes,route.id,command.type);
    if(result.warnings?.length)patch.diagnostics.networkWarnings=result.warnings;return patch;
  });
  registerCommandHandler(CommandTypes.SET_INLINE_SUPPORT_RESTRAINT,(state,command)=>{
    const rows=state.model.components||[],i=recordPosition(rows,command.payload.id),c=rows[i];if(c?.type!=='SUPPORT')throw Error('Support no longer exists');
    const next={...c,metadata:{...c.metadata,restraints:editSupportRestraints(c.metadata?.restraints,command.payload)}};
    return {model:{...state.model,components:replaceFixedRecords(rows,[[i,next]])},diagnostics:buildDiagnostics(state,command.payload.routeId,command.type)};
  });
  registerCommandHandler(CommandTypes.SET_SUPPORT_RESTRAINT,(state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),next=copyRouteForProperty(route,{id:command.payload.id}),routes=[...state.model.routes];
    setSupportRestraint(next,command.payload);routes[index]=next;return patchStateWithRoute(state,routes,route.id,command.type);
  });
  registerCommandHandler(CommandTypes.SET_LINE_NUMBER,(state,command)=>{
    const {routeIds,value}=command.payload,model=state.model,ids=[...new Set(routeIds||[])],before=recordsByIds(model.routes||[],ids);
    if(!ids.length||before.length!==ids.length||before.some(isSteelRoute))throw Error('Select pipes to give them a line number');
    const routes=before.map(r=>withLineNumber(r,value)),byId=new Map(routes.map(r=>[r.id,r])),lineOf=c=>byId.get(c.attributes?.ROUTE_ID||c.metadata?.source?.routeId);
    const parts=partsOfLines(model.components,ids).filter(c=>c.attributes&&lineOf(c)).map(c=>onLine(c,lineOf(c)));
    return patchStateWithRoute(state,replaceRecordsById(model.routes,routes),ids[0],command.type,parts.length?{modelComponents:replaceRecordsById(model.components,parts)}:{});
  });
  registerCommandHandler(CommandTypes.SET_ENGINEERING_PROPERTY,(state,command)=>{
    const {index,route}=getRouteOrThrow(state,command.payload.routeId),next=copyRouteForProperty(route,command.payload);
    const {id,segmentId,key,value}=command.payload;
    const entity=id?next.engineering?.find(e=>e.id===id):segmentId?next.segments.find(e=>e.id===segmentId):null;
    if((id||segmentId)&&!entity)throw Error('Engineering entity no longer exists');
    if(entity){const props=entity.properties||={};if(key==='material'&&value!==(props.material??entity.payload?.material??route.spec?.material)){delete props.materialDensityKgM3;if(entity.payload)delete entity.payload.materialDensityKgM3;}
    if(key==='insulation'&&value!==(props.insulation??entity.payload?.insulation??route.spec?.insulation)){delete props.insulationDensityKgM3;if(entity.payload)delete entity.payload.insulationDensityKgM3;}
    if(key==='fluid'&&value!==(props.fluid??entity.payload?.fluid??route.spec?.fluid)){delete props.fluidDensityKgM3;if(entity.payload)delete entity.payload.fluidDensityKgM3;props.fluidDensityKgM3=null;}
    if(command.payload.designerProfileEdit)reviseDesignerProfileField(entity,key,value);
    setEngineeringProperty(props,key,value);}else setRouteSpecificationProperty(next,key,value);
    if(value===null&&entity?.payload){const keys=[key,pressureBasisFor(key)].filter(Boolean);for(const k of keys){delete entity.payload[k];if(entity.payload.custom)delete entity.payload.custom[k];}}
    return patchStateWithRoute(state,replaceFixedRecords(state.model.routes,[[index,next]]),route.id,command.type);
  });
  registerCommandHandler(CommandTypes.EDIT_INLINE_COMPONENT,(state,command)=>{if(['moveHostedSupport','detachSupport'].includes(command.payload.operation)){const route=state.model.routes.find(r=>r.id===command.payload.routeId),record=route?.engineering?.find(e=>e.id===command.payload.id);const r=editHostedSupport(state.model,command.payload,record?routeAttachmentToComponent(route,record):null);return modelPatch(state,r.routes,r.components,command.payload.targetRouteId||command.payload.routeId,command.type);}if(command.payload.operation==='attachSupport'){const r=rehostInlineSupport(state.model,command.payload);return modelPatch(state,r.routes,r.components,command.payload.routeId,command.type);}const rows=state.model.components||[],i=recordPosition(rows,command.payload.id);if(i<0)throw Error('Component no longer exists');const next=['bindPort','releasePort'].includes(command.payload.operation)?editInlinePort(state.model,rows[i],command.payload):editInlineComponent(rows[i],command.payload);const result=reconcileMovedSupport(rows[i],next,state.model.routes||[]),diagnostics=buildDiagnostics(state,state.selection?.activeRouteId,command.type);if(result.warnings.length)diagnostics.networkWarnings=result.warnings;return {model:{...state.model,components:replaceFixedRecords(rows,[[i,result.component]])},diagnostics};});
  registerCommandHandler(CommandTypes.EDIT_AUTHORED_EQUIPMENT,(state,command)=>{
    const result=editEquipmentRecords(state.model.components||[],command.payload,state.model),scope=equipmentEditScope(result.components,command.payload);
    const warnings=[...new Set([...result.warnings,...equipmentConnectionWarnings(scope,result.routes)])];
    return {model:{...state.model,components:result.components,routes:result.routes},diagnostics:{...state.diagnostics,networkWarnings:warnings}};
  });
  registerCommandHandler(CommandTypes.ADD_NATIVE_PIPING,(state,command)=>{const {route,component,bindPorts,id,routes:several}=command.payload,model=state.model;if(several){const ids=new Set((model.routes||[]).map(r=>r.id));if(!several.length||several.some(r=>!r?.id||ids.has(r.id))||new Set(several.map(r=>r.id)).size!==several.length)throw Error('Native source already converted; existing engineering copy retained');return {model:{...model,routes:[...(model.routes||[]),...several]},diagnostics:buildDiagnostics(state,several.at(-1).id,command.type)};}if(bindPorts!==undefined){const rows=model.components||[],i=rows.findIndex(c=>c.id===id);if(i<0)throw Error('Native fitting copy no longer exists');const next=bindNativeCopyPorts(model,rows[i],bindPorts);return {model:{...model,components:replaceFixedRecords(rows,[[i,next]])},diagnostics:buildDiagnostics(state,state.selection?.activeRouteId,command.type)};}if(Boolean(route)===Boolean(component))throw Error('Exactly one native conversion record required');const key=route?'routes':'components',record=route||component,rows=model[key]||[];const i=rows.findIndex(c=>c.id===record.id);if(command.payload.refresh){if(i<0)throw Error('No existing engineering copy to refresh');const updated=route?refreshNativePipingRoute(rows[i],route,model):refreshNativePipingComponent(rows[i],component);return {model:{...model,[key]:replaceFixedRecords(rows,[[i,updated]])},diagnostics:buildDiagnostics(state,route?.id??state.selection?.activeRouteId,command.type)};}if(!record.id||i>=0)throw Error('Native source already converted; existing engineering copy retained');return {model:{...model,[key]:[...rows,record]},diagnostics:buildDiagnostics(state,route?.id??state.selection?.activeRouteId,command.type)};});
  registerCommandHandler(CommandTypes.ADD_AUTHORED_COMPONENTS,(state,command)=>{
    const rows=command.payload.components||[],existing=state.model.components||[],used=new Set(existing.map(c=>c.id));
    for(const c of rows){if(!c?.id||!c.type||used.has(c.id))throw Error('Invalid or duplicate authored component identity: '+c?.id);used.add(c.id);}
    return {model:{...state.model,components:[...existing,...rows]},diagnostics:buildDiagnostics(state,state.selection?.activeRouteId,command.type)};
  });
  registerCommandHandler(CommandTypes.ATTACH_NODE_SUPPORT,attachNodeSupport);
  registerCommandHandler(CommandTypes.INSERT_COMPONENT, (state, command) => {
    const hosted=normalizeHostedInsertion(command);
    if(hosted.type!==command.type)return getCommandHandler(hosted.type)(state,hosted);
    const component=normalizeInlineComponent(command.payload,state);
    if(isUnhostedPhysicalComponent(command.payload))component.metadata.warnings.push('Unhosted component: no physical pipe station or pipe cut is established');
    return modelPatch(state,[...(state.model?.routes||[])],[...(state.model?.components||[]),component],command.payload.routeId||state.selection?.activeRouteId||null,command.type);
  });
  registerCommandHandler(CommandTypes.TRANSFORM_DERIVED_SOLID,(state,command)=>{
    const rows=state.model.components||[],i=recordPosition(rows,command.payload.id);if(i<0)throw Error('Derived solid no longer exists');const updated=transformDerivedSolid(rows[i],command.payload),components=replaceFixedRecords(rows,[[i,updated]]);return {model:{...state.model,components},diagnostics:buildDiagnostics(state,state.selection?.activeRouteId,command.type)};
  });
  registerCommandHandler(CommandTypes.DELETE_COMPONENT, (state, command) => {
    const rows=state.model?.components||[];
    validateVesselMountDeletion(rows,command.payload.id);
    return modelPatch(state,[...(state.model?.routes||[])],rows.filter(item=>item.id!==command.payload.id),command.payload.routeId||state.selection?.activeRouteId||null,command.type);
  });
  registerCommandHandler(CommandTypes.AUTO_BEND, (state, command) => {
    if(command.payload.editBoundElbow===true){const r=editBoundElbow(state.model,command.payload);return modelPatch(state,r.routes,r.components,command.payload.routeId,command.type);}
    const { index, route } = getRouteOrThrow(state, command.payload.routeId), nextRoutes = [...(state.model.routes || [])], nextRoute = ensureRouteFlags(clone(route));
    const retry=command.payload.nodeId;if(retry&&(state.model.components||[]).some(c=>c.id===`route:${route.id}:auto-bend:${retry}`&&c.attributes?.['ENGINEERING-PLACEMENT-STATUS']==='UNRESOLVED'))nextRoute.convertedBendNodes=nextRoute.convertedBendNodes.filter(id=>id!==retry);
    const candidate = routeBendCandidate(nextRoute, retry);
    if (!candidate) throw new Error('No eligible bend conversion candidate found');
    const sourceWarning=sourceBendWarning(nextRoute,candidate,command.payload.resolved||{},command.payload,state.model);
    if(sourceWarning){
      // Preserve a dimensionless manual request as an authored, unresolved
      // occurrence. Do not cut either pipe or manufacture an elbow radius.
      const p=command.payload,missing=!p.resolved?.id&&sourceWarning.includes('Bend tangent unavailable');
      if(!missing)return {diagnostics:{...state.diagnostics,networkWarnings:[sourceWarning]}};
      const id=`route:${route.id}:auto-bend:${candidate.nodeId}`,component=normalizeInlineComponent({...p,id,component:'ELBOW',routeId:route.id,nodeId:candidate.nodeId,point:candidate.cornerPoint,ep1:null,ep2:null,cp:null},state);
      component.attributes['ENGINEERING-PLACEMENT-STATUS']='UNRESOLVED';component.attributes['ENGINEERING-WARNING']=sourceWarning;component.metadata.warnings=[sourceWarning];
      // A single authored unresolved occurrence replaces the schematic corner;
      // the original two pipe spans and their identities are unchanged.
      nextRoute.convertedBendNodes.push(candidate.nodeId);nextRoutes[index]=nextRoute;
      const patch=modelPatch(state,nextRoutes,(state.model.components||[]).filter(x=>x.id!==id).concat(component),route.id,command.type);patch.diagnostics.networkWarnings=[sourceWarning];return patch;
    }
    if (!nextRoute.convertedBendNodes.includes(candidate.nodeId)) nextRoute.convertedBendNodes.push(candidate.nodeId);
    const payload = buildAutoBendPayload(nextRoute, candidate, command.payload.resolved || {}, command.payload), component = normalizeInlineComponent(payload, { model: state.model, selection: state.selection });
    const prevSegIndex = nextRoute.segments.findIndex((seg) => seg.id === candidate.prevSegId), nextSegIndex = nextRoute.segments.findIndex((seg) => seg.id === candidate.nextSegId);
    if (prevSegIndex >= 0 && nextSegIndex >= 0) {
      const nodeEp1 = createRouteNode(uid('node'), payload.ep1.x, payload.ep1.y, payload.ep1.z), nodeEp2 = createRouteNode(uid('node'), payload.ep2.x, payload.ep2.y, payload.ep2.z);
      trimSegmentEndpoint(nextRoute,prevSegIndex,nodeEp1,'to');trimSegmentEndpoint(nextRoute,nextSegIndex,nodeEp2,'from');
      bindFittingPort(component,'ep1',route.id,nodeEp1.id);bindFittingPort(component,'ep2',route.id,nodeEp2.id);bindFittingPort(component,'center',route.id,candidate.nodeId);
    }
    nextRoutes[index] = nextRoute;
    return modelPatch(state, nextRoutes, (state.model?.components || []).filter((item) => item.id !== component.id).concat(component), nextRoute.id, command.type);
  });
  registerCommandHandler(CommandTypes.AUTO_TEE, (state, command) => {
    const { index, route } = getRouteOrThrow(state, command.payload.routeId), nextRoutes = [...(state.model.routes || [])];let nextRoute = ensureRouteFlags(clone(route));
    const candidate = command.payload.candidate || routeTeeCandidate(state.model?.routes || [], nextRoute, command.payload.nodeId);
    if (!candidate) throw new Error('No eligible tee conversion candidate found');
    if (isSteel(route) || isSteel((state.model.routes || []).find((r) => r.id === candidate.branchRouteId))) throw new Error('A pipe tee cannot join steel members');
    // A tee of the catalogue keeps its lengths. Nothing is cut where it does not fit.
    const found = command.payload.resolved, run = Number(found?.runCenterToEnd), misfit = found?.id && run > 0 ? teeProblem(state.model.routes || [], candidate, { run, branch: Number(found.branchCenterToEnd) || run }) : '';
    if (misfit) return { diagnostics: { ...state.diagnostics, networkWarnings: [misfit] } };
    let targetNodeId = candidate.nodeId;
    if (candidate.isMidSegmentSplit) {
      const segIndex=nextRoute.segments.findIndex(seg=>seg.id===candidate.intersectedSegment?.id);
      if(segIndex>=0){nextRoute=splitRouteRecord(nextRoute,{type:CommandTypes.ROUTE_SPLIT_SEGMENT,payload:{segmentId:candidate.intersectedSegment.id,point:candidate.point}});const middleNode=nextRoute.nodes.at(-1),first=nextRoute.segments[segIndex],second=nextRoute.segments[segIndex+1];targetNodeId=middleNode.id;Object.assign(candidate,{nodeId:targetNodeId,prevSeg:first,nextSeg:second,nodeIndex:routeNodeIndex(nextRoute)});}
    }
    if (!nextRoute.convertedTeeNodes.includes(targetNodeId)) nextRoute.convertedTeeNodes.push(targetNodeId);
    const payload = buildAutoTeePayload(state.model?.routes || [], nextRoute, candidate, command.payload.resolved || {}, command.payload), component = normalizeInlineComponent(payload, { model: state.model, selection: state.selection });
    const prevSegIndex = candidate.prevSeg ? nextRoute.segments.findIndex((seg) => seg.id === candidate.prevSeg.id) : -1, nextSegIndex = candidate.nextSeg ? nextRoute.segments.findIndex((seg) => seg.id === candidate.nextSeg.id) : -1;
    if (prevSegIndex >= 0) { const nodeEp1 = createRouteNode(uid('node'), payload.ep1.x, payload.ep1.y, payload.ep1.z); trimSegmentEndpoint(nextRoute,prevSegIndex,nodeEp1,'to');bindFittingPort(component,'ep1',route.id,nodeEp1.id); }
    if (nextSegIndex >= 0) { const nodeEp2 = createRouteNode(uid('node'), payload.ep2.x, payload.ep2.y, payload.ep2.z); trimSegmentEndpoint(nextRoute,nextSegIndex,nodeEp2,'from');bindFittingPort(component,'ep2',route.id,nodeEp2.id); }
    bindFittingPort(component,'center',route.id,targetNodeId);
    if (payload.branchOdSource) component.attributes['BRANCH-OD-SOURCE'] = payload.branchOdSource;
    if (candidate.branchRouteId) {
      const branchRouteIndex = nextRoutes.findIndex((r) => r.id === candidate.branchRouteId);
      if (branchRouteIndex >= 0) {
        const branchRoute = clone(nextRoutes[branchRouteIndex]), otherNode = branchRoute.nodes.find((item) => isSamePoint(item, payload.point)), otherSegIndex = branchRoute.segments.findIndex((seg) => seg.id === candidate.branchSeg?.id);
        if (otherNode && otherSegIndex >= 0) { const nodeBp = createRouteNode(uid('node'), payload.bp.x, payload.bp.y, payload.bp.z); trimSegmentEndpoint(branchRoute,otherSegIndex,nodeBp,branchRoute.segments[otherSegIndex].from===otherNode.id?'from':'to'); nextRoutes[branchRouteIndex] = branchRoute;bindFittingPort(component,'bp',branchRoute.id,nodeBp.id);bindFittingPort(component,'branchCenter',branchRoute.id,otherNode.id); }
      }
    }
    nextRoutes[index] = nextRoute;
    return modelPatch(state, nextRoutes, (state.model?.components || []).filter((item) => item.id !== component.id).concat(component), nextRoute.id, command.type);
  });
}
