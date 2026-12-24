// Overlays are layers of marks over the model. A mark explains a part, for example how a support holds its
// pipe. It is never a part itself: it has no weight and no clash, and its whole layer can be switched off.
//
// One entry here gives an overlay its switch in the display menus, its place on the canvas, and its box and
// group in the RVM export. `load` gives the function that turns a part into marks:
//   part => [{kind, color:'#rrggbb', attributes:{…}, primitives:[…]}]
// `kind` names and groups the marks, `attributes` go into the attribute file, and `primitives` are shapes of
// vendor/graphic-mapping (arrow, coil, cylinder, sphere, …) in mm with Z up. With `builtIn`, the views draw the
// marks themselves together with the part. An overlay with code of its own should fetch it on first use:
//   load:async()=>(await import('./my-marks.js')).default
import supportMarks from '../../domains/piping/support-marks.js';
export const OVERLAYS=[
 {id:'support-symbols',title:'Support symbols',on:true,builtIn:true,appliesTo:c=>c.type==='SUPPORT',load:async()=>supportMarks},
];

// What the canvas shows. The files have their own choice in the export window.
const off=new Set(OVERLAYS.filter(o=>!o.on).map(o=>o.id)),makers=new Map(),watchers=new Set();
export const overlayShown=id=>!off.has(id);
/** Switches an overlay on the canvas and tells the views, which draw the parts it marks again. */
export async function showOverlay(id,on){
 const overlay=OVERLAYS.find(o=>o.id===id);if(!overlay)throw Error('Unknown overlay '+id);
 if(on&&!overlay.builtIn&&!makers.has(id))makers.set(id,await overlay.load());
 off[on?'delete':'add'](id);for(const tell of watchers)tell(overlay);
}
/** @param {Function} tell gets the overlay that was switched @returns {Function} stops telling */
export function watchOverlays(tell){watchers.add(tell);return ()=>watchers.delete(tell);}
/** The marks for a part from the overlays that are switched on, without the built-in ones. */
export const shownMarks=part=>[...makers].flatMap(([id,marks])=>overlayShown(id)&&OVERLAYS.find(o=>o.id===id).appliesTo(part)?marks(part):[]);
