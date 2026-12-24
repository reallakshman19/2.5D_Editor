// Lets the main canvas rest. It redraws for one second after the last input, and
// at once when the scene is marked changed or a group gains or loses an object.
const EVENTS=['pointerdown','pointermove','pointerup','pointercancel','wheel','keydown','keyup','input','click','change'];
export const AWAKE_MS=1000;
export class PresentationActivity{
 constructor(target,{now=()=>performance.now()}={}){this.target=target;this.now=now;this.last=now();this.shape='';this.note=()=>{this.last=this.now();};for(const e of EVENTS)target?.addEventListener(e,this.note,{capture:true,passive:true});}
 _shape(scene){let s='';for(const group of scene.children){const c=group.children;s+=(group.visible?'+':'-')+c.length+':'+(c.length?c[0].id+'.'+c[c.length-1].id:'')+'|';}return s;}
 awake(renderer){const shape=this._shape(renderer._scene);if(shape!==this.shape){this.shape=shape;this.note();}else if(renderer._renderDirty)this.note();return this.now()-this.last<=AWAKE_MS;}
 dispose(){for(const e of EVENTS)this.target?.removeEventListener(e,this.note,{capture:true});}
}
