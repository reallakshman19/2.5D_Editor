// Places GLB files: choose a file, or one that is already in the project, and click where it stands.
// The same file is kept and read once, however often it is placed.
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {placedRecord,placedCorners} from '../../core/engineering/placed-object.js';
import {el,number,text,readNumber} from '../ui/steel-fields.js';
import {createModelGhost} from './model-ghost.js';
import {toolPanel,drawnPoint,mm} from './tool-panel.js';
import {lastOptions,keepOptions} from '../ui/last-options.js';
export function openObjectTool({host,hud,renderer,getEngine,status,readFile}){
 const last=lastOptions('object',{level:0,angle:0,scale:1,group:'Objects',file:null});
 const {root,form,hint,problem}=toolPanel(host,'Object',{close:()=>hud().cancel()}),ghost=createModelGhost(renderer),list=el('div'),choose=el('button','Add a GLB file'),input=el('input');let made=0,chosen=null,extra=[],preview=null;
 list.className='edit-files';list.setAttribute('role','listbox');list.setAttribute('aria-label','Files in this project');input.type='file';input.accept='.glb,model/gltf-binary';input.multiple=true;input.hidden=true;choose.type='button';choose.className='edit-plain';choose.onclick=()=>input.click();form.append(list,choose,input);
 const angle=number(form,'Rotation (degrees)',last.angle),scale=number(form,'Scale',last.scale),level=number(form,'Level (mm)',last.level),group=text(form,'Group',last.group);scale.min='0';
 const files=()=>[...(getEngine().getState().model.objectFiles||[]),...extra.filter(f=>!(getEngine().getState().model.objectFiles||[]).some(x=>x.id===f.id))];
 const size=f=>f.sizeMm.map(v=>Math.round(v*(Number(scale.value)||1))).join(' × ')+' mm';
 const turn=()=>{const a=(Number(angle.value)||0)*Math.PI/180;return {x:Math.cos(a),y:Math.sin(a),z:0};};
 const record=(p,id='object:preview')=>placedRecord(id,chosen,p,{group:group.value.trim()||'Objects',scale:Number(scale.value)===1?null:Number(scale.value),xAxis:turn()});
 function show(){
  const all=files();chosen=all.find(f=>f.id===last.file)||all[0]||null;last.file=chosen?.id||null;
  list.replaceChildren(...all.map(f=>{const b=el('button',f.title);b.type='button';b.setAttribute('role','option');b.setAttribute('aria-selected',String(f===chosen));b.append(el('small',size(f)));b.onclick=()=>{last.file=f.id;show();};return b;}));say();
 }
 function say(){hint.textContent=(made?made+(made===1?' object':' objects')+' placed. ':'')+(chosen?'Click where “'+chosen.title+'” stands. Esc finishes.':'Add a GLB file, for example a chair or a lamp.');}
 function draw(){if(chosen&&preview&&Number(scale.value)>0){const r=record(preview),[a,b,c,d,...t]=placedCorners(r);ghost.line([a,b,c,d,a,...t,t[0],t[1],b,c,t[2],t[3],d]);}else ghost.clear();}
 async function add(chosenFiles){
  problem.textContent='';for(const f of chosenFiles){choose.disabled=true;choose.textContent='Reading '+f.name+' …';try{const r=await readFile(f);if(!files().some(x=>x.id===r.id))extra.push(r);last.file=r.id;}catch(e){problem.textContent=f.name+': '+e.message;}finally{choose.disabled=false;choose.textContent='Add a GLB file';}}
  if(root.isConnected)show();
 }
 input.onchange=()=>{const f=[...input.files];input.value='';void add(f);};
 // A file can also be dropped on the form.
 root.addEventListener('dragover',e=>{e.preventDefault();e.stopPropagation();});root.addEventListener('drop',e=>{e.preventDefault();e.stopPropagation();void add([...e.dataTransfer.files]);});
 const owner={
  tool:'object',points:()=>1,next:()=>[],level:()=>Number(level.value)||0,
  pick:p=>drawnPoint(renderer,p,Number(level.value)||0),
  update(state){preview=state.currentPreviewPoint;if(state.errors?.length)problem.textContent=state.errors.join(' ');say();draw();},
  async commit([p],isCurrent){
   problem.textContent='';if(!chosen)throw Error('Add a GLB file first');for(const i of [angle,scale,level])readNumber(i);if(!(Number(scale.value)>0))throw Error('Enter a scale above 0');const engine=getEngine();
   engine.addObjectFiles([chosen]);extra=extra.filter(f=>f.id!==chosen.id);
   if(!await engine.executeAsync(createCommand(CommandTypes.EDIT_SOLIDS,{operation:'add',components:[record({...p,z:Number(level.value)},'object:'+crypto.randomUUID())]},{source:'object-tool'}),{isCurrent}))return false;
   made++;status(engine.getInlineComponents().at(-1).label+' placed · '+mm(p.x)+', '+mm(p.y)+' · Ctrl+Z undoes it','ok');return true;
  },
  closed(){ghost.clear();root.remove();keepOptions('object');},
 };
 form.addEventListener('input',()=>{const number=i=>i.value.trim()!==''&&Number.isFinite(Number(i.value))?Number(i.value):null;last.angle=number(angle)??last.angle;last.scale=number(scale)??last.scale;last.level=number(level)??last.level;last.group=group.value.trim()||'Objects';for(const [i,b] of [...list.children].entries())b.lastChild.textContent=size(files()[i]);draw();});
 hud().showPathMode(owner);show();
}
