// Use existing native DXF commands; coordinates are in the document's drawing units.
import {DxfEntity} from '../../../formats/dxf/model/dxf-entity.js';
import {AddEntityCommand,CompositeCadCommand,ScaleEntitiesCommand,MirrorEntitiesCommand,ArrayEntitiesCommand,EditGeometryCommand,BreakEntityCommand,JoinCommand,ExplodeCommand,MatchPropertiesCommand,TrimEntitiesCommand,ExtendEntitiesCommand,OffsetCommand,FilletCommand,ChamferCommand,AutoBendPolylineCommand,AutoTeeCommand} from '../../../core/commands/cad/index.js';
import {createPathGuide} from '../../../geometry/engineering-path-guide.js';
import {createClosedPlanarGuide} from '../../../geometry/engineering-planar-guide.js';
import {createPlanarConicGuide} from '../../../geometry/engineering-conic-guide.js';
import {createGuideAnnotation} from '../../../geometry/engineering-guide-annotation.js';
const deg=a=>((a*180/Math.PI)%360+360)%360,finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const make=(type,layerId,geometry,attributes={})=>new DxfEntity({type,layerId,geometry,attributes});
export function nativeCoordinateCreate(kind,points,options,layer){
 if(!points.every(finite))throw Error('Enter finite drawing coordinates');
 let rows=[];
 if(['LINE','POLYLINE','SPLINE'].includes(kind)){const b=createPathGuide(kind,points);
  if(kind==='LINE')rows=[make('LINE',layer,{start:b.definition[0],end:b.definition[1]})];
  else if(kind==='SPLINE')rows=[make('SPLINE',layer,b.spline,{flags:0})];
  else rows=[make('POLYLINE',layer,{vertices:(b.closed?b.definition.slice(0,-1):b.definition).map(p=>({...p,flags:32})),closed:b.closed},{flags:8})];
 }else if(['RECTANGLE','POLYGON'].includes(kind)){const b=createClosedPlanarGuide(kind,points,options);rows=[make('POLYLINE',layer,{vertices:b.vertices.map(p=>({...p,flags:32})),closed:true},{flags:8})];}
 else if(['CIRCLE','ARC','ELLIPSE'].includes(kind)){const b=createPlanarConicGuide(kind,points),g={center:b.center,extrusion:b.normal};rows=[make(kind,layer,kind==='ELLIPSE'?{...g,majorAxis:b.majorAxis,ratio:b.ratio,startParam:b.startAngle,endParam:b.startAngle+b.sweep}:{...g,radius:b.radius,...(kind==='ARC'?{startAngle:deg(b.startAngle),endAngle:deg(b.startAngle+b.sweep)}:{})})];}
 else{const b=createGuideAnnotation(kind,points,options);
  if(kind==='HATCH')rows=[make('HATCH',layer,{boundaries:[{kind:'polyline',closed:true,points:b.boundary}],elevation:b.boundary[0].z},{isSolid:true,patternName:'SOLID',associative:false})];
  else {if(kind==='LEADER')rows.push(make('LEADER',layer,{vertices:b.definition}));else for(const [a,z] of b.segments)rows.push(make('LINE',layer,{start:a,end:z}));
   rows.push(make('MTEXT',layer,{insertionPoint:b.labelPoint,directionVector:{x:1,y:0,z:0},extrusion:{x:0,y:0,z:1}},{text:b.text,height:b.height}));}
 }
 const commands=rows.map(e=>new AddEntityCommand(e));return commands.length===1?commands[0]:new CompositeCadCommand(commands,'ADD_COORDINATE_ANNOTATION');
}
export function nativeCoordinateModify(tool,ids,input,doc){
 const id=ids.at(-1),other=input.otherId,point=input.point;if(!id)throw Error('Select native geometry');
 if(tool==='SCALE')return new ScaleEntitiesCommand(ids,point,input.factor);
 if(tool==='MIRROR')return new MirrorEntitiesCommand(ids,point,input.secondPoint,{eraseSource:!input.keepOriginals});
 if(tool==='ARRAY')return new ArrayEntitiesCommand(ids,{mode:'RECT',rows:input.rows,cols:input.cols,rowSpacing:input.rowSpacing,colSpacing:input.colSpacing});
 if(tool==='BREAK')return new BreakEntityCommand({entityId:id,point1:point});
 if(tool==='JOIN')return new JoinCommand(ids);
 if(tool==='EXPLODE')return new ExplodeCommand(ids);
 if(tool==='MATCHPROP')return new MatchPropertiesCommand(other,ids);
 if(tool==='TRIM')return new TrimEntitiesCommand({entityId:id,cuttingEdgeIds:[other],clickPoint:point});
 if(tool==='EXTEND')return new ExtendEntitiesCommand({entityId:id,boundaryEdgeIds:[other],pickPoint:point});
 if(tool==='OFFSET')return new OffsetCommand({entityId:id,distance:input.distance,sidePoint:point});
 if(tool==='FILLET')return new FilletCommand({entity1Id:id,entity2Id:other,radius:input.radius});
 if(tool==='CHAMFER')return new ChamferCommand({entity1Id:id,entity2Id:other,dist1:input.distance1,dist2:input.distance2});
 if(tool==='AUTO-BEND')return new AutoBendPolylineCommand({entityId:id,vertexIndex:input.vertexIndex,radius:input.radius});
 if(tool==='AUTO-TEE')return new AutoTeeCommand({headerId:id,branchId:other,splitHeader:input.splitHeader,insertSymbol:input.insertSymbol});
 if(tool==='STRETCH'){const e=doc.getEntity(id);if(e?.type!=='LINE')throw Error('Coordinate stretch selects a native LINE endpoint; other entities use native grips');if(![0,1].includes(input.endpoint))throw Error('Choose endpoint 0 or 1');return new EditGeometryCommand(id,{[input.endpoint===0?'start':'end']:point});}
 throw Error('Unsupported native coordinate command '+tool);
}
