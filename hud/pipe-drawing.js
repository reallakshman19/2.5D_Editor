import {safeResolveLineDraftPreview, updateLineDraftField} from './hud-line-professional.js';
import {addPolylineAbsolutePoint, finishPolylineDraftPayload, setPolylinePreviewPoint} from './hud-polyline-professional.js';
import {commitPreparedPolyline, planPreparedPolyline} from './prepared-route-actions.js';
import {pipeOptions} from './hud-memory.js';

export function createPipeDrawing({
  container, shellApi, store, pipeSnaps, snapController, snapOptions, patchDraft,
  getGeneration, isCadActive, commitLine, trace,
}) {
  const pipeScope = (state, raw, anchor) => {
    const engine = shellApi.getRouteEngine?.(), generation = getGeneration();
    const current = () => generation === getGeneration() && store.getState().draft === state.draft && !isCadActive() && shellApi.getRouteEngine?.() === engine;
    return {raw, anchor, current,
      excludeRouteId: state.mode === 'line-draw' && !state.draft?.newLine ? state.draft?.routeId || engine?.getActiveRoute()?.id : undefined,
      linkExisting: !anchor ? (outlet, terminal) => void pipeSnaps.preview({current,
        build: () => ({routeId:terminal.ref.routeId, commands:[]}),
        ends:[{at:'end', ref:outlet.ref, source:terminal.ref}],
        applied: receipt => shellApi.setViewerStatus?.('Pipe connected · revision ' + receipt.revision, 'ok'),
      }) : null,
    };
  };

  function drawPipePoint(event, state, raw, anchor, port, precise) {
    const snap = port ? {mode: 'END', point: port.point} : precise ? {mode: 'AXIS', point: precise} : snapController.resolveSnap(raw, anchor, snapOptions(event, state));
    const point = snap?.point || raw;
    if (!point) return;
    if (port) shellApi.renderer?.setSnapGlyph?.(snap);
    else shellApi.renderer?.clearSnapGlyph?.();
    if (state.mode === 'polyline-draw') {
      const starting = !state.draftPoints?.length;
      const draft = addPolylineAbsolutePoint(state.draft || {}, point, {exact: Boolean(port || precise)});
      patchDraft(draft);
      trace('POLYLINE_POINT_ADDED', {points:draft.points?.length || 0, segments:draft.segments?.length || 0}, !(draft.errors || []).length);
      if (port && starting) pipeSnaps.remember(port);
      else if (port && !draft.errors?.length) void finishPolyline(port, state.draft);
      return;
    }
    if (state.awaitingAnchorClick || !anchor) {
      const draft = safeResolveLineDraftPreview({...state.draft, anchorPoint:point});
      store.patch({draft, awaitingAnchorClick:false, errors:draft.errors || [], notice:null});
      if (port) pipeSnaps.remember(port);
      trace('LINE_ANCHOR_SET', {point, snapMode:snap?.mode});
      return;
    }
    const distance = Math.hypot(point.x-anchor.x, point.y-anchor.y, point.z-anchor.z);
    const engine = shellApi.getRouteEngine?.(), limit = engine?.getProjectDefaults()?.connectionToleranceMm ?? 1;
    const active = port && !state.draft.newLine && engine?.getActiveRoute?.();
    const first = active?.nodes[0];
    const linkOnly = active && distance <= limit + 1e-6 ? 'end' :
      first && Math.hypot(first.x-point.x,first.y-point.y,first.z-point.z) <= limit + 1e-6 ? 'start' : null;
    if (distance > 1 || linkOnly) {
      const coordinate = value => port || precise ? value : Math.round(value * 100) / 100;
      const commandText = [point.x, point.y, point.z].map(coordinate).join(',');
      store.patch({draft:{...state.draft, commandText, anchorPoint:anchor}});
      void commitLine('LINE_COMMIT', false, port, linkOnly);
    }
  }

  const finishPolyline = async (target = null, restore = null) => {
    const state = store.getState();
    if (state.mode !== 'polyline-draw' || pipeSnaps.busy()) return;
    const payload = finishPolylineDraftPayload(state.draft || {});
    if (!payload.ok) { store.patch({ errors: payload.errors || [] }); trace('POLYLINE_COMMIT_FAIL', { errors: payload.errors || [] }, false); return; }
    const engine=shellApi.getRouteEngine?.(),generation=getGeneration();
    const current=()=>generation===getGeneration()&&store.getState().mode==='polyline-draw'&&store.getState().draft===state.draft&&!isCadActive()&&shellApi.getRouteEngine?.()===engine;
    const finish = () => {
      store.patch({ mode: 'idle', draft: null, draftPoints: [], currentPreviewPoint: null, errors: [], pipeConnection: null });
      trace('POLYLINE_COMMIT', { points: payload.points.length, segments: payload.segments.length }, true);
    };
    try {
      const start = pipeSnaps.startAt(payload.points[0]);
      const ends = [...(start ? [{at:'start', ref:start.ref}] : []), ...(target ? [{at:'end', ref:target.ref}] : [])];
      if (ends.length) return await pipeSnaps.preview({ends,current,
        build: () => planPreparedPolyline(payload,pipeOptions()),
        canceled: () => {if (restore && current()) patchDraft(restore);},
        applied: receipt => {finish();shellApi.setViewerStatus?.('Pipe run connected · revision ' + receipt.revision, 'ok');},
      });
      if(engine?.executePrepared){if(!await commitPreparedPolyline(engine,payload,current,pipeOptions()))return;}
      else engine.createPolyline(payload.points,{routeId:payload.routeId||undefined,pipelineRef:payload.pipelineRef||undefined},{source:'hud-polyline'});
      if(generation===getGeneration())finish();
    } catch (err) { if(current())store.patch({ errors: [err.message || String(err)] }); trace('POLYLINE_COMMIT_FAIL', { message: err.message || String(err) }, false); }
  };

  function moveLinePreview(ev, state, hit, exact) {
    const anchor = state.draft?.anchorPoint;
    if (anchor && hit) {
      const dx = hit.x - anchor.x, dy = hit.y - anchor.y, dz = hit.z - anchor.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 1) {
        const previewPt = exact ? hit : { x: Math.round(hit.x * 100) / 100, y: Math.round(hit.y * 100) / 100, z: Math.round(hit.z * 100) / 100 };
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
  }

  let pipeClick=Promise.resolve();
  function click(event, state, point, anchor) {
    if (pipeSnaps.busy()) return;
    pipeClick = pipeSnaps.click(event, pipeScope(state, point, anchor),
      (port, exact) => drawPipePoint(event, state, point, anchor, port, exact));
    return pipeClick;
  }

  function move(event, state, point, anchor) {
    pipeSnaps.move(event, pipeScope(state, point, anchor), (port, precise) => {
      const snap = port ? {mode:'END', point:port.point, isObjectSnap:true} :
        precise ? {mode:'AXIS', point:precise} : snapController.resolveSnap(point, anchor, snapOptions(event,state));
      const hit = snap?.point || point;
      if (snap?.isObjectSnap) shellApi.renderer?.setSnapGlyph?.(snap);
      else shellApi.renderer?.clearSnapGlyph?.();
      snapController.updateSnapbarUI(snap);
      if (state.mode === 'polyline-draw') {
        if (hit) patchDraft(setPolylinePreviewPoint(state.draft || {}, hit));
      } else moveLinePreview(event, state, hit, Boolean(port || precise));
    });
  }

  function doubleClick() {
    const generation=getGeneration();
    void pipeClick.then(()=>{if(generation===getGeneration())void finishPolyline();});
  }

  return {click, move, doubleClick, finishPolyline};
}
