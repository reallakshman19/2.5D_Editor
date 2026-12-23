// 3D panel for steel: move, stretch one end, set length, rotate, copy, cut back ends and delete. The form gives
// the drag handles the same interface as the pipe endpoint form; the steel rules are in the plan.
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {resolveViewportEndpoints} from '../../editor/viewport-endpoint-intent.js';
import {isSteelRoute} from '../../core/engineering/steel-member-edit.js';
import {steelJoints,steelScopes} from '../../core/engineering/steel-joints.js';
import {planSteelEdit,steelName} from '../../core/engineering/steel-frame-edit.js';
import {el,row,select,number,readNumber} from './steel-fields.js';
const OPERATIONS=[['move','Move'],['stretch','Stretch one end'],['length','Set length'],['rotate','Rotate'],['copy','Copy'],['fit','Cut back ends'],['delete','Delete']];
const END_LABEL={stretch:'End to move',length:'End that stays',rotate:'Turn about'};
/** Pipe command names that open the matching steel action. */
const ALIAS={connected:'move',branch:'stretch',endpoint:'stretch'};
export function openSteelFrameEditor(host,component,engine,{isCurrent,onStatus,onChange,onDraftChange,onEndpointChange,onPreparedPreview,onClose,featurePicker,getSelectionIds,initialOperation='move',initialIntent=null}={}){
 const wanted=initialIntent?.operation||ALIAS[initialOperation]||initialOperation;if(!OPERATIONS.some(([id])=>id===wanted))throw Error('This command is for pipes. Use Move, Stretch, Length, Rotate, Copy, Cut back ends or Delete for steel');
 const model=engine.getState().model,context=resolveViewportEndpoints(model,component);if(!context||!isSteelRoute(context.route))throw Error('This steel was split into several spans and cannot be edited as one member');
 const {route,nodes}=context,axes=['x','y','z'],round=v=>Math.round(v*1e6)/1e6;
 const scopes=steelScopes(steelJoints(model.routes),route.id,(getSelectionIds?.()||[]).map(id=>/^route:(.*):seg:[^:]*$/.exec(id)?.[1]).filter(Boolean)),{plumb}=scopes;
 host.querySelector('.viewport-endpoint-editor')?.remove();
 const form=el('form'),title=el('strong'),status=el('p');form.className='designer-context-menu viewport-endpoint-editor steel-frame-editor';form.dataset.geometryControls='true';form.setAttribute('aria-label','Steel member editor');status.setAttribute('role','status');form.append(title,el('small',steelName(route)));
 const operation=select(form,'Steel action',OPERATIONS,wanted),many=[['ONE','This member'],['SELECTED','Selected members ('+scopes.SELECTED.length+')'],['LEVEL',(plumb?'Columns this height (':'Members this level (')+scopes.LEVEL.length+')'],['FRAME','Whole frame ('+scopes.FRAME.length+')']].filter(([k])=>k==='ONE'||scopes[k].length>1&&scopes[k].includes(route.id));
 const scope=select(form,'Apply to',many,many.some(([k])=>k==='SELECTED')?'SELECTED':'ONE'),end=select(form,'Member end',[['start','Start'],['end','End']],wanted==='stretch'?'end':'start'),fields=Object.fromEntries(axes.map(k=>[k,number(form,k.toUpperCase()+' (mm)')]));
 const lengthField=number(form,'Length (mm)'),axis=select(form,'Axis',[['Z','Z (vertical)'],['X','X (east)'],['Y','Y (north)']],'Z'),angle=number(form,'Angle (degrees)'),copies=number(form,'Number of copies',1);copies.min='1';copies.step='1';
 const cuts=select(form,'Cut-backs',[['FIT','Fit to the joined members'],['NONE','Remove']],'FIT'),clearance=number(form,'Clearance (mm)',0);clearance.min='0';
 const marks=el('input');marks.type='checkbox';marks.checked=true;row(form,'New marks for the copies',marks);
 const joined=select(form,'Joined members',[['FOLLOW','Follow'],['STAY','Stay put']],'FOLLOW'),columns=select(form,'Columns pulled sideways',[['PLUMB','Stay plumb'],['LEAN','Hold the base']],'PLUMB'),snap=number(form,'Drag step (mm)');snap.min='0';snap.placeholder='off';
 const bar=el('div'),button=(text,type='button')=>{const b=el('button',text);b.type=type;bar.append(b);return b;},pick=button('Pick a member point'),preview=button('Preview'),apply=button('Apply','submit'),cancel=button('Cancel');bar.className='steel-frame-actions';bar.prepend(status);form.append(bar);
 let copyId=initialIntent?.copyId||null,applying=false,plan=null;
 const live=()=>form.isConnected&&isCurrent()&&engine.getState().model===model,op=()=>operation.value,absolute=()=>op()==='stretch',handles=()=>['move','stretch','copy','rotate'].includes(op());
 const anchor=()=>nodes[end.value==='end'?1:0],readPoint=()=>{const a=anchor(),v=Object.fromEntries(axes.map(k=>[k,fields[k].value.trim()===''?NaN:Number(fields[k].value)]));return absolute()?v:Object.fromEntries(axes.map(k=>[k,a[k]+v[k]]));};
 const writePoint=p=>{const a=anchor();for(const k of axes)fields[k].value=String(round(absolute()?p[k]:p[k]-a[k]));};
 // A preview warning is shown here only; it joins the warning list once it is applied.
 const say=(message,kind='notice',reported=kind)=>{status.textContent=message;status.dataset.kind=kind;onStatus?.(message,reported);};
 const clear=()=>{plan=null;copyId=null;onDraftChange?.(null);status.textContent='';};
 const show=(control,on)=>{control.parentNode.hidden=!on;};
 function layout(){
  const o=op(),moving=['move','stretch','copy'].includes(o);title.textContent='Steel · '+OPERATIONS.find(([id])=>id===o)[1];
  show(scope,o!=='stretch'&&many.length>1);show(end,Boolean(END_LABEL[o]));if(END_LABEL[o]){end.setAttribute('aria-label',END_LABEL[o]);end.previousSibling.textContent=END_LABEL[o];}
  for(const k of axes){const label=(absolute()?'New '+k.toUpperCase():'Move '+k.toUpperCase())+' (mm)';fields[k].setAttribute('aria-label',label);fields[k].previousSibling.textContent=label;show(fields[k],moving);}
  show(lengthField,o==='length');show(axis,o==='rotate');show(angle,o==='rotate');show(copies,o==='copy');show(marks,o==='copy');show(cuts,o==='fit');show(clearance,o==='fit'&&cuts.value==='FIT');const moves=!['copy','fit','delete'].includes(o);show(joined,moves);show(columns,moves&&joined.value==='FOLLOW');show(snap,moving);pick.hidden=!moving||!featurePicker;
 }
 function reset(){featurePicker?.cancel();clear();layout();writePoint(anchor());lengthField.value=String(round(Math.hypot(...axes.map(k=>nodes[1][k]-nodes[0][k]))));angle.value='';onEndpointChange?.();}
 function command(){
  const o=op(),routeIds=scopes[o==='stretch'?'ONE':scope.value],base={operation:o,routeIds},a=anchor(),delta=()=>{const p=readPoint();if(!axes.every(k=>Number.isFinite(p[k])))throw Error('Enter X, Y and Z');return Object.fromEntries(axes.map(k=>[k,round(p[k]-a[k])]));},rules={joined:joined.value,columns:columns.value};
  if(o==='move')return {...base,delta:delta(),...rules};if(o==='stretch')return {...base,end:end.value,delta:delta(),...rules};
  if(o==='length')return {...base,lengthMm:readNumber(lengthField),fixedEnd:end.value,...rules};
  if(o==='rotate')return {...base,pivot:{x:a.x,y:a.y,z:a.z},axis:axis.value,angle:readNumber(angle),...rules};
  if(o==='copy')return {...base,delta:delta(),count:readNumber(copies),newMarks:marks.checked,copyId:copyId??=globalThis.crypto.randomUUID()};
  if(o==='fit')return {...base,cuts:cuts.value,...(cuts.value==='FIT'?{clearanceMm:readNumber(clearance)}:{})};
  return base;
 }
 const text=p=>[...p.notes,...p.warnings].join('; ');
 function showPreview(){
  if(applying||!live())return;plan=null;onDraftChange?.(null);
  try{const c=command(),p=planSteelEdit(model,c);plan={command:c,plan:p};onPreparedPreview?.(model,p,route.id);say('Preview: '+text(p),p.warnings.length?'warning':'notice','notice');}catch(e){say(e.message,'error');}
 }
 const pointEdited=()=>{clear();const p=readPoint();if(axes.every(k=>Number.isFinite(p[k])))onDraftChange?.(p);};
 for(const k of axes)fields[k].oninput=pointEdited;for(const c of [lengthField,axis,angle,copies,marks,scope,columns,clearance])c.oninput=clear;
 joined.onchange=cuts.onchange=()=>{clear();layout();};operation.onchange=()=>{end.value=op()==='stretch'?'end':'start';reset();};end.onchange=reset;
 pick.onclick=()=>{try{const a=anchor();featurePicker.start({steel:true,aperture:14,anchor:a,plane:'XYZ',live,onStart:()=>{form.classList.add('geometry-pick-suspended');say('Click the end or middle of a member; Escape cancels');},onFinish:reason=>{form.classList.remove('geometry-pick-suspended');if(reason==='cancelled')say('Pick cancelled');},onCandidates:rows=>{const hit=rows[0];if(!hit){say('No member point there; try again','warning');return;}clear();writePoint(hit.point);onDraftChange?.(readPoint());showPreview();},onError:m=>say(m,'warning')});}catch(e){say(e.message,'error');}};
 preview.onclick=showPreview;const close=()=>{featurePicker?.cancel();form.remove();onClose?.();};cancel.onclick=close;
 form.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape')close();});
 form.onsubmit=async event=>{
  event.preventDefault();if(applying)return;if(!live()){say('The selection or model changed. Open the command again','warning');return;}applying=true;apply.disabled=true;
  try{
   const payload=plan?.command??command(),p=plan?.plan??planSteelEdit(model,payload),done=await engine.executeAsync(createCommand(CommandTypes.EDIT_STEEL_MEMBERS,payload,{source:'steel-frame-editor'}),{isCurrent:live});
   if(!done){if(form.isConnected)say('The model changed first; nothing was applied','warning');return;}
   say(text(p),p.warnings.length?'warning':'notice');form.remove();onChange?.();
  }catch(e){if(form.isConnected)say(e.message,'error');}finally{applying=false;apply.disabled=false;}
 };
 host.append(form);reset();form.scrollIntoView?.({block:'nearest'});
 if(initialIntent){for(const [c,k] of [[scope,'scope'],[end,'end'],[joined,'joined'],[columns,'columns'],[axis,'axis'],[cuts,'cuts']])if([...c.options].some(o=>o.value===initialIntent[k]))c.value=initialIntent[k];layout();for(const k of axes)fields[k].value=initialIntent.point?.[k]??'';lengthField.value=initialIntent.length??lengthField.value;angle.value=initialIntent.angle??'';copies.value=initialIntent.copies??'1';marks.checked=initialIntent.newMarks!==false;clearance.value=initialIntent.clearance??'0';snap.value=initialIntent.snap??'';copyId=initialIntent.copyId||null;status.textContent='Draft continued from another view';if(initialIntent.previewed)queueMicrotask(showPreview);}
 else if(op()==='delete')queueMicrotask(showPreview);
 const dispose=()=>{featurePicker?.cancel();form.remove();};
 return Object.assign(dispose,{
  isLive:live,hasHandles:handles,getOperation:op,getAnchor:anchor,getPlane:()=>'XYZ',refreshPrecision(){},
  getPoint:()=>{const p=readPoint();return axes.every(k=>Number.isFinite(p[k]))?p:null;},
  setPoint(p){if(!live()||op()==='rotate')return false;const before=readPoint();clear();writePoint(p);const now=readPoint();onDraftChange?.(now);return axes.some(k=>before[k]!==now[k]);},
  snapIncrement:()=>snap.valueAsNumber>0?snap.valueAsNumber:null,
  getRotation:()=>({axis:axis.value,angle:Number(angle.value)||0}),setRotation(k,value){if(!live())return false;clear();axis.value=k;angle.value=String(round(value));return true;},
  previewDraft:showPreview,
  captureIntent:()=>applying||!live()?null:{operation:op(),scope:scope.value,end:end.value,point:Object.fromEntries(axes.map(k=>[k,fields[k].value])),length:lengthField.value,axis:axis.value,angle:angle.value,copies:copies.value,newMarks:marks.checked,joined:joined.value,columns:columns.value,cuts:cuts.value,clearance:clearance.value,snap:snap.value,copyId,previewed:Boolean(plan)},
 });
}
