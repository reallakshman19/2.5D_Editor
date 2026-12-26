// Puts valves, flanges, tees, reducers, supports and elbows onto a pipe. The pointer finds the axis of the pipe; a
// preview and the distance to both ends show the place. A click breaks the pipe and inserts, as one undo step.
import {createRecordFinder} from '../../core/engineering/part-change-records.js';
import {PLACE_KINDS,FIRST_OPTIONS,placeFamilies,placeChoices,pipeFrames,pipeValues,placeCommands,tryOnPipe,freeRange,freeFitting,nextSupportName} from '../../core/engineering/place-on-pipe.js';
import {isVisualRouteCorner} from '../../core/engineering/visual-route-corner.js';
import {addedFindings} from '../../core/engineering/parts-agree.js';
import {partName,readableMessage} from '../../core/engineering/part-names.js';
import {scenePoint,modelPoint,modelDirection} from '../../core/engineering/scene-axes.js';
import {modelSnapTolerance} from '../renderer/engineering-hud-snap.js';
import {lastOptions,keepOptions} from '../ui/last-options.js';
import {niceStep,roundTo} from './drag-snap.js';
import {drawnPoint} from './tool-panel.js';
import {createModelGhost} from './model-ghost.js';
import {pipesUnder,pipeNear,along,endOf} from './pipe-axis.js';
import {openStrip} from './strip.js';
import {onKey} from '../commands/keys.js';
const n1=v=>String(Math.round(v*10)/10),mm=v=>n1(v)+' mm',ICON={VALVE:'valve',FLANGE:'flange',TEE:'tee',REDUCER:'flange',SUPPORT:'support',ELBOW:'fillet'};
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,unit=v=>{const l=Math.hypot(v.x,v.y,v.z);return l>1e-9?{x:v.x/l,y:v.y/l,z:v.z/l}:null;};
/** A line without a number is not named: its pipe is enough. */
const pipeText=f=>partName(f.route,f.segment.id).replace(/^Line without a number pipe/,'Pipe');
const typing=()=>{const e=document.activeElement;return Boolean(e&&(/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)||e.isContentEditable));};

/** The directions a branch can have: straight up or down where the pipe allows it, and to both sides. */
function branchWays(axis){
 const up=unit({x:-axis.x*axis.z,y:-axis.y*axis.z,z:1-axis.z*axis.z}),first=Math.abs(axis.z)>.999?{x:1,y:0,z:0}:up,side=unit({x:axis.y*first.z-axis.z*first.y,y:axis.z*first.x-axis.x*first.z,z:axis.x*first.y-axis.y*first.x}),back=v=>({x:-v.x,y:-v.y,z:-v.z});
 return {up:Math.abs(axis.z)>.999?null:up,all:[first,back(first),side,back(side)]};
}
export function openPlaceTool({kind,host,hud,renderer,getEngine,status,resolver,elbow,open,openTee}){
 const last=lastOptions('place.'+kind.toLowerCase(),{...FIRST_OPTIONS,from:'NEAR'}),drawn=lastOptions('pipe',{}),name=PLACE_KINDS[kind],ghost=createModelGhost(renderer,{symbols:true}),strip=openStrip({host,name,named:false,image:ICON[kind],close:()=>hud().cancel(),changed});
 let finder=null,frames=null,components=null,corners=null,made=0,target=null,typed='',pointer=null,turn=0,failure='',closed=false,seen={key:'',trial:null},busy=false,side=null,host0=null,offKeys=null;
 for(const k of ['size','schedule','rating'])if(!last[k]&&drawn[k])last[k]=drawn[k];
 const free=()=>last.how==='FREE'&&kind!=='ELBOW',model=()=>getEngine().getState().model;
 const load=()=>{components??=getEngine().getDerivedComponents();if(kind==='ELBOW')corners??=components.filter(isVisualRouteCorner);else frames??=pipeFrames(model());};
 function changed(key,value){
  if(key==='distance')return;if(key==='part'){keepOptions('place.'+kind.toLowerCase());open(value);return;}if(key==='how'&&value==='FORM'){hud().showInsertMode(kind,null,true);return;}if(key==='how'&&value==='AUTOMATIC_TEE'){openTee();return;}
  last[key]=value;keepOptions('place.'+kind.toLowerCase());failure='';if(key==='how'){target=null;typed='';}show();}
 const choices=own=>placeChoices(kind,last,free()?null:own,{resolver:resolver(),finder});
 /** Everything about a place: the fitting for that pipe, where exactly, the distances, or why it can't be there. */
 function solve(t){
  const {frame}=t,own=pipeValues(frame.route,frame.segment);host0=own;const c=choices(own),out={...t,own,c,values:Object.fromEntries(c.fields.map(f=>[f.key,f.value]))};
  if(c.problem)return {...out,problem:c.problem,ways:(c.ways||[]).map(([k,v,label])=>({label,run:()=>changed(k,v)}))};
  const f=c.fitting,a=endOf(frame.a,components,t.partId),b=endOf(frame.b,components,t.partId),range=freeRange(frame.length,f);Object.assign(out,{fitting:f,ends:[a,b]});
  if(f.atEnd){
   const nearB=t.stationMm>frame.length/2,i=[a,b][nearB?1:0].open?nearB:[a,b][nearB?0:1].open?!nearB:null;if(i===null)return {...out,problem:'Both ends of this pipe are joined. Point at a pipe with an open end.'};
   return {...out,stationMm:i?frame.length-f.lengthMm/2:f.lengthMm/2,nodeId:(i?frame.b:frame.a).id,where:'at the open end'};
  }
  if(!range)return {...out,problem:f.name+(f.parts?' with '+f.parts:'')+' needs '+mm(f.lengthMm)+', this pipe has '+mm(frame.length)+'.',ways:f.parts&&kind==='VALVE'?[{label:'Valve only',run:()=>changed('joint','ALONE')}]:[]};
  const L=frame.length,fromA=s=>s+a.beyondMm,fromB=s=>L-s+b.beyondMm,want=typed.trim()===''?null:Number(typed.replace(',','.'));let s=t.stationMm;
  if(want!==null){
   if(!Number.isFinite(want)||want<0)return {...out,problem:'Enter the distance in mm.'};
   const useB=['B','B_FACE'].includes(last.from)||last.from==='NEAR'&&fromB(t.stationMm)<fromA(t.stationMm);
   const face=last.from==='A_FACE'||last.from==='B_FACE',measure=x=>useB?L-x+(face?0:b.beyondMm):x+(face?0:a.beyondMm);
   s=useB?measure(0)-want:want-measure(0);
   if(s<range.min-1e-6||s>range.max+1e-6){
    const bounds=[measure(range.min),measure(range.max)].sort((x,y)=>x-y);
    return {...out,problem:mm(want)+' is outside the '+mm(bounds[0])+' to '+mm(bounds[1])+' range from the selected datum.'};
   }
  }else if(!t.exact){
   const px=modelSnapTolerance(renderer,renderer._camera,renderer._renderer.domElement.clientHeight,1,t.point),middle=(L+b.beyondMm-a.beyondMm)/2;
   if(Math.abs(s-middle)<7*px&&middle>=range.min&&middle<=range.max){s=middle;out.middle=true;}
   else{const step=niceStep(3*px),near=fromA(s)<=fromB(s);s=near?roundTo(fromA(s),step)-a.beyondMm:L+b.beyondMm-roundTo(fromB(s),step);}
   s=Math.max(range.min,Math.min(range.max,s));
  }
  Object.assign(out,{stationMm:s,point:along(frame,s),left:fromA(s),right:fromB(s)});
  if(kind==='TEE'){const w=branchWays(frame.axis),d=f.side==='UP'?w.up:f.side==='DOWN'&&w.up?{x:-w.up.x,y:-w.up.y,z:-w.up.z}:null;out.direction=d||towards(out.point,frame.axis,w.all);}
  return out;
 }
 /** The way across the pipe that points to the mouse best. On the axis itself the last one stays. */
 function towards(p,axis,ways){
  if(pointer){const T=renderer.getThree(),r=renderer._renderer.domElement.getBoundingClientRect(),ray=new T.Raycaster();ray.setFromCamera({x:(pointer.clientX-r.left)/r.width*2-1,y:1-(pointer.clientY-r.top)/r.height*2},renderer._camera);
   const o=modelPoint(ray.ray.origin),d=modelDirection(ray.ray.direction),w={x:p.x-o.x,y:p.y-o.y,z:p.z-o.z},t=dot(w,d),v={x:o.x+d.x*t-p.x,y:o.y+d.y*t-p.y,z:o.z+d.z*t-p.z},k=dot(v,axis),off=unit({x:v.x-axis.x*k,y:v.y-axis.y*k,z:v.z-axis.z*k});
   if(off)side=ways.reduce((a,b)=>dot(b,off)>dot(a,off)+1e-6?b:a);}
  return side&&ways.some(w=>dot(w,side)>.999)?side:ways[2]||ways[0];
 }
 const named=f=>kind==='SUPPORT'?{...f,payload:{...f.payload,supportName:nextSupportName(model())}}:f;
 const commandsFor=(t,id)=>placeCommands({frame:t.frame,stationMm:t.stationMm,fitting:id==='preview'?t.fitting:named(t.fitting),host:t.own,values:t.values,id,direction:t.direction||null,nodeId:t.nodeId||null});
 /** The preview is made once for a pipe and moves along with the pointer. */
 function preview(t){
  const mid=t.nodeId?t.stationMm:t.frame.length/2,key=[t.frame.segment.id,t.nodeId,JSON.stringify(t.values),JSON.stringify(t.direction)].join('|');
  if(seen.key!==key||seen.route!==t.frame.route){ghost.clear();seen={key,route:t.frame.route,at:along(t.frame,mid),trial:tryOnPipe(t.frame,commandsFor({...t,stationMm:mid},'preview'))};}
  if(!seen.trial.components.length){ghost.clear();return seen.trial.problem;}
  const p=t.nodeId?seen.at:t.point;ghost.show(seen.trial.components,{kind:'move',delta:{x:p.x-seen.at.x,y:p.y-seen.at.y,z:p.z-seen.at.z}});return seen.trial.problem;
 }
 const HOW={key:'how',name:'How',options:[['BREAK',kind==='SUPPORT'?'On the pipe':'Break pipe and insert'],...(kind==='TEE'&&openTee?[['AUTOMATIC_TEE','Automatic tee and branch…']]:[]),['FREE','Free, without a pipe'],['FORM','Enter sizes by hand…']]},PART={key:'part',name:'Part',options:Object.entries(PLACE_KINDS),value:kind};
 function show(){
  if(closed)return;const count=made?made+' placed. ':'';
  if(!finder&&kind!=='ELBOW'){strip.fields([PART,{...HOW,value:last.how}]);strip.say('Loading the catalogue…');return;}
  load();if(!host0&&frames){const f=frames.findLast(f=>pipeValues(f.route,f.segment).size);if(f)host0=pipeValues(f.route,f.segment);}
  let t=target&&!free()&&kind!=='ELBOW'?solve(target):null,c=t?.c||(kind==='ELBOW'?null:choices(host0||{size:'',schedule:'',rating:''}));
  const list=kind==='ELBOW'?[PART]:[PART,{...HOW,value:last.how},...c.fields.map(f=>({...f,name:{type:'Type',size:'Size',schedule:'Schedule',rating:'Class',ends:'Ends',joint:'Flanges and gaskets',branch:'Branch or small end',side:'Direction of the branch',flat:'Flat side',shoe:'Shoe'}[f.key]}))];
  if(free())list.push({key:'along',name:'Direction',options:[['X','Along X'],['Y','Along Y'],['Z','Upright']],value:last.along},{key:'level',number:true,label:'Level mm',value:last.level});
  else if(kind!=='ELBOW'&&!c.fitting?.atEnd)list.push({key:'distance',below:true,number:true,keep:true,label:'Distance',placeholder:'mm',value:typed,input:v=>{typed=v;failure='';show();},enter:()=>void place(target)},{key:'from',below:true,name:'Distance from',title:'Weld-face choices measure along the straight pipe. Other choices include adjacent elbow takeout.',options:[['NEAR','from nearer end'],['A','from start'],['B','from end'],['A_FACE','from start weld face'],['B_FACE','from end weld face']],value:last.from});
  strip.fields(list);let problem=failure||t?.problem||(!t&&free()?c.problem:'')||'';
  if(t&&!t.problem){const no=preview(t);if(no)problem=readable(no);}else ghost.clear();
  if(kind==='ELBOW')strip.say(count+(problem||(target?'Click to put an elbow of the catalogue at this corner.':corners.length?'Point at a corner that has no elbow yet.':'Every corner has its elbow.')),problem?'problem':'');
  else if(problem)strip.say(problem,'problem');
  else if(free())strip.say(count+'Click the place of the '+c.fitting.name.toLowerCase()+'. It is not joined to a pipe.');
  else if(t)strip.say(count+pipeText(t.frame)+': '+t.fitting.name+(t.fitting.parts?' with '+t.fitting.parts:'')+(t.fitting.lengthMm?', '+mm(t.fitting.lengthMm)+' long':'')+'. Click'+(t.nodeId?' to place it.':', or type the distance.')+(t.list?.length>1?' Tab: next pipe under the pointer.':''));
  else strip.say(count+(frames.length?'Point at a pipe. ':'There is no pipe yet. Draw one first, or choose “Free, without a pipe”. ')+'Esc finishes.');
  strip.ways(problem?t?.ways||[]:[]);
  if(pointer&&t)strip.point(pointer,t.problem?[t.problem]:[t.fitting.name,...(t.nodeId?[t.where]:t.endOn&&!typed?['Seen end-on: type the distance']:[mm(t.left)+' from the '+t.ends[0].name+(t.middle?', the middle':''),mm(t.right)+' to the '+t.ends[1].name])]);
  else if(pointer&&kind==='ELBOW'&&target)strip.point(pointer,['Elbow at this corner']);else strip.point(pointer||{clientX:0,clientY:0},null);
 }
 const readable=text=>readableMessage(text,getEngine().getRoutes(),getEngine().getInlineComponents());
 function find(ev){
  load();if(kind==='ELBOW'){const T=renderer.getThree(),r=renderer._renderer.domElement.getBoundingClientRect(),v=new T.Vector3();let best=null;for(const c of corners){const q=scenePoint(c.geometry.cp);v.set(q.x,q.y,q.z).project(renderer._camera);const px=Math.hypot(r.left+(v.x+1)/2*r.width-ev.clientX,r.top+(1-v.y)/2*r.height-ev.clientY);if(px<20&&!(best?.px<=px))best={corner:c,point:c.geometry.cp,px};}return best;}
  const list=pipesUnder(renderer,frames,ev);if(!list.length)return null;const hit=list[turn%list.length];return {...hit,list,partId:'route:'+hit.frame.route.id+':seg:'+hit.frame.segment.id};
 }
 async function place(t,isCurrent=()=>!closed){
  if(busy)return false;const engine=getEngine();busy=true;
  try{
   if(kind==='ELBOW'){if(!t?.corner)throw Error('Click on a corner without an elbow.');const done=await elbow(t.corner);if(done){made++;target=null;corners=components=null;}return Boolean(done);}
   if(!finder)throw Error('The catalogue is still loading.');if(!t)throw Error('No pipe here. Point at a pipe, or choose “Free, without a pipe”.');
   const s=solve(t);if(s.problem)throw Error(s.problem);const before=model();if(!before.routes.includes(s.frame.route))throw Error('The pipe changed meanwhile. Point at it again.');
   const commands=commandsFor(s,'part:'+crypto.randomUUID()),trial=tryOnPipe(s.frame,commands);if(trial.problem)throw Error(readable(trial.problem));
   if(!await engine.executePrepared(commands,{isCurrent}))return false;
   const line=pipeText(s.frame),fresh=addedFindings(before,model(),{routeIds:[s.frame.route.id]}).filter(f=>f.kind!=='SUPPORT'&&f.level!=='note');
   keepOptions('place.'+kind.toLowerCase(),Object.fromEntries(s.c.fields.filter(f=>!f.fixed).map(f=>[f.key,f.value])));made++;typed='';target=null;failure='';const field=strip.input('distance');if(field){field.value='';field.blur();}
   const far=s.right<s.left;
   const text=s.fitting.name+' placed on '+line.replace(/^Pipe/,'pipe')+(s.nodeId?', '+s.where:', '+mm(far?s.right:s.left)+' from the '+s.ends[far?1:0].name)+' · Ctrl+Z undoes it';status(fresh.length?text+'. Check: '+readable(fresh[0].text):text,fresh.length?'active':'ok');return true;
  }catch(e){failure=readable(e.message);return false;}finally{busy=false;if(!closed)show();}
 }
 async function placeFree(point,isCurrent){
  const c=choices(null);if(!finder||c.problem){failure=c.problem||'The catalogue is still loading.';show();return false;}
  if(!await getEngine().executeAsync(freeFitting(named(c.fitting),point,last.along,'part:'+crypto.randomUUID()),{isCurrent}))return false;keepOptions('place.'+kind.toLowerCase(),Object.fromEntries(c.fields.map(f=>[f.key,f.value])));made++;status(c.fitting.name+' placed without a pipe · Ctrl+Z undoes it','ok');show();return true;
 }
 // Numbers go to the distance, Enter places, Tab takes the next pipe under the pointer.
 const keys=ev=>{
  if(closed||typing()||ev.ctrlKey||ev.metaKey||ev.altKey||document.querySelector('dialog:modal'))return;const take=()=>{ev.preventDefault();ev.stopImmediatePropagation();};
  if(/^[\d.,]$/.test(ev.key)&&target&&!free()&&strip.input('distance')){take();typed=ev.key;const i=strip.input('distance');i.focus();i.value=ev.key;show();}
  else if(ev.key==='Enter'&&target){take();void place(target);}
  else if(ev.key==='Tab'&&target?.list?.length>1){take();turn++;target=find(pointer);show();}
 };
 const owner={
  tool:kind==='REDUCER'||kind==='ELBOW'?'profile-none':kind.toLowerCase(),points:()=>1,next:()=>[],level:()=>free()?Number(last.level)||0:0,
  pick(p){
   if(pointer&&Math.hypot(pointer.clientX-p.ev.clientX,pointer.clientY-p.ev.clientY)>6)turn=0;pointer={clientX:p.ev.clientX,clientY:p.ev.clientY};if(!finder&&kind!=='ELBOW')return p.point;
   if(free()){const q=drawnPoint(renderer,p,Number(last.level)||0);failure='';const c=choices(null);if(q&&c.fitting){const f=freeFitting(c.fitting,q,last.along,'preview').payload;ghost.line(f.ep1?[f.ep1,f.ep2]:[q,{...q,z:q.z+1}]);}return q||p.point;}
   // While a distance is typed, the pipe stays the one that was pointed at.
   if(!typed){const next=find(p.ev);if(next||failure)failure='';target=next;}show();return target?.point||p.point;
  },
  update(){},
  async commit(list,isCurrent){
   if(free())return placeFree(list[0],isCurrent);let t=target;
   // A typed point: the pipe that runs there.
   if(pointer===null||!t){load();const near=kind==='ELBOW'?null:pipeNear(frames,list[0]);if(near&&(pointer===null||near.mm<1))t={...near,exact:true,partId:'route:'+near.frame.route.id+':seg:'+near.frame.segment.id};}
   return place(t,isCurrent);
  },
  closed(){closed=true;off?.();offKeys?.();ghost.clear();strip.destroy();keepOptions('place.'+kind.toLowerCase());},
 };
 const off=getEngine().subscribe?.(()=>{frames=components=corners=null;seen={key:'',trial:null};ghost.clear();if(target&&!busy){target=null;show();}});
 offKeys=onKey(keys);hud().showPathMode(owner);show();
 if(kind!=='ELBOW'){const f=createRecordFinder(resolver());f.prepare(placeFamilies(kind).filter(x=>x!=='FITTING').concat(kind==='TEE'?['TEE']:kind==='FLANGE'?['CAP']:[])).then(()=>{finder=f;show();}).catch(e=>{failure='The catalogue is not available: '+e.message;strip.say(failure,'problem');});}
}
