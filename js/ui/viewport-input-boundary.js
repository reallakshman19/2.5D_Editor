// Only a real drawing-surface event is a geometry selection. The event path
// survives DOM removal/reparenting by a control's own click handler.
export function isViewportCanvasEvent(event,canvas){
 if(!canvas||!event||event.defaultPrevented)return false;
 const path=event.composedPath?.();
 return (path?.length?path[0]:event.target)===canvas;
}
