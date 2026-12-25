// Draws walls, slabs, extrusions and openings. Points come from the canvas or the command line,
// through the same drawing tool as members and guides.
import {createCommand,CommandTypes} from '../../editor/command-types.js';
import {shapeRecord,wallGeometry,outlineGeometry,solidAxes,localToModel,isWall,isShape,OPENING_WORDS,OPENING_KINDS} from '../../core/engineering/shape-solid.js';
import {wallAt,openingPlace,openingValues,openingFits,OPENING_SIZES} from '../../core/engineering/wall-openings.js';
import {NAMED_MATERIALS} from '../../core/engineering/named-materials.js';
import {scenePoint,modelPoint} from '../../core/engineering/scene-axes.js';
import {el,select,number,readNumber} from '../ui/steel-fields.js';
import {createModelGhost} from './model-ghost.js';
import {toolPanel,drawnPoint,same,materialChoices,mm} from './tool-panel.js';
import {lastOptions,keepOptions} from '../ui/last-options.js';
// The first values. The next wall starts from what was used last.
const FIRST={WALL:{heightMm:2700,thicknessMm:150,level:0,material:'Plaster',line:'CENTRE'},SLAB:{heightMm:150,level:0,material:'Concrete',by:'BOX'},EXTRUSION:{heightMm:750,level:0,material:'White laminate',by:'BOX'},OPENING:{kind:'DOOR',DOOR:{...OPENING_SIZES.DOOR},WINDOW:{...OPENING_SIZES.WINDOW},OPENING:{...OPENING_SIZES.OPENING}}};
const TITLE={WALL:'Wall',SLAB:'Slab',EXTRUSION:'Extrude',OPENING:'Opening'},names=NAMED_MATERIALS.map(m=>m.name);
const last=kind=>lastOptions('shape.'+kind.toLowerCase(),FIRST[kind]);
export const lastShapeValues=last;

/** The outline of a rectangle from two corners. */
export const boxOutline=(a,b)=>[a,{...a,x:b.x},{...b,z:a.z},{...a,y:b.y}];
/** A click on a wall, seen from any side: where the line of sight meets the middle of the wall. */
function pointOnWall(renderer,component,ev){
 const T=renderer.getThree(),g=component.geometry,n=scenePoint(solidAxes(g).y),o=scenePoint(g.origin),r=renderer._renderer.domElement.getBoundingClientRect(),ray=new T.Raycaster();
 renderer._camera.updateMatrixWorld();ray.setFromCamera({x:(ev.clientX-r.left)/r.width*2-1,y:1-(ev.clientY-r.top)/r.height*2},renderer._camera);const normal=new T.Vector3(n.x,n.y,n.z).normalize();
 // Seen from above, the line of sight runs along the wall and the point on the floor is the place.
 if(Math.abs(ray.ray.direction.dot(normal))<.02)return null;const hit=ray.ray.intersectPlane(new T.Plane().setFromNormalAndCoplanarPoint(normal,new T.Vector3(o.x,o.y,o.z)),new T.Vector3());return hit&&modelPoint(hit);
}
export function openShapeTool({kind,host,hud,renderer,getEngine,selected,status}){
 const was=last(kind),{form,hint,problem,root}=toolPanel(host,TITLE[kind],{close:()=>hud().cancel()}),ghost=createModelGhost(renderer),send=(p,isCurrent)=>getEngine().executeAsync(createCommand(CommandTypes.EDIT_SOLIDS,p,{source:'shape-tool'}),{isCurrent});
 const picked=selected?.();if(isShape(picked)&&picked.geometry.kind===kind)Object.assign(was,{heightMm:picked.geometry.heightMm,level:picked.geometry.origin.z,material:picked.attributes.MATERIAL??'',...(kind==='WALL'?{thicknessMm:picked.geometry.thicknessMm}:{})});
 let made=0,points=[],preview=null,start=null,fields={},hover=null;
 const n=(key,label,holder=was)=>{const i=number(form,label,holder[key]);fields[key]=i;i.addEventListener('input',()=>{const v=Number(i.value);if(i.value.trim()!==''&&Number.isFinite(v))holder[key]=v;});return i;},pickOne=(key,label,choices)=>{const s=select(form,label,choices,was[key]);fields[key]=s;s.addEventListener('change',()=>{was[key]=s.value;say();});return s;};
 const count=()=>made?made+' '+(kind==='OPENING'?'opening':TITLE[kind].toLowerCase().replace('extrude','part'))+(made===1?'':'s')+' made. ':'';
 function shapeForm(){
  if(kind==='WALL'){n('heightMm','Height (mm)');n('thicknessMm','Thickness (mm)');pickOne('line','The points are',[['CENTRE','The middle of the wall'],['LEFT','Its left face'],['RIGHT','Its right face']]);}
  else{pickOne('by','Draw',[['BOX','A rectangle, two corners'],['POINTS','An outline, point by point']]);n('heightMm',kind==='SLAB'?'Thickness (mm)':'Height (mm)');}
  n('level',kind==='SLAB'?'Level of the top (mm)':'Level of the foot (mm)');pickOne('material','Material',materialChoices(names,was.material));
  if(kind!=='WALL'){const b=el('button','Close the outline');b.type='button';b.className='edit-plain';b.onclick=()=>void hud().finishPath();form.append(b);fields.close=b;}
 }
 function openingForm(){form.replaceChildren();fields={};pickOne('kind','Kind',OPENING_KINDS.map(k=>[k,OPENING_WORDS[k]]));fields.kind.addEventListener('change',openingForm);const size=was[was.kind];n('widthMm','Width (mm)',size);n('heightMm','Height (mm)',size);if(was.kind!=='DOOR')n('sillMm','Sill height (mm)',size);say();}
 const read=(...keys)=>{for(const k of keys)readNumber(fields[k]);};
 const line=(a,b)=>{if(was.line==='CENTRE')return [a,b];const l=Math.hypot(b.x-a.x,b.y-a.y)||1,s=(was.line==='LEFT'?-1:1)*was.thicknessMm/2,d={x:-(b.y-a.y)/l*s,y:(b.x-a.x)/l*s};return [a,b].map(p=>({...p,x:p.x+d.x,y:p.y+d.y}));};
 function say(){
  if(fields.close)fields.close.hidden=was.by!=='POINTS'||points.length<3;const from=points.at(-1),l=from&&preview?Math.hypot(preview.x-from.x,preview.y-from.y):0;
  hint.textContent=count()+(kind==='OPENING'?hover?.text||(getEngine().getInlineComponents().some(isWall)?'Point at a wall and click.':'Draw a wall first.')
   :kind==='WALL'?!from?'Click the start, or type x,y below.':'Click the next corner, or type @dx,dy. '+(l?'Length '+mm(l)+'. ':'')+'Double-click ends the row.'
   :was.by==='BOX'?!from?'Click the first corner, or type x,y below.':'Click the opposite corner. '+(preview?mm(Math.abs(preview.x-from.x))+' × '+mm(Math.abs(preview.y-from.y)):'')
   :!from?'Click the first corner.':'Click the next corner. '+(l?mm(l)+'. ':'')+(points.length>2?'Click the first corner or double-click to close.':''))+' Esc finishes.';
 }
 function draw(){
  if(kind==='OPENING'){if(hover?.ring)ghost.line([...hover.ring,hover.ring[0]]);else ghost.clear();return;}
  if(!points.length||!preview){ghost.clear();return;}
  if(kind==='WALL'){const [a,b]=line(points.at(-1),preview),l=Math.hypot(b.x-a.x,b.y-a.y);if(l<1){ghost.clear();return;}const d={x:-(b.y-a.y)/l*was.thicknessMm/2,y:(b.x-a.x)/l*was.thicknessMm/2},at=(p,s,z)=>({x:p.x+d.x*s,y:p.y+d.y*s,z:p.z+z}),r=[at(a,1,0),at(b,1,0),at(b,-1,0),at(a,-1,0)],t=r.map(p=>({...p,z:p.z+was.heightMm}));ghost.line([...r,r[0],...t,t[0],t[1],r[1],r[2],t[2],t[3],r[3]]);return;}
  const r=was.by==='BOX'?boxOutline(points[0],preview):[...points,preview];ghost.line([...r,r[0]]);
 }
 function under(pick){
  const all=getEngine().getInlineComponents(),hit=pick.hit?.()?.comp,direct=hit&&all.find(c=>c.id===hit.id&&isWall(c)),p=direct?pointOnWall(renderer,direct,pick.ev)||pick.point:pick.point,wall=!p?null:direct?wallAt([direct],p,{reach:direct.geometry.lengthMm+1e4}):wallAt(all,p,{reach:60});
  if(!wall)return null;const size=was[was.kind],along=openingPlace(wall.component,wall.along(p),size.widthMm);if(along===null)return {text:'This wall is too short for '+mm(size.widthMm)+'.'};
  const g=wall.component.geometry,values=openingValues(was.kind,{alongMm:along,widthMm:size.widthMm,sillMm:was.kind==='DOOR'?0:size.sillMm,heightMm:size.heightMm}),wrong=openingFits(wall.component,values),ring=[[0,0],[1,0],[1,1],[0,1]].map(([a,b])=>localToModel(g,wall.axes,[along+a*size.widthMm,0,values.sillMm+b*size.heightMm]));
  return {wall:wall.component,values,ring,wrong,text:(wrong?wrong+'.':mm(along)+' from the start of the wall, '+mm(g.lengthMm-along-size.widthMm)+' from its end. Click to place.')};
 }
 const outline=()=>kind!=='WALL'&&was.by==='POINTS';
 const owner={
  tool:{WALL:'wall',SLAB:'slab',EXTRUSION:'extrude',OPENING:'opening'}[kind],
  points:list=>kind==='OPENING'?1:outline()?list?.length>3&&same(list[0],list.at(-1))?list.length:Infinity:2,level:()=>was.level||0,
  next:done=>{if(kind!=='WALL')return [];start??=done[0];const end=done.at(-1);if(same(end,start)){start=null;return [];}return [end];},
  finish:kind==='OPENING'||kind==='WALL'?undefined:list=>{if(!outline())return null;const r=list.filter((p,i)=>!i||!same(p,list[i-1]));if(r.length>1&&same(r[0],r.at(-1)))r.pop();return r.length>2?r:null;},
  pick(p){if(kind!=='OPENING')return drawnPoint(renderer,p,was.level||0);hover=under(p);if(hover)hover.at=p.point||hover.ring?.[0]||null;return hover?.at||p.point||null;},
  update(state){points=state.draftPoints||[];preview=state.currentPreviewPoint;if(!points.length)start=null;problem.textContent=(state.errors||[]).join(' ');say();draw();},
  async commit(list,isCurrent){
   let done;
   if(kind==='OPENING'){read('widthMm','heightMm');const h=hover?.at&&same(hover.at,list[0])?hover:under({point:list[0]});if(!h?.wall)throw Error(h?.text||'Click on a wall');if(h.wrong)throw Error(h.wrong);done=await send({operation:'opening',ids:[h.wall.id],openingId:'opening:'+crypto.randomUUID(),values:h.values},isCurrent);hover=null;}
   else{
    read('heightMm','level');const tidy=p=>({x:p.x,y:p.y,z:was.level}),extra={material:was.material};let geometry;
    if(kind==='WALL'){read('thicknessMm');const [a,b]=line(...list.slice(-2).map(tidy));geometry=wallGeometry(a,b,{heightMm:was.heightMm,thicknessMm:was.thicknessMm});}
    else{const ring=(was.by==='BOX'?boxOutline(list[0],list[1]):same(list[0],list.at(-1))?list.slice(0,-1):list).map(tidy);if(was.by==='BOX'&&(Math.abs(ring[2].x-ring[0].x)<1||Math.abs(ring[2].y-ring[0].y)<1))throw Error('Choose two corners that are apart');geometry=outlineGeometry(kind,ring,was.heightMm);}
    done=await send({operation:'add',components:[shapeRecord('shape:'+crypto.randomUUID(),geometry,extra)]},isCurrent);
   }
   if(!done)return false;made++;const list2=getEngine().getInlineComponents();status((kind==='OPENING'?OPENING_WORDS[was.kind]:list2.at(-1).label)+' added · Ctrl+Z undoes it','ok');return true;
  },
  closed(){ghost.clear();root.remove();keepOptions('shape.'+kind.toLowerCase());},
 };
 if(kind==='OPENING')openingForm();else shapeForm();form.addEventListener('input',()=>{say();draw();});
 hud().showPathMode(owner);say();
}
