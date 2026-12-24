import test from 'node:test';
import assert from 'node:assert/strict';
import {PresentationActivity,AWAKE_MS} from '../js/renderer/presentation-activity.js';

const group=(...ids)=>({visible:true,children:ids.map(id=>({id}))});
function setup(){
 let time=0;const target=new EventTarget(),scene={children:[group(1),group()]},renderer={_scene:scene,_renderDirty:false};
 return {activity:new PresentationActivity(target,{now:()=>time}),target,scene,renderer,at(ms){time=ms;return this;}};
}
test('the canvas rests one second after the last input or change',()=>{
 const s=setup();assert.equal(s.activity.awake(s.renderer),true);
 s.at(AWAKE_MS+1);assert.equal(s.activity.awake(s.renderer),false);
 s.target.dispatchEvent(new Event('pointermove'));assert.equal(s.activity.awake(s.renderer),true);
 s.at(2*AWAKE_MS+2);assert.equal(s.activity.awake(s.renderer),false);
 s.renderer._renderDirty=true;assert.equal(s.activity.awake(s.renderer),true);
});
test('an object added, removed, replaced or hidden wakes the canvas without a mark',()=>{
 for(const change of [s=>s.scene.children[1].children.push({id:9}),s=>s.scene.children[0].children.pop(),s=>{s.scene.children[0].children[0]={id:7};},s=>{s.scene.children[0].visible=false;}]){
  const s=setup();s.activity.awake(s.renderer);s.at(5000);assert.equal(s.activity.awake(s.renderer),false);change(s);assert.equal(s.activity.awake(s.renderer),true);
 }
});
test('a closed renderer stops listening',()=>{const s=setup();s.activity.awake(s.renderer);s.activity.dispose();s.at(5000);s.target.dispatchEvent(new Event('keydown'));assert.equal(s.activity.awake(s.renderer),false);});
