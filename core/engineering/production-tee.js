import {createEmptyRoute, createRouteNode, createRouteSegment} from '../../editor/route-contract.js';
import {classifySegmentOrientation} from '../../editor/route-metrics.js';
import {catalogueOccurrencePayload, pipeCatalogueProperties} from './catalogue-authoring.js';
import {authoredPipeSpecificationValues, effectivePipeSpecification} from './connected-pipe-specification.js';
import {componentRecords, routeRecords} from './network-record-index.js';
import {nominalDn} from './nominal-size.js';
import {insertPipeAttachment, segmentFrame, trimSegmentEndpoint} from './pipe-attachments.js';
import {finitePortPoint, inlinePortOccupied, physicalPortLinks} from './physical-port.js';
import {placementSpanKey as key,screenPlacementPipeEnvelopes} from './placement-pipe-clearance.js';
import {routeDependencies} from './route-dependencies.js';
import {newRouteSpec} from './project-defaults.js';
import {teeCatalogueFit, teeFitMessage} from './tee-catalogue-fit.js';
import {routeLineNumber} from './line-number.js';
import {classQualificationContext, fittingClassValues, validateClassOccurrence} from './piping-class-validation.js';

const eps = 1e-6;
const roles = ['runIn', 'runOut', 'branch'];
const plane = ['x', 'y', 'z'];
const dot = (a, b) => a.x*b.x + a.y*b.y + a.z*b.z;
const add = (p, v, t) => ({x:p.x+v.x*t, y:p.y+v.y*t, z:p.z+v.z*t});
const length = (a, b) => Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z);
const point = p => ({x:p.x, y:p.y, z:p.z});
const locked = value => value?.fixed || value?.locked || value?.properties?.fixed || value?.properties?.locked ||
  value?.payload?.fixed || value?.payload?.locked;
const weld = value => ['BW', 'BUTTWELD'].includes(String(value ?? '').toUpperCase().replace(/[\s-]/g, ''));
const positive = n => Number.isFinite(n) && n > eps;

export function teePipeBasis(model, {routeId, segmentId}) {
  const route = routeRecords(model.routes).get(routeId);
  const frame = route && segmentFrame(route, segmentId);
  if (!frame || frame.segment.kind && frame.segment.kind !== 'PIPE') throw Error('Choose a straight pipe span');
  if ([frame.a, frame.b].some(p => !finitePortPoint(p) || p.elevationBasis === 'UNRESOLVED')) throw Error('Resolve the pipe elevations first');
  if (locked(route) || locked(frame.segment)) throw Error('Selected run contains a locked pipe span');
  const values = effectivePipeSpecification(route, frame.segment);
  const authored = authoredPipeSpecificationValues(route.spec, frame.segment.properties);
  if (!nominalDn(values.size) || !values.schedule || !positive(values.odMm) || !positive(values.wallThicknessMm) || values.sources) {
    throw Error('Assign or verify the exact pipe nominal size, schedule, OD and wall before inserting a tee');
  }
  if (authored.endType && !weld(authored.endType)) throw Error('A selected pipe end form is incompatible with a butt-weld tee');
  return {...frame, route, values, endKnown:weld(authored.endType)};
}

function checkAnchors(leg, from, to, inclusive) {
  const anchors = (leg.route.engineering || []).filter(e => e.anchor?.segmentId === leg.segment.id);
  for (const record of anchors) {
    const station = record.anchor.fraction * leg.length;
    if (!Number.isFinite(station) || station < 0 || station > leg.length) throw Error('Resolve attachment station ' + record.id);
    if (inclusive ? station >= from - eps && station <= to + eps : station > from + eps && station < to - eps) {
      throw Error('Tee takeout contains attachment ' + record.id + '. Choose a different station or reroute the branch.');
    }
    if (locked(record)) throw Error('A locked attachment is hosted on the selected span: ' + record.id);
  }
  return anchors.map(record => record.id);
}

function interiorGeometry(model, command, p) {
  const host = teePipeBasis(model, command.host), station = command.host.stationMm, run = p.length/2;
  if (!Number.isFinite(station) || station-run <= eps || station+run >= host.length-eps) {
    throw Error('The selected station needs ' + run + ' mm of straight pipe on each side. Choose another station or reroute.');
  }
  const {direction, lengthMm} = command.newPipe || {};
  if (!finitePortPoint(direction) || Math.abs(Math.hypot(...plane.map(k => direction[k]))-1) > eps ||
      Math.abs(dot(host.axis, direction)) > eps) throw Error('Choose an explicit perpendicular branch direction');
  if (!positive(lengthMm)) throw Error('Enter a positive branch pipe length from the tee weld face');
  const center = add(host.a, host.axis, station), branchFace = add(center, direction, p.branchLength);
  const end = add(branchFace, direction, lengthMm);
  if (!finitePortPoint(end) || length(branchFace,end) <= eps) throw Error('Branch coordinates exceed model precision');
  return {center, faces:[add(center,host.axis,-run),add(center,host.axis,run),branchFace], branchEnd:end,
    direction, affected:[host], anchors:checkAnchors(host,station-run,station+run,true), trims:[run,run,0]};
}

function cornerGeometry(model, command, p) {
  const refs = command.corner || [];
  if (refs.length !== 3 || new Set(refs.map(ref => key(ref.routeId,ref.segmentId))).size !== 3 ||
      refs.some(ref => !['from','to'].includes(ref.end))) throw Error('Choose three distinct pipe ends in run 1, run 2 and branch order');
  const legs = refs.map(ref => {
    const leg = teePipeBasis(model,ref), end = leg[ref.end === 'from' ? 'a' : 'b'];
    return {...leg, end, role:ref.end, outward:add({x:0,y:0,z:0}, leg.axis, ref.end === 'from' ? 1 : -1)};
  });
  const center = point(legs[0].end);
  if (legs.some(leg => length(leg.end,center) > eps)) throw Error('The three selected pipe ends must meet at the same XYZ point');
  if (dot(legs[0].outward,legs[1].outward) > -1+1e-9 || Math.abs(dot(legs[0].outward,legs[2].outward)) > eps) {
    throw Error('Run 1 and Run 2 must be opposed. Choose a perpendicular third leg or reroute.');
  }
  const trims = [p.length/2,p.length/2,p.branchLength];
  const anchors = legs.flatMap((leg,i) => {
    const {route, end} = leg, index = routeDependencies(route);
    const selected = new Set(legs.filter(other => other.route === route && other.end.id === end.id).map(other => other.segment.id));
    const inline = componentRecords(model.components).bound.get(route.id) || [];
    if (locked(end) || index.byNode.has(end.id) || (index.incident.get(end.id)||[]).some(id => !selected.has(id)) ||
        physicalPortLinks(model.connections,route.id,end.id).length || inlinePortOccupied(inline,route.id,end.id)) {
      throw Error('An unselected pipe or fitting owns one of the selected corner nodes');
    }
    const t = trims[i];
    if (leg.length-t <= eps) throw Error(roles[i] + ' is too short for ' + t + ' mm takeout. Reroute or extend the selected leg.');
    return checkAnchors(leg,leg.role==='from'?0:leg.length-t,leg.role==='from'?t:leg.length,true);
  });
  return {center, faces:legs.map((leg,i) => add(center,leg.outward,trims[i])), direction:legs[2].outward,
    affected:legs, anchors, trims};
}

function dimensions(command) {
  const p = catalogueOccurrencePayload(command.teeRow);
  if (p.component !== 'TEE' || !weld(p.endType) || ![p.length,p.branchCenterToEnd,p.odMm,p.wallThicknessMm,p.branchOdMm,p.branchWallThicknessMm].every(positive) ||
      p.wallThicknessMm >= p.odMm/2 || p.branchWallThicknessMm >= p.branchOdMm/2) throw Error('Select a pinned tee with complete butt-weld dimensions');
  return {...p, branchLength:p.branchCenterToEnd};
}

export function productionTeePaths({center,faces,branchEnd}) {
  const paths = [[faces[0],faces[1]],[center,faces[2]]];
  if (branchEnd) paths.push([faces[2],branchEnd]);
  return paths;
}

export function productionTeePlacement(model, command) {
  const p = dimensions(command), g = command.host ? interiorGeometry(model,command,p) : cornerGeometry(model,command,p);
  const sizes = command.host ? [g.affected[0].values.size,g.affected[0].values.size,command.branchRow?.size] : g.affected.map(leg => leg.values.size);
  if (sizes.some((size,i) => nominalDn(size) !== nominalDn(i===2?p.branchSize:p.size))) throw Error('Pipe nominal sizes do not match the selected tee faces');
  const {center,faces,branchEnd,direction,anchors,trims} = g;
  const geometry={center,faces,branchEnd,direction,anchors,trims,endFormsUnknown:g.affected.some(leg => !leg.endKnown)};
  const pieces=productionTeePaths(geometry).map(([a,b],i)=>[a,b,(i===0?p.odMm:p.branchOdMm)/2]);
  const ignore=new Set(g.affected.map(leg=>key(leg.route.id,leg.segment.id)));
  return {geometry,pieces,ignore};
}

export function captureProductionTee(model, command) {
  const {geometry,pieces,ignore}=productionTeePlacement(model,command);
  return {...geometry,clearance:screenPlacementPipeEnvelopes(model,pieces,ignore)};
}

export function prepareProductionTee({command, originals, teeGeometry, projectDefaults, connections}) {
  const {id,host,corner,newPipe,branchRow} = command, p = dimensions(command);
  const {center,faces,branchEnd,direction,anchors,trims,clearance,endFormsUnknown} = teeGeometry;
  const routes = new Map(originals.map(route => [route.id,structuredClone(route)]));
  const owner = routes.get(host?.routeId ?? corner[0].routeId), links = [];
  let tee, branchRoute = null;
  const relate = (role,a,b) => links.push({id:id+'/link/'+role,a,b,gapAtLink:0});
  if (host) {
    // The geometry splitter creates the three faces. Assign the catalogue only
    // after the proposal includes the exact branch pipe and its welded joint.
    let sequence = 0;
    tee = insertPipeAttachment(owner,{component:'TEE',id,segmentId:host.segmentId,stationMm:host.stationMm,
      length:p.length,branchLength:p.branchLength,branchDirection:direction},null,() => id+'/split/'+(++sequence));
    if (tee.warning || !tee.ports) throw Error(tee.warning || 'Tee could not split the selected pipe');
    for (const segment of owner.segments) if (segment.to===tee.ports.runIn || segment.from===tee.ports.runOut) {
      segment.sourceSegmentId=host.segmentId;
    }
    const properties = pipeCatalogueProperties({endType:'BW'},branchRow);
    branchRoute = createEmptyRoute(id+'/branch',newRouteSpec(projectDefaults,{pipeline:newPipe.lineNumber || id+'/branch',
      size:properties.size,schedule:properties.schedule,odMm:properties.odMm,wallThicknessMm:properties.wallThicknessMm,endType:'BW'}));
    const a = createRouteNode(id+'/branch/start',...plane.map(k => faces[2][k]));
    const b = createRouteNode(id+'/branch/end',...plane.map(k => branchEnd[k]));
    branchRoute.nodes.push(a,b);
    const segment = createRouteSegment(id+'/branch/pipe',a.id,b.id,'PIPE',classifySegmentOrientation(a,b));
    branchRoute.segments.push({...segment,properties});
    routes.set(branchRoute.id,branchRoute);
    relate('branch',{routeId:owner.id,nodeId:tee.ports.branch},{routeId:branchRoute.id,nodeId:a.id});
  } else {
    tee = {id,type:'TEE',anchor:null,lastPoint:center,branchDirection:direction,ports:{}};
    const removed = new Map();
    for (const [i,ref] of corner.entries()) {
      const route = routes.get(ref.routeId), index = route.segments.findIndex(s => s.id === ref.segmentId);
      const node = createRouteNode(id+'/trim/'+i,...plane.map(k => faces[i][k]));
      if (!removed.has(route.id)) removed.set(route.id,new Set());
      removed.get(route.id).add(route.segments[index][ref.end]);
      trimSegmentEndpoint(route,index,node,ref.end);
      if (route === owner) tee.ports[roles[i]] = node.id;
      else {
        const port = {...node,id:id+'/face/'+i};
        owner.nodes.push(port);
        tee.ports[roles[i]] = port.id;
        relate(roles[i],{routeId:owner.id,nodeId:port.id},{routeId:route.id,nodeId:node.id});
      }
    }
    for (const [routeId,nodeIds] of removed) {
      const route = routes.get(routeId);
      route.nodes = route.nodes.filter(node => !nodeIds.has(node.id));
    }
    (owner.engineering ||= []).push(tee);
  }
  tee.payload = {...p,id,routeId:owner.id,...(host?{branchSchedule:branchRow.schedule}:{}),productionTee:{mode:host?'INTERIOR':'CORNER',
    sourceSpans:host?[{routeId:host.routeId,segmentId:host.segmentId}]:corner}};
  tee.geometryStatus='SPAN_MATCHED';
  tee.placement={mode:'production-tee',nominalLengthMm:p.length,installedLengthMm:length(faces[0],faces[1])};
  const after = [...routes.values()];
  const fit = teeCatalogueFit(after,[...connections,...links],{routeId:owner.id,id,fields:tee.payload});
  if (!fit.ok) throw Error('Tee weld fit needs review. ' + teeFitMessage(fit));
  const qualification=validateClassOccurrence(classQualificationContext(owner),'TEE',fittingClassValues(owner,tee));
  if(qualification.status==='FAIL')throw Error('Piping class blocks insertion. '+qualification.checks.filter(c=>c.status==='FAIL').map(c=>c.reason).join(' · '));
  const change = {kind:'tee',teeId:id,routeId:owner.id,newRouteId:branchRoute?.id||null,center,faces,branchEnd,
    catalogue:{id:p.catalogueRecordId,revision:p.revision,source:p.catalogueSource},trims,anchors,clearance,
    lines:after.map(route => ({routeId:route.id,line:routeLineNumber(route)||route.id})),
    links, qualification, fit:fit.rows.map(row => ({face:row.face,status:row.status,odMm:row.catalogueOdMm,wallMm:row.catalogueWallMm}))};
  if (command.expectedBranch && JSON.stringify(command.expectedBranch) !== JSON.stringify(change)) throw Error('Tee preview changed. Review the current fit before applying.');
  const warnings = ['Clearance covers straight pipe envelopes with known OD. Review fitting, support and insulation clearance.',
    ...(qualification.id&&qualification.status==='UNKNOWN'?['Tee operating or section qualification is incomplete for '+qualification.id+'.']:[]),
    ...(endFormsUnknown ? ['At least one existing pipe end form remains unspecified.'] : []),
    ...(clearance.unknownPipeEnvelopes ? [clearance.unknownPipeEnvelopes + ' pipe envelopes in the project have missing physical dimensions.'] : [])];
  return {kind:'network',routes:after,components:[],connections,branch:change,warnings};
}
