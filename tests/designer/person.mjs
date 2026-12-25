// A designer at the screen: real mouse moves, clicks, drags, wheel and keys, nothing else.
// Reading is allowed (where a part is drawn, what the status line says); changing the model is not.
// Every action is counted: a click, a drag, a key, or a word or number typed with Enter.
export class Person{
 constructor(page,{seed=7,shake=2}={}){Object.assign(this,{page,shake,seed,actions:0,travel:0,waited:0,log:[],pos:{x:640,y:400}});}
 random(){this.seed=this.seed*16807%2147483647;return this.seed/2147483647;}
 /** The hand is never quite still. */
 near(p){const r=()=>Math.round((this.random()*2-1)*this.shake);return {x:p.x+r(),y:p.y+r()};}
 count(what){this.actions++;this.log.push(what);}
 async move(p,steps=6){this.travel+=Math.hypot(p.x-this.pos.x,p.y-this.pos.y);await this.page.mouse.move(p.x,p.y,{steps});this.pos=p;}
 async held(keys,run){for(const k of keys)await this.page.keyboard.down(k);try{await run();}finally{for(const k of [...keys].reverse())await this.page.keyboard.up(k);}}
 async click(p,{button='left',keys=[],name='click'}={}){await this.move(this.near(p));await this.held(keys,()=>this.page.mouse.click(this.pos.x,this.pos.y,{button}));this.count([...keys,name].join('+'));}
 async double(p){await this.move(this.near(p));await this.page.mouse.dblclick(this.pos.x,this.pos.y,{delay:20});this.count('double-click');}
 async drag(a,b,{button='left',keys=[],name='drag',hold=null}={}){await this.move(a);await this.held(keys,async()=>{await this.page.mouse.down({button});await this.move(b,10);if(hold)await hold();await this.page.mouse.up({button});});this.count([...keys,name].join('+'));}
 async key(k){await this.page.keyboard.press(k);this.count(k);}
 async type(text){await this.page.keyboard.type(String(text));await this.page.keyboard.press('Enter');this.count('type '+text);}
 /** The eye finds a button when it stands still; until then the hand does not move. */
 async press(locator,name){
  const read=async()=>{const b=await locator.boundingBox();return b&&[b.x,b.y,b.width,b.height].map(Math.round).join();};let b=null;
  for(let last=null,i=0;i<40;i++){const now=await read();if(now&&now===last){b=await locator.boundingBox();break;}last=now;await this.page.waitForTimeout(60);}
  if(!b)throw Error('Not on the screen: '+(name||locator));await this.click({x:b.x+b.width/2,y:b.y+b.height/2},{name:name||'button'});}
 /** Waits like a person: until the screen shows it. The time counts as waiting. */
 async until(read,want,what){const t=Date.now();let last;for(;;){try{last=await read();if(want(last)!==false){this.waited+=Date.now()-t;return last;}}catch(e){last=e.message;}if(Date.now()-t>8000)throw Error('Waited too long for '+what+'. Last seen: '+JSON.stringify(last)?.slice(0,300));await this.page.waitForTimeout(40);}}

 // ---- reading the screen ----
 mode(name){return this.press(this.page.getByRole('button',{name,exact:true}).first(),name);}
 /** Where a point of the model is drawn. */
 at(p,three=false){return this.page.evaluate(([p,three])=>{const r=three?window.__threeEdit.renderer:window.__viewerShell.renderer,c=r._renderer.domElement.getBoundingClientRect(),n=r.projectWorldToNdc(p[0]/1000,p[2]/1000,-p[1]/1000);return {x:c.left+(n.x+1)*c.width/2,y:c.top+(1-n.y)*c.height/2};},[p,three]);}
 picked(){return this.page.evaluate(()=>[...window.__viewerShell.getSharedSelection()]);}
 status(){return this.page.evaluate(()=>{const three=document.querySelector('.three-edit-status');return (three?.offsetParent?three:document.querySelector('#hifi-viewer-status'))?.textContent||'';});}
 model(){return this.page.evaluate(()=>{const m=window.__viewerShell.getRouteEngine().getState().model;return {routes:m.routes,connections:m.connections,components:m.components};});}
}
