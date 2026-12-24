import {VIEWER_UI_MODES} from '../ui/viewer-ui-state.js';
import {syncOrthoFrustum} from '../renderer/cad-camera-fit.js';
/** Where the user is looking, so that the drawing and the model each come back as they were left. */
export function readView(ctx){
 const r=ctx?.renderer,c=r?._camera;if(!c)return null;
 return {position:c.position.toArray(),up:c.up.toArray(),zoom:c.zoom,near:c.near,far:c.far,target:r._controls.target.toArray(),radius:r._orthoRadius,preset:r._activeViewPreset,mode:ctx.getViewerMode?.()};
}
export function applyView(ctx,view){
 const r=ctx?.renderer,c=r?._camera;if(!c||!view)return false;
 c.up.fromArray(view.up);c.position.fromArray(view.position);c.near=view.near;c.far=view.far;r._controls.target.fromArray(view.target);
 syncOrthoFrustum(r,view.radius);c.zoom=view.zoom;c.updateProjectionMatrix();r._controls.update();r._activeViewPreset=view.preset;ctx.setActiveViewPresetUi?.(view.preset);return true;
}
// The drawing and the model both stay open. Going to the model sets the drawing aside:
// from then on "is a drawing active?" answers no everywhere, and nothing is closed or asked.
export function parkDrawing(cad){
 if(!cad.hasDocument())return false;
 const view=readView(cad._ctx),selection=cad.session.selectionManager?.getIds?.()||[];
 cad.retireCommand();const kept=cad.session.park();cad.parked=kept&&{kept,view,selection};return Boolean(kept);
}
export function resumeDrawing(cad){
 const ctx=cad._ctx,p=cad.parked;if(!ctx||!p)return false;
 cad.parked=null;cad.retireCommand();cad.session.resume(p.kept);ctx.resetNonCadModel();ctx.setViewerMode(p.view?.mode||VIEWER_UI_MODES.draft2d);
 ctx.renderer?.renderCadModel(cad.session.renderModel,{autoFit:false});applyView(ctx,p.view);
 ctx.selectComponent(null,null,'resume-drawing');cad.inspectorController?.cancelOverview?.();cad.syncSelectionIds(p.selection);cad.layerManager?.refresh?.();cad._syncLayerPill();
 ctx.setViewerStatus('Drawing '+cad.session.sourceName,'ok');ctx.emitModelLoaded('resume-drawing',{sourceName:cad.session.sourceName,sourceType:'dxf'});return true;
}
export const drawingDirty=cad=>Boolean(cad.session?.isDirty?.()||cad.parked?.kept.dirty);
export const drawingName=cad=>cad.session?.sourceName||cad.parked?.kept.sourceName||'The drawing';
/** Another drawing replaces the one set aside. */
export function forgetParked(cad){if(cad.parked){cad.parked.kept.authority.close();cad.parked=null;}}
