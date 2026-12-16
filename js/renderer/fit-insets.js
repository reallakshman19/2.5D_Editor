// WT-01 E-19: the stage's bottom dock (CMD bar + status) is drawn over the canvas, so a fit that
// uses the whole canvas height hides the bottom of the model behind it. The fit uses the band
// of the canvas the dock leaves visible, and centres the model in that band.
export function overlapInsets(canvasRect,overlayRects=[]){
 let top=0,bottom=0;const H=canvasRect.bottom-canvasRect.top;
 for(const o of overlayRects){
  if(!o||o.bottom<=canvasRect.top||o.top>=canvasRect.bottom||o.right<=canvasRect.left||o.left>=canvasRect.right)continue;
  const width=Math.min(o.right,canvasRect.right)-Math.max(o.left,canvasRect.left);
  if(width<(canvasRect.right-canvasRect.left)*0.5)continue; // only bands across most of the canvas
  if(o.top-canvasRect.top>H/2)bottom=Math.max(bottom,canvasRect.bottom-o.top);else top=Math.max(top,o.bottom-canvasRect.top);
 }
 return {top:Math.max(0,top),bottom:Math.max(0,bottom)};
}
/** Scale for the frustum half-height and the screen shift (px, positive = model moves up). */
export function insetFit(heightPx,insets){
 const visible=Math.max(heightPx-insets.top-insets.bottom,heightPx*0.4);
 return {scale:heightPx/visible,shiftPx:(insets.bottom-insets.top)/2};
}
export function stageOverlayRects(container){
 const stage=container?.closest?.('#hifi-viewer-stage')||container?.parentElement;
 return [...(stage?.querySelectorAll?.('#hifi-stage-bottom-dock')||[])].map(e=>e.getBoundingClientRect());
}
