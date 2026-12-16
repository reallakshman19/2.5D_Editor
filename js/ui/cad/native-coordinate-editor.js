import {nativeCoordinateCreate,nativeCoordinateModify} from './native-coordinate-commands.js';
import {listNamedBlockDefinitions} from '../../../formats/dxf/model/block-registry.js';
import {CadInsertController} from '../../renderer/cad-insert-controller.js';
const el=(t,s)=>{const n=document.createElement(t);if(s)n.textContent=s;return n;};
export const NATIVE_COORDINATE_MODIFY=['SCALE','MIRROR','ARRAY','STRETCH','BREAK','JOIN','EXPLODE','MATCHPROP','TRIM','EXTEND','OFFSET','FILLET','CHAMFER','AUTO-BEND','AUTO-TEE'];
const GUIDE=['LINE','POLYLINE','SPLINE','RECTANGLE','POLYGON','ELLIPSE','CIRCLE','ARC'],ANN=['DIM_LINEAR','DIM_ALIGNED','DIM_RADIUS','MTEXT','LEADER','HATCH'];
export function openNativeCoordinateEditor(host,session,{tool,ids=[],isCurrent,commit,onChange,onResult}){
 const doc=session.document,revision=doc.revision,root=el('section');root.setAttribute('aria-label','Native '+tool+' coordinates');root.append(el('h3','Native '+tool+' · drawing units'));host.append(root);
 const fields={},add=(k,label,type='number')=>{const l=el('label',label+' '),n=el(type==='textarea'?'textarea':'input');if(type!=='textarea')n.type=type;if(type==='number')n.step='any';n.setAttribute('aria-label',label);l.append(n);root.append(l);fields[k]=n;return n;};
 const choose=(k,label,rows)=>{const l=el('label',label+' '),n=el('select');n.setAttribute('aria-label',label);const z=el('option','Choose');z.value='';n.append(z);for(const [v,t] of rows){const o=el('option',t);o.value=v;n.append(o);}l.append(n);root.append(l);fields[k]=n;return n;};
 const point=(k,label)=>add(k,label+' X,Y,Z','text'),number=(k,label)=>add(k,label);
 const create=GUIDE.includes(tool)||ANN.includes(tool),insert=['VALVE','FLANGE','TEE','SUPPORT','BLOCK'].includes(tool);
 if(create){add('points','XYZ per line','textarea');if(tool==='POLYGON')number('sides','Polygon sides');if(ANN.includes(tool)&&tool!=='HATCH')number('height','Text height');if(['MTEXT','LEADER'].includes(tool))add('text','Text','textarea');}
 if(insert){point('point','Insertion');number('rotation','Rotation degrees');if(tool==='BLOCK'){choose('blockName','Named block',listNamedBlockDefinitions(doc).map(b=>[b.name,b.name]));number('scale','Uniform scale');}}
 if(['SCALE','MIRROR','STRETCH','BREAK','TRIM','EXTEND','OFFSET'].includes(tool))point('point',tool==='SCALE'?'Pivot':tool==='MIRROR'?'Mirror first point':'Point');
 if(tool==='SCALE')number('factor','Scale factor');if(tool==='MIRROR'){point('secondPoint','Mirror second point');choose('keepOriginals','Keep originals',[['yes','Yes'],['no','No']]);}
 if(tool==='ARRAY')for(const k of ['rows','cols','rowSpacing','colSpacing'])number(k,k);
 if(tool==='STRETCH')choose('endpoint','Endpoint',[['0','Start'],['1','End']]);
 if(['MATCHPROP','TRIM','EXTEND','FILLET','CHAMFER','AUTO-TEE'].includes(tool))choose('otherId',tool==='MATCHPROP'?'Style source':'Other source entity',doc.entities.filter(e=>!ids.includes(e.id)&&!e.state?.deleted).map(e=>[e.id,e.type+' '+(e.handle||e.id)]));
 if(tool==='OFFSET')number('distance','Offset distance');if(['FILLET','AUTO-BEND'].includes(tool))number('radius','Radius');if(tool==='CHAMFER'){number('distance1','First setback');number('distance2','Second setback');}if(tool==='AUTO-BEND')number('vertexIndex','Interior vertex index');if(tool==='AUTO-TEE'){choose('splitHeader','Split header',[['yes','Yes'],['no','No']]);choose('insertSymbol','Insert symbol',[['yes','Yes'],['no','No']]);}
 const xyz=s=>{const a=s.trim().split(/[ ,;]+/).map(Number);if(a.length!==3||!a.every(Number.isFinite))throw Error('Enter finite X,Y,Z');return {x:a[0],y:a[1],z:a[2]};};
 const read=()=>Object.fromEntries(Object.entries(fields).map(([k,n])=>{const v=n.value;if(!v.trim())throw Error('Enter '+k);return [k,n.type==='number'||k==='endpoint'?Number(v):['keepOriginals','splitHeader','insertSymbol'].includes(k)?v==='yes':['point','secondPoint'].includes(k)?xyz(v):k==='points'?v.trim().split(/\n/).map(xyz):v];}));
 const apply=el('button','Apply native '+tool.toLowerCase());apply.type='button';root.append(apply);let busy=false;const live=()=>root.isConnected&&isCurrent()&&session.document===doc&&doc.revision===revision;
 apply.onclick=async()=>{if(busy||!live())return;busy=true;try{const v=read();if(insert){const controller=new CadInsertController({cadSession:session});if(tool==='BLOCK'&&!(v.scale>0))throw Error('Enter positive uniform scale');const result=await (tool==='BLOCK'?controller.insertBlock(v.blockName,v.point,v.rotation,v.scale):controller.insertComponent(tool,v.point,v.rotation));if(!result)throw Error('No source block or symbol inserted');}else{const cmd=create?nativeCoordinateCreate(tool,v.points,v,session.activeLayer||'0'):nativeCoordinateModify(tool,ids,v,doc);cmd.validate(doc);await commit(cmd);}if(root.isConnected){onResult({kind:'notice',message:'Native '+tool+' committed to shared DXF history'});onChange();}}catch(e){if(root.isConnected)onResult({kind:'error',message:e.message});}finally{busy=false;}};
 return ()=>root.remove();
}
