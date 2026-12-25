/**
 * js/tabs/viewer-route-ops.js
 *
 * Route/PCF editing helpers extracted from viewer-tab.js to stay within
 * module size limits while unifying Auto-Bend, Auto-Tee, and non-CAD Delete.
 */

import { emit as emitBus } from '../../core/event-bus.js';
import {resolveEngineeringEditOwner,standaloneSupportOwner} from '../../editor/engineering-edit-owner.js';
import { readStagedSjson } from '../../formats/sjson/staged-sjson-import.js';
import {isVisualRouteCorner,NO_ELBOW_TO_DELETE} from '../../core/engineering/visual-route-corner.js';
import {applyCatalogueClassRule} from '../../core/engineering/catalogue-class-rules.js';
import {nominalSizeLabel,nominalSizeToDn} from '../../core/engineering/nominal-size.js';
import {teeProblem} from '../../core/engineering/tee-fit.js';
import {findTeeJoint} from '../../editor/tee-joint.js';


export function getSelectedRouteRef(selectedComponent, routeEngine) {
  const attrs = selectedComponent?.attributes || {};
  return {
    routeId: selectedComponent?.metadata?.routeId || attrs.ROUTE_ID || routeEngine?.getActiveRoute?.()?.id || null,
    segmentId: selectedComponent?.metadata?.segmentId || attrs.SEGMENT_ID || null,
  };
}

function resolveAutoBendCandidate(routeEngine, selectedComponent) {
  if (!routeEngine) return null;
  const ref = getSelectedRouteRef(selectedComponent, routeEngine);
  const route = routeEngine.getRoutes?.().find((item) => item.id === ref.routeId) || routeEngine.getActiveRoute?.() || null;
  if (!route) return null;
  if (isVisualRouteCorner(selectedComponent)) {const node=selectedComponent.metadata?.source?.nodeId;return node?routeEngine.getAutoBendCandidate?.(route.id, node):null;}
  if (ref.segmentId) {
    const segIndex = (route.segments || []).findIndex((seg) => seg.id === ref.segmentId);
    const fromNodeId = segIndex >= 0 ? route.segments[segIndex].from : null;
    const toNodeId = segIndex >= 0 ? route.segments[segIndex].to : null;
    return routeEngine.getAutoBendCandidate?.(route.id, toNodeId)
      || routeEngine.getAutoBendCandidate?.(route.id, fromNodeId)
      || routeEngine.getAutoBendCandidate?.(route.id, null);
  }
  return routeEngine.getAutoBendCandidate?.(route.id, null);
}

/** The catalogue names a size by its number in mm. */
const metric = (size) => String(nominalSizeToDn(size) ?? size);
/**
 * The elbow to look for in the catalogue. The run, its piping class and the project decide. Where none of them names
 * a type, it is the one that the views show at a corner: long radius, with ends for welding.
 */
export function elbowQuery(route, candidate, defaults = {}) {
  const own = candidate.prevSeg?.properties, spec = { ...route?.spec, ...own };
  const { fields } = applyCatalogueClassRule(route?.spec, { component: 'ELBOW', subtype: spec.elbowSubtype || defaults.elbowSubtype, endType: defaults.elbowEndType, size: spec.size || candidate.size || '', schedule: spec.schedule || '', rating: spec.rating || candidate.rating || '', angle: candidate.angle }, { ...route?.specOverrides, ...own });
  return { ...fields, subtype: fields.subtype || 'LR', endType: fields.endType || 'BW', size: metric(fields.size) };
}
/** The tee to look for: equal or reducing by its two sizes, with ends for welding where neither class nor project says otherwise. */
export function teeQuery(run, candidate, defaults = {}) {
  const own = (candidate.prevSeg || candidate.intersectedSegment)?.properties, spec = { ...run?.spec, ...own }, { subtype, runSize, branchSize } = candidate;
  const { fields } = applyCatalogueClassRule(run?.spec, { component: 'TEE', subtype, endType: defaults.teeEndType, size: runSize, branchSize, schedule: spec.schedule || '', rating: spec.rating || candidate.rating || '' }, { ...run?.specOverrides, ...own, subtype });
  return { ...fields, endType: fields.endType || 'BW', size: metric(fields.size), branchSize: metric(fields.branchSize) };
}

// A run starts without these, and 3D Edit has no field for them. The status line of Smart 2D cuts a long message, so the point comes first.
const needs = (what) => `it needs a ${what}, see Advanced engineering properties of a pipe in Smart 2D Model`;

/** Looks a fitting up in the catalogue; `missing` says why there is none. */
async function findFitting(resolver, query, what) {
  let unread = '';
  try { await resolver?.prepare?.(query.component); } catch(error) { unread = 'the catalogue is not available (' + error.message + ')'; }
  const result = resolver?.resolveComponent?.(query) || null;
  return { result, missing: result?.ok ? '' : !query.size ? needs('pipe size') : !query.schedule ? needs('schedule') : unread || 'the catalogue has no single ' + what };
}

/** `meta.source` is 'corner' for Place elbow. */
export async function autoBendRouteOp(ctx, meta = {}) {
  const { cad, routeEngine, selectedComponent, masterDbResolver, refreshScene, selectComponent, emit, setViewerStatus } = ctx;
  if (cad?.hasDocument?.()) return cad.activateModifyTool('AUTO_BEND', meta);
  if (!routeEngine) throw new Error('Route engine not initialized');
  const candidate = resolveAutoBendCandidate(routeEngine, selectedComponent);
  if (!candidate) {setViewerStatus?.('AUTO BEND: Open/create a 2D drawing or select a route bend candidate first','idle');return null;}
  const route = routeEngine.getRoutes?.().find((item) => item.id === candidate.routeId) || routeEngine.getActiveRoute?.() || null;
  const query = elbowQuery(route, candidate, routeEngine.getProjectDefaults?.());
  const corner = meta.source === 'corner';
  const elbow = `${Math.round(query.angle * 10) / 10}° elbow (${query.subtype}, ${query.endType}) for ${nominalSizeLabel(query.size)}, schedule ${query.schedule}`;
  const { result, missing } = await findFitting(masterDbResolver, query, elbow);
  // The views show the bend at a corner anyway. An elbow without dimensions would add nothing to it.
  if (missing && corner) { setViewerStatus('No elbow yet: ' + missing, 'active'); return null; }
  const payload = {
    routeId: candidate.routeId, nodeId: candidate.nodeId,
    resolved: result?.resolved || {}, provenance: result?.source || 'manual', matchKey: result?.matchKey || '',
  };
  const command={type:'AUTO_BEND',payload,meta:{source:meta.source||'viewer-auto-bend'}};
  let list;
  if(routeEngine.executeAsync){if(!await routeEngine.executeAsync(command))return null;list=routeEngine.getInlineComponents();}
  else{list=routeEngine.autoBend(payload,command.meta);refreshScene('auto-bend',{sourceName:'viewer-auto-bend',sourceType:'route'});}
  const inserted = Array.isArray(list) ? list.find((item) => item.id === `route:${candidate.routeId}:auto-bend:${candidate.nodeId}`) : null;
  const warnings=routeEngine.getState?.().diagnostics?.networkWarnings||[];
  if(!inserted&&warnings.length){setViewerStatus((corner?'No elbow yet: ':'')+warnings.join('; '),'active');return null;}
  if (inserted) selectComponent(inserted, null, 'auto-bend');
  emit('debug:trace', { scope: 'viewer', event: 'AUTO_BEND', ok: true, timestamp: Date.now(), details: { candidate, result } });
  setViewerStatus(missing ? 'Elbow placed without dimensions: ' + missing : 'Placed a ' + elbow, missing ? 'active' : 'ok');
  return inserted;
}

export async function autoTeeRouteOp(ctx, meta = {}) {
  const { cad, routeEngine, selectedComponent, masterDbResolver, refreshScene, selectComponent, emit, setViewerStatus } = ctx;
  if (cad?.hasDocument?.()) return cad.activateModifyTool('AUTO_TEE', meta);
  if (!routeEngine) throw new Error('Route engine not initialized');
  if (selectedComponent?.type === 'STEEL-MEMBER') { setViewerStatus?.('Auto Tee joins pipes. Steel members meet without a tee.','active'); return null; }
  const attrs = selectedComponent?.attributes || {}, picked = selectedComponent?.metadata?.routeId || attrs.ROUTE_ID;
  const routes = routeEngine.getRoutes?.() || [], place = findTeeJoint(routes, { ...getSelectedRouteRef(selectedComponent, routeEngine), anywhere: !picked });
  if (!place) { setViewerStatus?.('AUTO TEE: ' + (picked ? 'no branch without a tee meets this run. A branch ends on a run that goes straight on.' : 'Open/create a 2D drawing, or let the end of one pipe run lie on another run'), 'idle'); return null; }
  const { problem, ...candidate } = place, none = (why) => { setViewerStatus('No tee yet: ' + why, 'active'); return null; };
  if (problem) return none(problem);
  const query = teeQuery(routes.find((item) => item.id === candidate.routeId), candidate, routeEngine.getProjectDefaults?.()), equal = query.subtype === 'EQUAL';
  const tee = `${equal ? 'equal' : 'reducing'} tee (${query.endType}) for ${nominalSizeLabel(query.size)}${equal ? '' : ' x ' + nominalSizeLabel(query.branchSize)}, schedule ${query.schedule}`;
  const { result, missing } = await findFitting(masterDbResolver, query, tee);
  if (missing) return none(missing);
  // Some small tees come with one length for the run and the branch, and a few sizes without any.
  const { resolved } = result, run = Number(resolved.runCenterToEnd), branch = Number(resolved.branchCenterToEnd) || run;
  if (!(run > 0)) return none('the catalogue has no lengths for the ' + tee);
  const tight = teeProblem(routes, candidate, { run, branch });
  if (tight) return none(tight);
  const payload = { routeId: candidate.routeId, nodeId: candidate.nodeId, candidate, resolved, provenance: result.source, matchKey: result.matchKey };
  const command={type:'AUTO_TEE',payload,meta:{source:meta.source||'viewer-auto-tee'}},before=new Set((routeEngine.getInlineComponents?.()||[]).map((item)=>item.id));
  let list;
  if(routeEngine.executeAsync){if(!await routeEngine.executeAsync(command))return null;list=routeEngine.getInlineComponents();}
  else{list=routeEngine.autoTee(payload,command.meta);refreshScene('auto-tee',{sourceName:'viewer-auto-tee',sourceType:'route'});}
  const inserted = (Array.isArray(list) ? list : []).find((item) => !before.has(item.id)) || null, warnings = routeEngine.getState?.().diagnostics?.networkWarnings || [];
  if (!inserted && warnings.length) return none(warnings.join('; '));
  if (inserted) selectComponent(inserted, null, 'auto-tee');
  emit('debug:trace', { scope: 'viewer', event: 'AUTO_TEE', ok: true, timestamp: Date.now(), details: { candidate, result } });
  setViewerStatus(`Placed ${equal ? 'an' : 'a'} ${tee}`, 'ok');
  return inserted;
}

export function deleteSelectedRouteComponentOp({ cad, routeEngine, selectedComponent, selectedComponentId, components, setComponents, selectComponent, setViewerStatus, refreshScene },{getSelection,openScope,isCurrent}={}) {
  if (cad?.hasDocument?.() || (!selectedComponent && !selectedComponentId)) return false;
  const model=routeEngine?.getState().model;
  if (isVisualRouteCorner(selectedComponent)&&!resolveEngineeringEditOwner(model,selectedComponent)) { setViewerStatus?.(NO_ELBOW_TO_DELETE,'active'); return true; }
  if(openScope&&resolveEngineeringEditOwner(model,selectedComponent)){
    const support=standaloneSupportOwner(model,selectedComponent);
    if(!support||getSelection().length!==1)return openScope(selectedComponent,'delete');
    routeEngine.executeNetwork({type:'deleteInlineOwner',ownerId:support.id,disposition:'retain-open-ends'},{isCurrent:()=>isCurrent(routeEngine)&&routeEngine.getState().model===model&&!cad.hasDocument()&&getSelection()[0]===support.id})
      .then(result=>{if(result)setViewerStatus('Support deleted · Undo available','ok');})
      .catch(error=>setViewerStatus(error.message,'error'));
    return true;
  }
  const attrs = selectedComponent?.attributes || {};
  const routeId = selectedComponent?.metadata?.routeId || attrs.ROUTE_ID || null;
  const segmentId = selectedComponent?.metadata?.segmentId || attrs.SEGMENT_ID || null;
  const nodeId = selectedComponent?.metadata?.source?.nodeId || null;
  const inlineId=selectedComponentId||selectedComponent?.id;
  if(inlineId&&routeEngine?.getInlineComponents?.().some(c=>c.id===inlineId)){
    const command={type:'DELETE_COMPONENT',payload:{id:inlineId},meta:{source:'delete-selected'}};
    const done=()=>{selectComponent?.(null,null,'delete-selected');setViewerStatus?.('Deleted selected engineering component','ok');};
    if(routeEngine.executeAsync)routeEngine.executeAsync(command).then(result=>{if(result)done();}).catch(e=>setViewerStatus?.(e.message,'error'));else{routeEngine.execute(command);done();}
    return true;
  }
  if (routeId && routeEngine?.getState().model.routes.some(route=>route.id===routeId)) {
    const command=attrs.ENGINEERING_ATTACHMENT_ID?{type:'DELETE_PIPE_ATTACHMENT',payload:{routeId,id:attrs.ENGINEERING_ATTACHMENT_ID},meta:{source:'delete-selected'}}:{
      type: 'ROUTE_DELETE',
      payload: segmentId ? { routeId, segmentId } : (nodeId ? { routeId, nodeId } : { routeId }),
      meta: { source: 'delete-selected' },
    };
    const complete=()=>{selectComponent?.(null,null,'delete-selected');setViewerStatus?.('Deleted selected route component','ok');};
    if(routeEngine.executeAsync){routeEngine.executeAsync(command).then(result=>{if(result)complete();}).catch(e=>setViewerStatus?.(e.message,'error'));}else{routeEngine.execute(command);complete();}
    return true;
  }
  const targetId = selectedComponentId || selectedComponent?.id;
  if (targetId && Array.isArray(components) && components.some((c) => c?.id === targetId)) {
    setComponents(components.filter((c) => c?.id !== targetId));
    selectComponent?.(null, null, 'delete-selected');
    refreshScene?.('delete-selected');
    setViewerStatus?.('Deleted selected component', 'ok');
    return true;
  }
  return false;
}

export async function openSjsonModelOp(textOrBytes, sourceName, shell, getSceneComponents, setViewerStatus, appLogger,current=()=>true) {
  const text = textOrBytes instanceof Blob ? await textOrBytes.text() : (typeof textOrBytes === 'string' ? textOrBytes : new TextDecoder('utf-8').decode(textOrBytes));
  if(!current())return [];
  const hydrated = readStagedSjson(text, sourceName);
  if (!await shell?.restoreThreeEditProject?.(hydrated, sourceName,current)||!current()) return [];
  emitBus('three-edit-project-restored', { sourceWarnings: hydrated.warnings || [], sourceName });
  setViewerStatus(`Loaded ${hydrated.inventory.count} source records · ${hydrated.inventory.branches} branches · ${hydrated.warnings.length} source warnings`, hydrated.warnings.length ? 'active' : 'ok');
  appLogger?.info('VIEWER_TAB_SJSON_IMPORT', { sourceName, ...hydrated.inventory });
  return getSceneComponents?.() || [];
}

export function handleNonCadDeleteKey(ev, isCad, deleteSelectedRouteComponent) {
  if (isCad || ev?.defaultPrevented || ev?.ctrlKey || ev?.metaKey || ev?.altKey) return;
  const tag = String(ev.target?.tagName || (typeof document !== 'undefined' ? document.activeElement?.tagName : '') || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || ev.target?.isContentEditable || ev.target?.closest?.('dialog[open]')) return;
  if (ev.key === 'Delete' || ev.key === 'Backspace') {
    if (deleteSelectedRouteComponent()) { ev.preventDefault?.(); ev.stopPropagation?.(); }
  }
}
