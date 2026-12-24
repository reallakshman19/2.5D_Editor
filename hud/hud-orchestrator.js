import {engineeringHudIntent} from '../js/ui/palette-activation.js';
import {pointOnConstructionPlane} from '../geometry/construction-plane.js';
import {engineeringModifyIntent} from '../js/ui/shared-palette-intents.js';
import {cadPointerNdc} from '../js/renderer/cad-entity-pick.js';
import {createPlacementPreview} from './catalogue-placement-preview.js';
import {segmentFrame} from '../core/engineering/pipe-attachments.js';
import {resolveElevationStack,selectInsertionCandidate,selectInsertionField} from './engineering-elevation-selection.js';
import {projectPointOnSegment3D} from '../core/engineering/segment-spatial-index.js';
import {createCommand,CommandTypes} from '../editor/command-types.js';
import {uid} from '../editor/route-engine-utils.js';
import { emit } from '../core/event-bus.js';
import { initialHudState, createHudTrace } from './hud-contract.js';
import { createHudStore } from './hud-state.js';
import { createHudOverlay } from './hud-overlay.js';
import { installHudKeyboard } from './hud-keyboard.js';
import { computePreviewPoint, getActiveRouteAnchor, commitLineDraft } from './hud-line-draw.js';
import { parseTypedPoint } from './hud-typed-point.js';
import { buildRepeatLineDraft, safeResolveLineDraftPreview, updateLineDraftField } from './hud-line-professional.js';
import { addPolylineAbsolutePoint, addPolylineSegment, closePolylineDraft, createPolylineDraft, finishPolylineDraftPayload, setPolylinePreviewPoint, undoPolylineSegment, updatePolylineDraftField } from './hud-polyline-professional.js';
import { addSplineAbsolutePoint, addSplinePoint, clearSplineDraft, createSplineDraft, finishSplineDraftPayload, setSplinePreviewPoint, undoSplinePoint, updateSplineDraftField } from './hud-spline-professional.js';
import { getInsertDefaults, resolveInsertContext, commitInsertDraft, buildInsertPayload, editInsertionField } from './hud-component-insert.js';
import { CadSnapController } from '../js/renderer/cad-snap-controller.js';
import { resolveRouteBreakPlacement } from './route-break-placement.js';
import {commitPreparedRiser,describeOffsetDraft} from './catalogue-riser.js';
import { commitPreparedLine, commitPreparedPolyline, commitPreparedBreak } from './prepared-route-actions.js';

const clone = (value) => (typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value)));
const emitHudTrace = (event, details = {}, ok = true) => emit('debug:trace', createHudTrace(event, details, ok));
const errMsg = (err) => String(err?.message || err);
function hasRealRouteAnchor(shellApi) {
  const route = shellApi?.getRouteEngine?.()?.getActiveRoute?.();
  const selected = shellApi?.getSelectedComponent?.();
  return route?.nodes?.length > 0 || Boolean(selected?.geometry?.origin || selected?.geometry?.ep2 || selected?.geometry?.ep1);
}
function buildInitialLineDraft(shellApi, prev = {}) {
  const axis = String(prev.axis || 'X').toUpperCase(),defaults=shellApi?.getRouteEngine?.()?.getProjectDefaults?.()||{};
  const routeId = shellApi?.getRouteEngine?.()?.getActiveRoute?.()?.id || prev.routeId || null;
  const anchorPoint = prev.anchorPoint || (hasRealRouteAnchor(shellApi) ? getActiveRouteAnchor(shellApi) : null);
  return safeResolveLineDraftPreview({
    axis, sign: prev.sign < 0 ? -1 : 1, lengthMm: Number(prev.lengthMm) > 0 ? Number(prev.lengthMm) : (defaults.lineLengthMm??1000),
    routeId, inputMode: prev.inputMode || 'Length', angleDeg: Number(prev.angleDeg) || 0, dx: Number(prev.dx) || 0,
    dy: Number(prev.dy) || 0, dz: Number(prev.dz) || 0, commandText: String(prev.commandText || ''), anchorPoint,
    cornerMode:prev.cornerMode||'manual',elbowSubtype:prev.elbowSubtype??defaults.elbowSubtype??'',elbowEndType:prev.elbowEndType??defaults.elbowEndType??'',elbowRecordId:prev.elbowRecordId??'',riseMm:prev.riseMm??'',lateralMm:prev.lateralMm??'',runMm:prev.runMm??'',offsetAngle:prev.offsetAngle??'90',offsetMode:prev.offsetMode??'relative',targetX:prev.targetX??'',targetY:prev.targetY??'',targetZ:prev.targetZ??'',offsetSummary:prev.offsetSummary??'',
    previewPoint: prev.previewPoint || null, size: prev.size || defaults.size || '', rating: prev.rating || defaults.rating || '', pipelineRef: prev.pipelineRef || '', startElevationMm:prev.startElevationMm??defaults.startElevationMm??0,
  });
}
const resolveInsertDefaults = (component, shellApi) => {
  const base = getInsertDefaults(component, shellApi);
  return resolveInsertContext(base, shellApi)?.insertContext || base;
};
function updateInsertContextField(state, field, value, shellApi) {
  const resolvedField=selectInsertionField(state.insertContext||{},field,value,shellApi);if(resolvedField)return resolvedField;
  return editInsertionField(state.insertContext||{},field,value,shellApi);
}

export function createHudOrchestrator({ container, shellApi, isCadActive = null, cadBridge = null }) {
  if (!container) throw new Error('HUD requires a container');
  if (!shellApi) throw new Error('HUD requires shellApi');
  let _cadBridge = cadBridge;
  let _isCadActive = typeof isCadActive === 'function' ? isCadActive : null;
  const snapController = new CadSnapController({ shellApi, renderer: shellApi.renderer });
  const store = createHudStore({ ...clone(initialHudState), visible: false, mode: 'idle', errors: [], lastLengthMm: null });
  const patchDraft = (draft) => store.patch({ draft, draftPoints: draft.points || [], currentPreviewPoint: draft.previewPoint || null, errors: draft.errors || [] });
  // The last drawn point fixes the depth of a side-view pick; before it, only an elevation is known.
  const pickReference=(basePt,state)=>Number.isFinite(basePt?.z)?basePt:pathOwner(state)?.level()??(Number(state.draft?.startElevationMm)||0);
  const pickPlane = (ev, z = 0) => {
    const ndc=cadPointerNdc(ev,shellApi.renderer,container);
    return ndc?shellApi.renderer?.pickPlane?.(ndc.x,ndc.y,z):null;
  };
  // A tool of its own can ask for points: it is told every change and makes what the points mean.
  const pathOwner=state=>state.mode==='planar-guide'&&state.pathOwner||null;
  const isPlanarMode=s=>['circle-draw','arc-draw','planar-guide'].includes(s.mode)&&!['LINE','POLYLINE'].includes(s.guideType);
  const guidePlaneFields=()=>({guidePlane:shellApi.renderer?.constructionPlaneForView?.()||'XY',guidePlaneOffset:'0'});
  const pickForState=(ev,state,z)=>{if(!isPlanarMode(state))return pickPlane(ev,z);const ndc=cadPointerNdc(ev,shellApi.renderer,container),offset=String(state.guidePlaneOffset??'').trim();return ndc&&offset?shellApi.renderer?.pickConstructionPlane?.(ndc.x,ndc.y,state.guidePlane,Number(offset)):null;};
  const snappedForState=(raw,snap,state)=>isPlanarMode(state)?(pointOnConstructionPlane(snap?.point,state.guidePlane,Number(state.guidePlaneOffset))?snap.point:raw):(snap?.point||raw);
  const snapOptions=(ev,state)=>({ndc:cadPointerNdc(ev,shellApi.renderer,container),bore:state.draft?.size??state.insertContext?.size,acceptPoint:isPlanarMode(state)?p=>pointOnConstructionPlane(p,state.guidePlane,Number(state.guidePlaneOffset)):undefined});
  const pickHit = (ev) => {
    const ndc=cadPointerNdc(ev,shellApi.renderer,container);
    return ndc?shellApi.renderer?.pick?.(ndc.x,ndc.y,{pixelTolerance:snapController.tolerancePx,includeGlbReference:false}):null;
  };
  const selectLater = (inserted, reason) => inserted && setTimeout(() => { try { shellApi.selectComponent?.(inserted, null, reason); } catch (_) {} }, 0);
  let guideCommit=null;
  const commitConic=async(state,type,points)=>{
    const engine=shellApi.getRouteEngine?.();
    if(!engine)throw Error('Open an engineering project to create a guide');
    const current=()=>store.getState().mode===state.mode&&store.getState().draftPoints===state.draftPoints&&store.getState().guideSides===state.guideSides&&store.getState().guidePlane===state.guidePlane&&store.getState().guidePlaneOffset===state.guidePlaneOffset&&shellApi.getRouteEngine?.()===engine&&!_isCadActive?.();
    if(guideCommit===state.draftPoints)return false;
    const ticket=state.draftPoints;guideCommit=ticket;
    const command=createCommand(CommandTypes.GUIDE_CREATE,{id:uid('guide'),guideType:type,points,options:{sides:state.guideSides,...(isPlanarMode(state)?{plane:state.guidePlane}:{})}},{source:'hud-'+type.toLowerCase()});
    try{if(engine.executeAsync){if(!await engine.executeAsync(command,{isCurrent:current}))return false;}
      else {if(!current())return false;engine.execute(command);}
      if(current())store.patch({draftPoints:[],currentPreviewPoint:null,errors:[]});
      emitHudTrace(type+'_COMMIT',{points,guideId:command.payload.id},true);return true;
    }finally{if(guideCommit===ticket)guideCommit=null;}
  };
  const ownPoint=(ev,state,point,snap)=>state.pathOwner.pick?.({point,snapped:Boolean(snap?.isObjectSnap),straight:ev.shiftKey,last:state.draftPoints?.at(-1)||null,ev,hit:()=>pickHit(ev)})??point;
  let pathBusy=false,pathEnds=false;
  const commitPath=async(state,points)=>{
    const engine=shellApi.getRouteEngine?.(),owner=state.pathOwner;if(!engine||pathBusy)return false;
    const current=()=>pathOwner(store.getState())===owner&&shellApi.getRouteEngine?.()===engine&&!_isCadActive?.();
    pathBusy=true;pathEnds=false;
    try{if(!await owner.commit(points,current)||!current())return false;store.patch({draftPoints:pathEnds?[]:owner.next(points),currentPreviewPoint:null,errors:[]});return true;}
    finally{pathBusy=false;}
  };
  const addPathPoint=async(state,point)=>{
    const points=[...(state.draftPoints||[]),point];if(points.length<state.pathOwner.points(points)){store.patch({draftPoints:points,currentPreviewPoint:point,errors:[]});return true;}
    try{return await commitPath(state,points);}catch(err){store.patch({errors:[errMsg(err)]});return false;}
  };
  /** Ends a row of points: an outline is closed, anything else just stops there. */
  const finishPath=async()=>{
    const state=store.getState(),owner=pathOwner(state);if(!owner)return false;const points=owner.finish?.(state.draftPoints||[]);if(points)try{return await commitPath(state,points);}catch(err){store.patch({errors:[errMsg(err)]});return false;}if(owner.finish)return false;if(pathBusy)pathEnds=true;else store.patch({draftPoints:[],currentPreviewPoint:null,errors:[]});return true;
  };
  const autoCollapseBm1 = () => {
    try { shellApi?.bm1Dashboard?.collapse?.(); } catch (_) {}
    try { if (typeof window !== 'undefined') window.__bm1Dashboard?.collapse?.(); } catch (_) {}
  };
  const activateLine = () => {
    autoCollapseBm1();
    const nextDraft = buildInitialLineDraft(shellApi, store.getState().draft || {});
    const awaitingAnchorClick = !nextDraft.anchorPoint;
    store.patch({ visible: true, mode: 'line-draw', draft: nextDraft, awaitingAnchorClick, errors: [], notice: null });
    emitHudTrace('LINE_MODE_OPEN', { axis: nextDraft.axis, routeId: nextDraft.routeId || null, awaitingAnchorClick });
  };
  const activatePolyline = () => {
    autoCollapseBm1();
    const routeId = shellApi?.getRouteEngine?.()?.getActiveRoute?.()?.id || null;
    const startPoint = hasRealRouteAnchor(shellApi) ? getActiveRouteAnchor(shellApi) : null;
    const draft = createPolylineDraft(startPoint, { routeId });
    store.patch({ visible: true, mode: 'polyline-draw', draft, draftPoints: draft.points, errors: [] });
    emitHudTrace('POLYLINE_MODE_OPEN', { routeId, hasStartPoint: Boolean(startPoint) });
  };
  const activateSpline = () => {
    autoCollapseBm1();
    const startPoint = hasRealRouteAnchor(shellApi) ? getActiveRouteAnchor(shellApi) : null;
    const draft = createSplineDraft(startPoint);
    store.patch({ visible: true, mode: 'spline-draw', draft, draftPoints: draft.points, errors: [] });
    emitHudTrace('SPLINE_MODE_OPEN', { hasStartPoint: Boolean(startPoint) });
  };
  const activateCircle = () => {
    autoCollapseBm1();
    store.patch({ visible: true, mode: 'circle-draw', guideType:'CIRCLE',...guidePlaneFields(),draft:null,draftPoints: [],currentPreviewPoint:null, errors: [] });
    emitHudTrace('CIRCLE_MODE_OPEN');
  };
  const activateArc = () => {
    autoCollapseBm1();
    store.patch({ visible: true, mode: 'arc-draw', guideType:'ARC',...guidePlaneFields(),draft:null,draftPoints: [],currentPreviewPoint:null, errors: [] });
    emitHudTrace('ARC_MODE_OPEN');
  };
  const activatePlanarGuide=(type,owner=null)=>{autoCollapseBm1();store.patch({visible:true,mode:'planar-guide',guideType:type,pathOwner:owner,...guidePlaneFields(),guideSides:'',draft:null,draftPoints:[],currentPreviewPoint:null,errors:[]});};
  let catalogueEpoch=0;
  const activateInsert = (component,record=null) => {
    const ticket=++catalogueEpoch;
    autoCollapseBm1();
    let ctx = resolveInsertDefaults(component, shellApi);
    if(record){const currentSize=ctx.size,attached=Boolean(ctx.segmentId);ctx={...ctx,subtype:record.subtype||'',size:attached&&currentSize?currentSize:record.size||currentSize,rating:attached&&ctx.rating?ctx.rating:record.rating||ctx.rating,schedule:attached&&ctx.schedule?ctx.schedule:record.schedule||ctx.schedule,endType:record.endType||'',facing:component==='TEE'?ctx.facing:record.facing||'',angle:record.angle??'',branchSize:record.branchSize||'',selectedCatalogueRecordId:record.id,manualFields:{}};ctx=resolveInsertContext(ctx,shellApi).insertContext;}
    // Explicit source selections were already loaded by the catalogue browser.
    if(shellApi.prepareCatalogue&&!record)Promise.resolve(shellApi.prepareCatalogue(component)).then(()=>{const state=store.getState();if(ticket!==catalogueEpoch||state.mode!=='insert-component'||state.insertContext?.component!==component||_isCadActive?.())return;const next=resolveInsertContext(state.insertContext,shellApi).insertContext;store.patch({insertContext:next,provenance:next.provenance});}).catch(error=>{const state=store.getState();if(ticket===catalogueEpoch&&state.mode==='insert-component'&&state.insertContext?.component===component)store.patch({insertContext:{...state.insertContext,warnings:[...(state.insertContext.warnings||[]),'Catalogue unavailable: '+error.message]}});});
    store.patch({ visible: true, mode: 'insert-component', insertContext: ctx, provenance: ctx.provenance || 'default', errors: [] });
    emitHudTrace('INSERT_MODE_OPEN', { component: ctx.component, point: ctx.point, provenance: ctx.provenance || 'default', matchKey: ctx.resolvedMatchKey || null }, true);
  };
  const activateModifyTool = (tool) => { store.patch({ visible: true, mode: 'modify-tool', activeTool: tool, modifyDraft: null, errors: [] }); emitHudTrace('MODIFY_TOOL_OPEN', { tool }); };
  const cancelHud = () => {
    catalogueEpoch++;
    shellApi.renderer?.clearSnapGlyph?.();
    const state = store.getState();
    if (['polyline-draw', 'spline-draw', 'circle-draw', 'arc-draw','planar-guide'].includes(state.mode)) { store.patch({ draftPoints: [], errors: [], mode: 'idle' }); emitHudTrace('DRAFT_CANCELLED'); }
    else if (state.mode === 'modify-tool') { store.patch({ modifyDraft: null, activeTool: null, mode: 'idle', errors: [] }); emitHudTrace('MODIFY_CANCELLED'); }
    store.patch({ mode: 'idle', activeTool:null, draft: null, insertContext: null, errors: [], visible: state.visible });
    if(state.mode==='external-edit')shellApi?.closeExternalEdit?.();
    if (!_isCadActive?.()) shellApi?.clearActiveToolUi?.();
    emitHudTrace('HUD_CANCEL', {}, true);
  };
  const setAxisFn = (axis) => {
    const state = store.getState();
    if (state.mode !== 'line-draw') return;
    const draft = updateLineDraftField(state.draft || {}, 'axis', axis);
    store.patch({ draft, axisLock: draft.axis, errors: draft.errors || [] });
  };
  const setSignFn = (sign) => {
    const state = store.getState();
    if (state.mode !== 'line-draw') return;
    const draft = updateLineDraftField(state.draft || {}, 'sign', sign < 0 ? -1 : 1);
    store.patch({ draft, errors: draft.errors || [] });
  };
  let lineTail=Promise.resolve(),lineGeneration=0;
  const commitCurrentLine = (traceName = 'LINE_COMMIT',riser=false) => {
    const generation=lineGeneration;
    const requested=store.getState();
    const run=async()=>{
    if(generation!==lineGeneration||store.getState().mode!=='line-draw'||_isCadActive?.())return;
    try {
      const state = store.getState();
      const engine=shellApi.getRouteEngine?.();
      const current=()=>generation===lineGeneration&&store.getState().mode==='line-draw'&&!_isCadActive?.()&&shellApi.getRouteEngine?.()===engine;
      const input={...requested,draft:{...requested.draft,routeId:state.draft?.routeId||requested.draft?.routeId,anchorPoint:state.draft?.anchorPoint||requested.draft?.anchorPoint}};
      const result = riser?await commitPreparedRiser(input,shellApi,current):engine?.executePrepared?await commitPreparedLine(input,shellApi,current):await commitLineDraft(input,shellApi);
      if(!result||!current())return;
      const latest=store.getState().draft||state.draft||{};
      const nextDraft = buildInitialLineDraft(shellApi, { ...latest, routeId: result.routeId, anchorPoint: result.anchorPoint, lengthMm: latest.lengthMm });
      nextDraft.previewPoint = result.previewPoint;
      store.patch({ visible: true, mode: 'line-draw', draft: nextDraft, lastLengthMm: result.lastLengthMm, errors: result.warnings||[] });
      emitHudTrace(traceName, { routeId: result.routeId, axis: nextDraft.axis, lengthMm: result.lastLengthMm }, true);
    } catch (err) { if(generation===lineGeneration)store.patch({ errors: [errMsg(err)] }); emitHudTrace(`${traceName}_FAIL`, { message: errMsg(err) }, false); }
    };
    lineTail=lineTail.then(run,run);
    return lineTail;
  };
  const commitVertical = (sign, traceName) => {
    const state = store.getState();
    const draft = updateLineDraftField(updateLineDraftField(state.draft||{},'axis','Z'),'sign',sign);
    draft.commandText='Z'+(sign<0?-1:1)*(Number(draft.lengthMm)||1000);
    draft.previewPoint = computePreviewPoint(draft.anchorPoint, 'Z', draft.lengthMm, sign);
    store.patch({ mode: 'line-draw', visible: true, draft, errors: [] });
    commitCurrentLine(traceName);
  };
  const commitAuto = async (method, source, traceName, reason) => {
    try { const inserted = await shellApi[method]?.({ source });if(!inserted)return; selectLater(inserted, reason); store.patch({ errors: [] }); emitHudTrace(traceName, { insertedId: inserted?.id || null }, true); }
    catch (err) { store.patch({ visible: true, errors: [errMsg(err)] }); emitHudTrace(`${traceName}_FAIL`, { message: errMsg(err) }, false); }
  };

  const overlay = createHudOverlay(container, {
    open: () => (_isCadActive?.() && _cadBridge ? _cadBridge.sync({ forceOpen: true }) : store.patch({ visible: true, errors: [] })),
    hide: () => (_isCadActive?.() && _cadBridge ? _cadBridge.sync({ forceHide: true }) : (cancelHud(),store.patch({visible:false}))),
    activateLine, activatePolyline, activateSpline, activateCircle, activateArc, activateInsert, activateModifyTool,
    activateConstruction:()=>activatePlanarGuide(store.getState().mode==='line-draw'?'LINE':'POLYLINE'),
    finishConstruction:async()=>{const state=store.getState();if(state.mode!=='planar-guide'||state.guideType!=='POLYLINE')return;try{await commitConic(state,'POLYLINE',state.draftPoints);}catch(e){store.patch({errors:[errMsg(e)]});}},
    cancel: () => (_isCadActive?.() && _cadBridge ? _cadBridge.handleCancel() : cancelHud()),
    setAxis: setAxisFn, setSign: setSignFn,
    isRouteAxisActive: () => store.getState().mode === 'line-draw' || store.getState().mode === 'polyline-draw' || store.getState().mode === 'spline-draw',
    cadAction: (action) => _cadBridge?.handleAction?.(action),
    updateField: (field, value) => {
      const state = store.getState();
      if (state.mode === 'cad-tool' && _cadBridge) {
        _cadBridge.updateField(field, value);
        return;
      }
      if(isPlanarMode(state)&&['guidePlane','guidePlaneOffset'].includes(field)){store.patch({[field]:value,draftPoints:[],currentPreviewPoint:null,errors:[]});return;}
      if (state.mode === 'line-draw') {
        const draft = updateLineDraftField(state.draft || {}, field, value);
        if(['riseMm','lateralMm','runMm','offsetAngle','offsetMode','targetX','targetY','targetZ'].includes(field)){const e=shellApi.getRouteEngine?.(),route=e?.getRoutes().find(r=>r.id===(draft.routeId||e.getActiveRoute()?.id));draft.offsetSummary=describeOffsetDraft(route,draft);}
        store.patch({ draft, axisLock: draft.axis, errors: draft.errors || [] });
      } else if(state.mode==='planar-guide'&&field==='guideSides'){store.patch({guideSides:value,errors:[]});}
      else if (state.mode === 'polyline-draw') patchDraft(updatePolylineDraftField(state.draft || {}, field, value));
      else if (state.mode === 'spline-draw') patchDraft(updateSplineDraftField(state.draft || {}, field, value));
      else if (state.mode === 'insert-component') {
        const insertContext = updateInsertContextField(state, field, value, shellApi);
        store.patch({ insertContext, provenance: insertContext.provenance || 'manual', errors: [] });
      } else if (state.mode === 'modify-tool') {
        store.patch({ modifyDraft: { ...(state.modifyDraft || {}), [field]: value }, errors: [] });
      }
    },
    commitModify: async () => {
      const state = store.getState();
      if (state.mode !== 'modify-tool') return;
      const sel = shellApi.getSelectedComponent?.();
      const engine = shellApi.getRouteEngine?.();
      if (!sel || !engine) { store.patch({ errors: ['Select a component first'] }); return; }
      const attrs = sel.attributes || {};
      const routeId = sel.metadata?.routeId || attrs.ROUTE_ID;
      const segmentId = sel.metadata?.segmentId || attrs.SEGMENT_ID;
      const nodeId = sel.metadata?.source?.nodeId;
      const current=()=>shellApi.getRouteEngine?.()===engine&&!_isCadActive?.()&&store.getState().mode==='modify-tool'&&store.getState().activeTool===state.activeTool&&shellApi.getSelectedComponent?.()?.id===sel.id;
      const run=command=>engine.executeAsync?engine.executeAsync(command,{isCurrent:current}):engine.execute(command);
      try{if (state.activeTool === 'ROTATE' && routeId) {
        const result=await run(createCommand(CommandTypes.ROUTE_ROTATE,{routeId,pivot:sel.geometry?.origin,angle:Number(state.modifyDraft?.angle)||90,axis:state.modifyDraft?.around||'Z'},{source:'hud-rotate'}));if(!result)return;
        store.patch({ activeTool: null, modifyDraft: null, mode: 'idle', errors: [] });
      } else if (state.activeTool === 'DELETE') {
        if (routeId) {
          const command=attrs.ENGINEERING_ATTACHMENT_ID?createCommand(CommandTypes.DELETE_PIPE_ATTACHMENT,{routeId,id:attrs.ENGINEERING_ATTACHMENT_ID},{source:'hud-delete'}):createCommand(CommandTypes.ROUTE_DELETE,segmentId?{routeId,segmentId}:nodeId?{routeId,nodeId}:{routeId},{source:'hud-delete'});
          if(!await run(command))return;
          shellApi.selectComponent?.(null, null, 'hud-delete');
        } else if (shellApi.deleteSelectedRouteComponent) {
          shellApi.deleteSelectedRouteComponent();
        }
        store.patch({ activeTool: null, modifyDraft: null, mode: 'idle', errors: [] });
      }}catch(err){if(current())store.patch({errors:[String(err?.message||err)]});}
    },
    commitLine: () => { if (store.getState().mode === 'line-draw') commitCurrentLine(); },
    commitRiser: () => {if(store.getState().mode==='line-draw')commitCurrentLine('RISER_RUN_COMMIT',true);},
    repeatLine: () => {
      const state = store.getState();
      if (state.mode !== 'line-draw') return;
      try { const draft = buildRepeatLineDraft(state.draft || {}, state.lastLengthMm || state.draft?.lengthMm || 1000); store.patch({ draft, axisLock: draft.axis, errors: draft.errors || [] }); overlay.root.querySelector('[data-action="commit-line"]')?.click(); }
      catch (err) { store.patch({ errors: [errMsg(err)] }); emitHudTrace('LINE_REPEAT_FAIL', { message: errMsg(err) }, false); }
    },
    addPolylineSegment: () => {
      const state = store.getState(); if (state.mode !== 'polyline-draw') return;
      const draft = addPolylineSegment(state.draft || {}); patchDraft(draft);
      if (!(draft.errors || []).length) emitHudTrace('POLYLINE_SEGMENT_ADDED', { points: draft.points?.length || 0, segments: draft.segments?.length || 0 }, true);
    },
    undoPolylineSegment: () => { const state = store.getState(); if (state.mode !== 'polyline-draw') return; const draft = undoPolylineSegment(state.draft || {}); patchDraft(draft); emitHudTrace('POLYLINE_UNDO', { points: draft.points?.length || 0, segments: draft.segments?.length || 0 }, true); },
    closePolyline: () => { const state = store.getState(); if (state.mode !== 'polyline-draw') return; const draft = closePolylineDraft(state.draft || {}); patchDraft(draft); if (!(draft.errors || []).length) emitHudTrace('POLYLINE_CLOSE', { points: draft.points?.length || 0, segments: draft.segments?.length || 0 }, true); },
    finishPolyline: async () => {
      const state = store.getState(); if (state.mode !== 'polyline-draw') return;
      const payload = finishPolylineDraftPayload(state.draft || {});
      if (!payload.ok) { store.patch({ errors: payload.errors || [] }); emitHudTrace('POLYLINE_COMMIT_FAIL', { errors: payload.errors || [] }, false); return; }
      try {
        const engine=shellApi.getRouteEngine?.(),generation=lineGeneration;
        const current=()=>generation===lineGeneration&&store.getState().mode==='polyline-draw'&&store.getState().draft===state.draft&&!_isCadActive?.()&&shellApi.getRouteEngine?.()===engine;
        if(engine?.executePrepared){if(!await commitPreparedPolyline(engine,payload,current))return;}
        else engine.createPolyline(payload.points,{routeId:payload.routeId||undefined,pipelineRef:payload.pipelineRef||undefined},{source:'hud-polyline'});
        if(generation!==lineGeneration)return;
        store.patch({ mode: 'idle', draft: null, draftPoints: [], currentPreviewPoint: null, errors: [] });
        emitHudTrace('POLYLINE_COMMIT', { points: payload.points.length, segments: payload.segments.length }, true);
      } catch (err) { store.patch({ errors: [errMsg(err)] }); emitHudTrace('POLYLINE_COMMIT_FAIL', { message: errMsg(err) }, false); }
    },
    addSplinePoint: () => { const state = store.getState(); if (state.mode !== 'spline-draw') return; const draft = addSplinePoint(state.draft || {}); patchDraft(draft); if (!(draft.errors || []).length) emitHudTrace('SPLINE_POINT_ADDED', { points: draft.points?.length || 0 }, true); },
    undoSplinePoint: () => { const state = store.getState(); if (state.mode !== 'spline-draw') return; const draft = undoSplinePoint(state.draft || {}); patchDraft(draft); emitHudTrace('SPLINE_UNDO', { points: draft.points?.length || 0 }, true); },
    clearSpline: () => { const state = store.getState(); if (state.mode !== 'spline-draw') return; const draft = clearSplineDraft(state.draft || {}); store.patch({ draft, draftPoints: [], currentPreviewPoint: null, errors: [] }); emitHudTrace('SPLINE_CLEAR', {}, true); },
    finishSpline: async () => {
      const state = store.getState(); if (state.mode !== 'spline-draw') return;
      const payload = finishSplineDraftPayload(state.draft || {});
      if (!payload.ok) { store.patch({ errors: payload.errors || [] }); emitHudTrace('SPLINE_COMMIT_FAIL', { errors: payload.errors || [] }, false); return; }
      try {
        const engine=shellApi.getRouteEngine?.(),meta={source:'hud-spline',pipelineRef:payload.pipelineRef||undefined};
        if(engine.executeAsync){if(!await engine.executeAsync(createCommand(CommandTypes.GUIDE_CREATE,{id:uid('guide'),points:payload.points,guideType:payload.guideType},meta),{isCurrent:()=>store.getState().mode==='spline-draw'&&store.getState().draft===state.draft&&shellApi.getRouteEngine?.()===engine&&!_isCadActive?.()}))return;}
        else engine.createGuide(payload.points,payload.guideType,meta);
        store.patch({ mode: 'idle', draft: null, draftPoints: [], currentPreviewPoint: null, errors: [] });
        emitHudTrace('SPLINE_COMMIT', { points: payload.points.length, guideType: payload.guideType }, true);
      } catch (err) { store.patch({ errors: [errMsg(err)] }); emitHudTrace('SPLINE_COMMIT_FAIL', { message: errMsg(err) }, false); }
    },
    commitRise: () => commitVertical(1, 'LINE_RISE_COMMIT'), commitDrop: () => commitVertical(-1, 'LINE_DROP_COMMIT'),
    commitInsert: async () => {
      const state = store.getState(); if (state.mode !== 'insert-component') return;
      try {
        let payload,inserted;
        const engine=shellApi.getRouteEngine?.(),ctx=state.insertContext;
        if(ctx?.segmentId&&engine?.executePrepared&&['VALVE','FLANGE','TEE','REDUCER','SUPPORT'].includes(ctx.component)){
          payload={...buildInsertPayload(ctx,shellApi),id:uid('attached')};
          const current=()=>store.getState().insertContext===ctx&&store.getState().mode==='insert-component'&&shellApi.getRouteEngine?.()===engine&&!_isCadActive?.();
          const route=await engine.executePrepared([createCommand(CommandTypes.INSERT_PIPE_ATTACHMENT,payload,{source:'hud-insert'})],{isCurrent:current});
          if(!route)return;
          inserted=engine.getDerivedComponents().find(c=>c.id===payload.id);
          if(inserted?.metadata?.warnings?.length) shellApi.setViewerStatus?.(inserted.metadata.warnings.join('; '),'active');
        }else if(engine?.executeAsync){
          payload={...buildInsertPayload(ctx,shellApi),id:uid('inline')};
          const current=()=>store.getState().insertContext===ctx&&store.getState().mode==='insert-component'&&shellApi.getRouteEngine?.()===engine&&!_isCadActive?.();
          if(!await engine.executeAsync(createCommand(CommandTypes.INSERT_COMPONENT,payload,{source:'hud-insert'}),{isCurrent:current}))return;
          inserted=engine.getInlineComponents().find(c=>c.id===payload.id);
        }else ({payload,inserted}=await commitInsertDraft(ctx,shellApi));
        selectLater(inserted, 'hud-insert');
        const nextCtx = resolveInsertDefaults(payload.component, shellApi);
        store.patch({ visible: true, mode: 'insert-component', insertContext: nextCtx, provenance: payload.provenance || 'manual', errors: [] });
        emitHudTrace('INSERT_COMMIT', { component: payload.component, subtype: payload.subtype, size: payload.size, rating: payload.rating, provenance: payload.provenance || 'manual', length: payload.length || '', weight: payload.weight || '' }, true);
      } catch (err) { store.patch({ errors: [errMsg(err)] }); emitHudTrace('INSERT_COMMIT_FAIL', { message: errMsg(err) }, false); }
    },
    commitAutoBend: () => commitAuto('autoBendRoute', 'hud-auto-bend', 'AUTO_BEND_COMMIT', 'hud-auto-bend'),
    commitAutoTee: () => commitAuto('autoTeeRoute', 'hud-auto-tee', 'AUTO_TEE_COMMIT', 'hud-auto-tee'),
  });

  const placement=createPlacementPreview({store,shellApi,isCadActive:()=>_isCadActive?.()});
  let priorMode=store.getState().mode,priorPalette=null,priorOwner=null;
  const unsubscribeRender = store.subscribe((state) => {
    const leavingExternal=priorMode==='external-edit'&&state.mode!=='external-edit';
    if(state.mode!==priorMode){lineGeneration++;priorMode=state.mode;}
    const owner=pathOwner(state);if(owner!==priorOwner){priorOwner?.closed();priorOwner=owner;}owner?.update(state);
    if(leavingExternal)shellApi?.closeExternalEdit?.();
    if(!_isCadActive?.()){
      const active=engineeringHudIntent(state);
      if(active!==priorPalette){priorPalette=active;shellApi?.setActiveToolUi?.(active);}
    }else priorPalette=null;
    overlay.render(state);placement.update();
  });
  overlay.render(store.getState());
  const offKeyboard = installHudKeyboard(overlay.root, {
    isCadActive: () => Boolean(_isCadActive?.() || store.getState().mode === 'cad-tool'),
    line: activateLine, insert: activateInsert, axis: setAxisFn, sign: setSignFn,
    cancel: () => (_isCadActive?.() && _cadBridge ? _cadBridge.handleCancel() : cancelHud()),
    commit: () => {
      const state = store.getState();
      if (state.mode === 'line-draw') overlay.root.querySelector('[data-action="commit-line"]')?.click();
      else if (state.mode === 'insert-component') overlay.root.querySelector('[data-action="commit-insert"]')?.click();
    },
    autoBend: () => commitAuto('autoBendRoute', 'hud-kb-auto-bend', 'AUTO_BEND_COMMIT', 'hud-kb-auto-bend'),
    autoTee: () => commitAuto('autoTeeRoute', 'hud-kb-auto-tee', 'AUTO_TEE_COMMIT', 'hud-kb-auto-tee'),
  });

  let breakEpoch=0;
  const onPointerClick = async (ev) => {
    const clickEpoch=++breakEpoch;
    if (ev.target?.closest?.('.hud-overlay')) return;
    const state = store.getState();
    if (!state.visible || state.mode === 'cad-tool' || _isCadActive?.()) return;
    const basePt = state.draft?.anchorPoint || (state.draftPoints?.length ? state.draftPoints[state.draftPoints.length - 1] : null);
    const rawPt = pickForState(ev,state,pickReference(basePt,state));
    const snapResult = snapController.resolveSnap(rawPt, basePt,snapOptions(ev,state));
    const worldPt = snappedForState(rawPt,snapResult,state);
    if(pathOwner(state)){const at=ownPoint(ev,state,worldPt,snapResult);if(at){shellApi.renderer?.clearSnapGlyph?.();await addPathPoint(state,at);return;}}
    if(isPlanarMode(state)&&!worldPt){store.patch({errors:['No intersection with selected construction plane; choose another plane/view or use exact XYZ guide creation.']});return;}
    shellApi.renderer?.clearSnapGlyph?.();
    if (state.mode === 'line-draw') {
      if (!worldPt) return;
      if (state.awaitingAnchorClick || !state.draft?.anchorPoint) {
        const draft = safeResolveLineDraftPreview({ ...(state.draft || {}), anchorPoint: worldPt });
        store.patch({ draft, awaitingAnchorClick: false, errors: draft.errors || [], notice: null });
        emitHudTrace('LINE_ANCHOR_SET', { point: worldPt, snapMode: snapResult?.mode });
        return;
      }
      const anchor = state.draft.anchorPoint;
      const dx = worldPt.x - anchor.x, dy = worldPt.y - anchor.y, dz = worldPt.z - anchor.z;
      if (Math.hypot(dx, dy, dz) > 1) {
        const cmd = `${Math.round(worldPt.x * 100) / 100},${Math.round(worldPt.y * 100) / 100},${Math.round(worldPt.z * 100) / 100}`;
        store.patch({ draft: { ...(state.draft || {}), commandText: cmd, anchorPoint: anchor } });
        commitCurrentLine('LINE_COMMIT');
      }
      return;
    }
    if (state.mode === 'insert-component') {
      if(worldPt){
        const hit=pickHit(ev)?.comp,routeId=hit?.attributes?.ROUTE_ID,segmentId=hit?.attributes?.SEGMENT_ID;
        const route=shellApi.getRouteEngine?.()?.getRoutes?.().find(r=>r.id===routeId);
        const f=route&&segmentFrame(route,segmentId);
        let ctx={...(state.insertContext||{}),point:worldPt,routeId:null,segmentId:null,stationMm:null,pipeLength:null,candidates:[],selectedCandidate:null};
        let preferred=null;
        if(f){
          const vertical=Math.hypot(f.axis.x,f.axis.y)<1e-6;
          const p=vertical?{station:f.length/2}:projectPointOnSegment3D(worldPt,f.a,f.b);
          preferred={routeId,segmentId,station:p.station,elevationMin:Math.min(f.a.z,f.b.z),elevationMax:Math.max(f.a.z,f.b.z),elevationAmbiguous:vertical};
        }
        const stack=await resolveElevationStack(shellApi,worldPt,preferred);
        if(clickEpoch!==breakEpoch||store.getState().insertContext!==state.insertContext||store.getState().mode!=='insert-component'||_isCadActive?.())return;
        ctx.candidates=stack.candidates;ctx.candidateTotal=stack.total;
        const target=preferred||stack.candidates[0];
        if(target)ctx=selectInsertionCandidate(ctx,target,shellApi);
        if(stack.total>1)ctx.warnings=[...(ctx.warnings||[]),'Multiple pipe elevations at this plan location; verify target'];
        store.patch({insertContext:ctx});emitHudTrace('INSERT_POINT_SET',{point:ctx.point,segmentId:ctx.segmentId});
      }return;
    }
    if (state.mode === 'polyline-draw') { if (worldPt) { const draft = addPolylineAbsolutePoint(state.draft || {}, worldPt); patchDraft(draft); emitHudTrace('POLYLINE_POINT_ADDED', { points: draft.points?.length || 0, segments: draft.segments?.length || 0 }, !(draft.errors || []).length); } return; }
    if (state.mode === 'spline-draw') { if (worldPt) { const draft = addSplineAbsolutePoint(state.draft || {}, worldPt); patchDraft(draft); emitHudTrace('SPLINE_POINT_ADDED', { points: draft.points?.length || 0 }, !(draft.errors || []).length); } return; }
    if(state.mode==='planar-guide'){
      if(!worldPt)return;
      const pts=[...(state.draftPoints||[]),worldPt],type=state.guideType;
      if(type==='POLYLINE'||pts.length<(type==='ELLIPSE'?3:2)){store.patch({draftPoints:pts,currentPreviewPoint:worldPt,errors:[]});return;}
      try{await commitConic(state,type,pts);}catch(err){store.patch({errors:[errMsg(err)]});}return;
    }
    if (state.mode === 'circle-draw') {
      if (!worldPt) return;
      const pts = [...(state.draftPoints || []), worldPt];
      if (pts.length === 1) { store.patch({ draftPoints: pts, currentPreviewPoint: worldPt }); emitHudTrace('CIRCLE_CENTER_SET', { center: worldPt }); return; }
      try {await commitConic(state,'CIRCLE',pts);}catch(err){store.patch({errors:[errMsg(err)]});}
      return;
    }
    if (state.mode === 'arc-draw') {
      if (!worldPt) return;
      const pts = [...(state.draftPoints || []), worldPt];
      if (pts.length === 1) { store.patch({ draftPoints: pts, currentPreviewPoint: worldPt }); emitHudTrace('ARC_CENTER_SET', { center: worldPt }); return; }
      if (pts.length === 2) { store.patch({ draftPoints: pts, currentPreviewPoint: worldPt }); emitHudTrace('ARC_EP1_SET', { ep1: worldPt }); return; }
      try {await commitConic(state,'ARC',pts);}catch(err){store.patch({errors:[errMsg(err)]});}
      return;
    }
    if (state.mode !== 'modify-tool' || !state.activeTool) return;
    const hit = pickHit(ev); if (!hit?.comp) return;
    const engine = shellApi.getRouteEngine?.(); if (!engine) return;
    const base=engine.getState().model,intent=engineeringModifyIntent(state.activeTool,base,hit.comp);
    const current=()=>clickEpoch===breakEpoch&&store.getState().mode===state.mode&&store.getState().activeTool===state.activeTool&&shellApi.getRouteEngine?.()===engine&&engine.getState().model===base&&!_isCadActive?.();
    if(intent.kind==='shared'){
      shellApi.selectComponent?.(hit.comp,null,'hud-source-owner');store.patch({activeTool:null,mode:'idle',modifyDraft:null});
      shellApi.openEngineeringGeometryEdit?.(hit.comp,intent.operation);return;
    }
    if(intent.kind!=='break'){store.patch({errors:[intent.kind==='unimplemented'?state.activeTool+' is not implemented for engineering geometry': 'Select the appropriate editable source for '+state.activeTool]});return;}
    try{
      const {routeId,segmentId}=intent,point=pickPlane(ev,hit.comp.geometry.origin)||hit.comp.geometry.origin;
      const placement=await resolveRouteBreakPlacement({shellApi,engine,routeId,segmentId,point});
      if(!current())return;
      if(!placement||placement.endpoint){store.patch({errors:[placement?'Selected point is already a pipe endpoint.':'Pipe changed; select the segment again.']});return;}
      if(engine.executePrepared){if(!await commitPreparedBreak(engine,routeId,segmentId,placement.point,current))return;}else engine.breakSegment(routeId,segmentId,placement.point,{source:'hud-break'});
      store.patch({activeTool:null,mode:'idle'});emitHudTrace('MODIFY_TOOL_APPLIED',{tool:state.activeTool,compId:hit.comp.id});
    }catch(err){if(current())store.patch({errors:[errMsg(err)]});}
  };
  const onDoubleClick = () => {
    const state = store.getState();
    if (!state.visible || state.mode === 'cad-tool' || _isCadActive?.()) return;
    if (state.mode === 'polyline-draw') overlay.root.querySelector('[data-action="poly-finish"]')?.click();
    else if (state.mode === 'spline-draw') overlay.root.querySelector('[data-action="spline-finish"]')?.click();
    else if (pathOwner(state)) void finishPath();
  };
  const onPointerMove = (ev) => {
    const state = store.getState();
    if (!state.visible || state.mode === 'cad-tool' || _isCadActive?.()) return;
    const basePt = state.draft?.anchorPoint || (state.draftPoints?.length ? state.draftPoints[state.draftPoints.length - 1] : null);
    const rawHit = pickForState(ev,state,pickReference(basePt,state));
    const snapResult = snapController.resolveSnap(rawHit, basePt,snapOptions(ev,state));
    let hit = snappedForState(rawHit,snapResult,state);if(pathOwner(state))hit=ownPoint(ev,state,hit,snapResult);
    if (snapResult?.isObjectSnap) shellApi.renderer?.setSnapGlyph?.(snapResult);
    else shellApi.renderer?.clearSnapGlyph?.();
    snapController.updateSnapbarUI(snapResult);

    if (state.mode === 'polyline-draw') { if (hit) patchDraft(setPolylinePreviewPoint(state.draft || {}, hit)); return; }
    if (state.mode === 'spline-draw') { if (hit) patchDraft(setSplinePreviewPoint(state.draft || {}, hit)); return; }
    if (state.mode === 'circle-draw' || state.mode === 'arc-draw' || state.mode==='planar-guide' || (state.mode === 'modify-tool' && state.modifyDraft)) { if (hit) store.patch({ currentPreviewPoint: hit }); return; }
    if (state.mode !== 'line-draw') return;
    const anchor = state.draft?.anchorPoint;
    if (anchor && hit) {
      const dx = hit.x - anchor.x, dy = hit.y - anchor.y, dz = hit.z - anchor.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 1) {
        const previewPt = { x: Math.round(hit.x * 100) / 100, y: Math.round(hit.y * 100) / 100, z: Math.round(hit.z * 100) / 100 };
        const draft = {
          ...(state.draft || {}),
          previewPoint: previewPt,
          lengthMm: Math.round(dist),
          dx: Math.round(dx * 100) / 100,
          dy: Math.round(dy * 100) / 100,
          dz: Math.round(dz * 100) / 100,
        };
        store.patch({ draft, currentPreviewPoint: previewPt });
        return;
      }
    }
    const rect = container.getBoundingClientRect(), axis = String(state.draft?.axis || 'X').toUpperCase();
    let sign = state.draft?.sign < 0 ? -1 : 1;
    if (axis === 'X') sign = ev.clientX >= rect.left + rect.width / 2 ? 1 : -1;
    if (axis === 'Y' || axis === 'Z') sign = ev.clientY <= rect.top + rect.height / 2 ? 1 : -1;
    if (sign !== state.draft?.sign) { const draft = updateLineDraftField(state.draft || {}, 'sign', sign); store.patch({ draft, errors: draft.errors || [] }); }
  };
  container.addEventListener('click', onPointerClick);
  container.addEventListener('dblclick', onDoubleClick);
  container.addEventListener('mousemove', onPointerMove);

  const routeEngine = shellApi.getRouteEngine?.();
  const offRoute = routeEngine?.subscribe?.(() => {
    const state = store.getState();
    if (state.mode === 'line-draw' && state.draft) {
      const anchorPoint = getActiveRouteAnchor(shellApi);
      const draft = { ...(state.draft || {}), routeId: routeEngine.getActiveRoute?.()?.id || state.draft.routeId || null, anchorPoint };
      draft.previewPoint = computePreviewPoint(anchorPoint, draft.axis, draft.lengthMm, draft.sign);
      store.patch({ draft });
    }
    if (state.mode === 'insert-component' && state.insertContext && !state.insertContext.segmentId) store.patch({ insertContext: { ...(state.insertContext || {}), point: getActiveRouteAnchor(shellApi) } });
    placement.update();
  }) || (() => {});

  // WT-01 SP-11: a typed x,y,z or @dx,dy,dz is the next Line point, the same as a click there.
  const submitTypedPoint = (text) => {
    const state = store.getState();
    if (pathOwner(state) && !_isCadActive?.()) {
      const typed = parseTypedPoint(text, state.draftPoints?.at(-1) || null, state.pathOwner.level());if (!typed || typed.error) return typed && { ok: false, error: typed.error };
      return addPathPoint(state, typed.point).then(ok => ({ ok, mode: 'path-point', point: typed.point, error: ok ? undefined : store.getState().errors?.[0] }));
    }
    if (state.mode !== 'line-draw' || _isCadActive?.()) return null;
    const anchor = state.awaitingAnchorClick ? null : state.draft?.anchorPoint || null;
    const parsed = parseTypedPoint(text, anchor, Number(state.draft?.startElevationMm) || 0);
    if (!parsed) return null;
    if (parsed.error) { store.patch({ errors: [parsed.error] }); return { ok: false, error: parsed.error }; }
    const p = parsed.point, label = [p.x, p.y, p.z].map((v) => Math.round(v * 100) / 100).join(', ');
    if (!anchor) {
      const draft = safeResolveLineDraftPreview({ ...(state.draft || {}), anchorPoint: p });
      store.patch({ draft, awaitingAnchorClick: false, errors: draft.errors || [], notice: `Point accepted: start (${label})` });
      emitHudTrace('LINE_ANCHOR_SET', { point: p, source: 'typed' });
      return { ok: true, mode: 'line-start', point: p };
    }
    if (Math.hypot(p.x - anchor.x, p.y - anchor.y, p.z - anchor.z) <= 1) { store.patch({ errors: ['Point is the current anchor; enter a different point'] }); return { ok: false, error: 'same point' }; }
    store.patch({ draft: { ...(state.draft || {}), commandText: `${p.x},${p.y},${p.z}`, anchorPoint: anchor }, notice: `Point accepted (${label})` });
    return commitCurrentLine('LINE_COMMIT_TYPED').then(() => ({ ok: true, mode: 'line-point', point: p }));
  };
  const api = {
    submitTypedPoint,finishPath,
    cancel: () => (_isCadActive?.() && _cadBridge ? _cadBridge.handleCancel() : cancelHud()),
    getState: () => store.getState(), showExternalEdit:tool=>store.patch({visible:true,mode:'external-edit',activeTool:tool,errors:[]}), showLineMode: activateLine, showPolylineMode: activatePolyline, showSplineMode: activateSpline,
    showCircleMode: activateCircle, showArcMode: activateArc,showRectangleMode:()=>activatePlanarGuide('RECTANGLE'),showPolygonMode:()=>activatePlanarGuide('POLYGON'),showEllipseMode:()=>activatePlanarGuide('ELLIPSE'),showPathMode:owner=>activatePlanarGuide('LINE',owner), activateModifyTool, showInsertMode: (component = 'VALVE',record=null) => activateInsert(component,record),
    getSnapController: () => snapController,
    setCadBridge: (bridge, cadCheckFn = null) => {
      _cadBridge = bridge || null;
      if (typeof cadCheckFn === 'function') _isCadActive = cadCheckFn;
    },
    setCadStatus: (cadPrompt = '', cadTool = null) => {
      const cur = store.getState();
      const clearingNonCad = !cadTool && cur.mode !== 'cad-tool';
      store.patch({
        cadPrompt: String(cadPrompt || ''),
        cadTool: cadTool || null,
        ...(clearingNonCad ? { mode: 'idle', visible: false, activeTool: null, modifyDraft: null, draft: null, insertContext: null, errors: [] } : {}),
      });
    },
    setCadToolState: (cadToolState, cadPrompt = '', opts = {}) => {
      const next = {
        mode: 'cad-tool',
        cadToolState,
        cadPrompt: String(cadPrompt ?? store.getState().cadPrompt ?? ''),
        cadTool: cadToolState?.tool || null,
        activeTool: null,
        modifyDraft: null,
        errors: opts.errors ?? [],
      };
      if (opts.visible !== undefined) next.visible = Boolean(opts.visible);
      store.patch(next);
    },
    destroy() {
      shellApi.renderer?.clearSnapGlyph?.();
      for (const fn of [offKeyboard, offRoute, unsubscribeRender]) { try { fn?.(); } catch (_) {} }
      try { container.removeEventListener('mousemove', onPointerMove); } catch (_) {}
      try { container.removeEventListener('click', onPointerClick); } catch (_) {}
      try { container.removeEventListener('dblclick', onDoubleClick); } catch (_) {}
      placement.dispose();overlay.destroy();
    },
  };
  if (typeof window !== 'undefined') window.__hudApi = api;
  return api;
}
