// The strip of the pipe tools: size, schedule, class and corners, always as they were used last.
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {pipeValues} from '../../core/engineering/place-on-pipe.js';
import {dnText} from '../../core/engineering/part-change-records.js';
import {routeName} from '../../core/engineering/part-names.js';
import {activeSettings} from '../../core/workspaces/index.js';
import {lastOptions,keepOptions} from '../ui/last-options.js';
import {openStrip} from './strip.js';
import {comparePipeSchedules} from '../../core/engineering/pipe-selection-order.js';
const CORNERS={manual:['manual','',''],LR:['catalogue','LR','BW'],SR:['catalogue','SR','BW']},by=(a,b)=>Number(a)-Number(b),rate=v=>String(v??'').replace(/\D/g,'');
export function openPipeStrip({host,hud,getEngine,resolver,status}){
 const run=hud().getState().mode==='polyline-draw',names=activeSettings().tools.model.names[run?'polyline':'line'],strip=openStrip({host,name:names?.[1]||names?.[0]||'Pipe',image:run?'run':'pipe',close:()=>hud().cancel(),changed});let ready=false,key='',closed=false,stepMm='',stepping=false;
 const last=()=>lastOptions('pipe',{size:'',schedule:'',rating:'',cornerMode:'',elbowSubtype:'',elbowEndType:''}),rows=f=>resolver().library.rows(f)||[],draft=()=>hud().getState().draft||{};
 const end=()=>getEngine().getActiveRoute?.()||null,route=()=>{const d=draft();return run||d.newLine||!d.routeId?null:getEngine().getRoutes().find(r=>r.id===d.routeId)||null;};
 const values=()=>{const r=route(),l=last();return r?pipeValues(r,r.segments.at(-1)):{size:dnText(l.size),schedule:l.schedule,rating:rate(l.rating)};};
 const schedules=size=>[...new Set(rows('PIPE').filter(r=>dnText(r.size)===size&&r.wallThicknessMm>0).map(r=>String(r.schedule)))].sort(comparePipeSchedules);
 function corner(){const d=draft();return d.cornerMode!=='catalogue'?'manual':d.elbowSubtype==='SR'?'SR':'LR';}
 async function changed(name,value){
  if(name==='snapAction'){hud().setPipeSnapGeometryOnly(value==='geometry');return;}
  if(name==='snapTarget'){hud().setPipeSnapTarget(value);return;}
  if(name==='verticalStep'){stepMm=String(value);return;}
  if(name==='line'){const r=end(),n=r?.nodes.at(-1);hud().patchLine(value==='NEW'||!n?{newLine:true,routeId:null,anchorPoint:null,previewPoint:null,awaitingAnchorClick:true}:{newLine:false,routeId:r.id,anchorPoint:{...n},awaitingAnchorClick:false});return show(true);}
  if(name==='corner'){const [cornerMode,elbowSubtype,elbowEndType]=CORNERS[value],v={cornerMode,elbowSubtype,elbowEndType};keepOptions('pipe',v);hud().patchLine(v);return show(true);}
  const now=values(),next={...now,[name]:value},r=route();if(name==='size'&&next.schedule&&!schedules(value).includes(next.schedule))next.schedule='';keepOptions('pipe',next);
  // A line without the value gets it. A line that has another one stays as it is: the new value starts a new line.
  if(r&&!now[name]&&value){try{await getEngine().executeAsync(createCommand(CommandTypes.SET_ENGINEERING_PROPERTY,{routeId:r.id,key:name,value},{source:'pipe-strip'}));}catch(e){status(e.message,'error');}}
  else if(!run)hud().patchLine({...next,...(r&&value!==now[name]?{newLine:true,routeId:null}:{})});
  show(true);
 }
 async function step(direction){
  if(stepping||closed)return;
  const distance=Number(stepMm.replace(',','.'));
  if(!Number.isFinite(distance)||distance<=0){status('Enter a positive vertical step in mm','active');strip.input('verticalStep')?.focus();return;}
  stepping=true;
  try{const result=await hud().submitTypedPoint('@0,0,'+(direction*distance));if(!result?.ok)status(result?.error||'Choose the start of the pipe run first','active');}
  catch(error){status(error.message,'error');}finally{stepping=false;}
 }
 function show(force=false,state=hud().getState()){
  if(closed)return;const d=state.draft||{},r=route(),v=values(),count=state.draftPoints?.length||0,connection=state.pipeConnection||{},phase=connection.phase;
  const k=JSON.stringify([ready,v,r?.id,end()?.id,d.newLine,state.awaitingAnchorClick,Boolean(d.anchorPoint),corner(),count,connection]);if(k===key&&!force)return;key=k;
  const choosing=phase==='choice'||phase==='run-owner',locked=choosing||['preparing','review','applying','blocked'].includes(phase);
  const sizes=[...new Set(rows('PIPE').map(x=>dnText(x.size)))].sort(by),ratings=[...new Set(rows('FLANGE').filter(x=>!v.size||dnText(x.size)===v.size).map(x=>rate(x.rating)))].filter(Boolean).sort(by),own=(list,x)=>x&&!list.includes(x)?[x,...list]:list;
  const pipeFields=[...(!run&&end()?[{key:'line',name:'Line',options:[['ON','Continue '+routeName(end()).replace(/^Line without a number$/,'this line')],['NEW','New line']],value:r?'ON':'NEW'}]:[]),
   {key:'size',name:'Size',options:[['','DN ?'],...own(sizes,v.size).map(x=>[x,'DN '+x])],value:v.size},{key:'schedule',name:'Schedule',options:[['','Sch ?'],...own(schedules(v.size),v.schedule).map(x=>[x,'Sch '+x])],value:v.schedule},
   {key:'rating',name:'Class',options:[['','Class ?'],...own(ratings,v.rating).map(x=>[x,'CL'+x])],value:v.rating},...(run?count&&!locked?[{key:'verticalStep',below:true,number:true,keep:true,label:'Vertical step (mm)',value:stepMm,input:value=>{stepMm=value;}}]:[]:[{key:'corner',name:'Corners',options:[['manual','Corners without elbow'],['LR','Long radius elbows'],['SR','Short radius elbows']],value:corner()}])];
  strip.fields([...pipeFields.map(field=>({...field,fixed:locked})),
    {key:'snapAction',name:'Snap action',options:[['connect','Connect pipe ends'],['geometry','Geometry only']],value:connection.geometryOnly?'geometry':'connect',fixed:phase==='applying'},
    ...(choosing?[{key:'snapTarget',name:phase==='run-owner'?'Run owner and elevation':'Pipe end and elevation',
      value:connection.selectedKey,options:[['','Choose one'],...connection.choices.map(choice=>[choice.key,choice.label])]}]:[]),
  ]);
  const ways=[];
  if(phase==='choice')ways.push({label:'Use this face',run:()=>hud().choosePipeSnap()});
  if(phase==='run-owner')ways.push({label:'Open tee for selected run',run:()=>hud().choosePipeSnap()},
    {label:'Place point only',run:()=>hud().placePipeSnapPoint()});
  if(phase==='review')ways.push({label:'Apply pipe connection',run:()=>void hud().applyPipeSnap()});
  if(locked&&phase!=='applying')ways.push({label:'Cancel connection',run:()=>hud().cancelPipeSnap()});
  if(!locked&&run&&count)ways.push({label:'+Z',run:()=>step(1)},{label:'−Z',run:()=>step(-1)});
  strip.ways(ways);
  if(connection.message){strip.say(connection.message,phase==='blocked'?'problem':choosing?'ask':'');return;}
  const waits=run?!count:state.awaitingAnchorClick||!d.anchorPoint,missing=[['size','size'],['schedule','schedule'],['rating','class']].filter(([x])=>!v[x]).map(([,t])=>t);
  strip.say(!ready?'Loading the catalogue…':(waits?'Click the start, or type x,y,z below. ':d.newLine&&!run?'A new line starts here. Click its next point. ':'Click the next point, or type a length or @dx,dy,dz below. ')+(missing.length?'Choose the '+missing.join(missing.length>2?', ':' and ').replace(/, ([^,]*)$/,' and $1')+' too, so that valves and elbows can be found for this pipe.':run?'Double-click ends the run.':'Esc finishes.'),!missing.length||!ready?'':'ask');
 }
 Promise.all(['PIPE','FLANGE'].map(f=>resolver().library.loadFamily(f))).then(()=>{ready=true;show(true);}).catch(e=>{ready=true;show(true);strip.say('The catalogue is not available: '+e.message,'problem');});
 show(true);
 return {update:state=>show(false,state),close(){if(closed)return;closed=true;strip.destroy();}};
}
