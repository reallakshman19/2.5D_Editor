import {DxfBlock} from '../../formats/dxf/model/dxf-block.js';
import {GripEditCommand as PointerGripEditCommand} from '../../core/grips/grip-edit-command.js';
import * as Commands from '../../core/commands/cad/index.js';
import {DxfEntity} from '../../formats/dxf/model/dxf-entity.js';
const pick=(c,keys)=>Object.fromEntries(keys.split(' ').map(k=>[k,c[k]]));
const params=(keys)=>c=>[pick(c,keys)];
const args=(keys)=>c=>keys.split(' ').map(k=>c[k]);
const registry={
 PointerGripEditCommand:params('entityId grip newPosition basePosition'),
 MoveEntitiesCommand:args('entityIds dx dy dz'),CopyEntitiesCommand:args('sourceEntityIds dx dy dz'),
 Rotate3DEntitiesCommand:args('entityIds basePoint axis angleDeg'),RotateEntitiesCommand:args('entityIds basePoint angleDeg'),ScaleEntitiesCommand:c=>[c.entityIds,c.basePoint,{x:c.sx,y:c.sy,z:c.sz}],
 MirrorEntitiesCommand:c=>[c.entityIds,c.point1,c.point2,{eraseSource:c.eraseSource}],
 DeleteEntitiesCommand:args('entityIds'),ChangeLayerCommand:args('entityIds targetLayer'),ChangePropertiesCommand:args('entityIds properties'),
 EditTextCommand:args('entityId updates'),GripEditCommand:args('entityId gripKey newPoint'),EditGeometryCommand:args('entityId updates'),
 AddEntityCommand:c=>{if(c.ensureBlock?.create)throw Error('Executable block factory cannot cross worker transport');return [entityWire(c.entity),{...(c.ensureBlock?{ensureBlock:{name:c.ensureBlock.name,block:blockWire(c.ensureBlock.block)}}:{}),...(c.nativeCopySource?{nativeCopySource:c.nativeCopySource}:{})}];},
 SetLayerStateCommand:args('changes description'),
 CreateLayerCommand:c=>[{name:c.layerName,colorIndex:c.colorIndex,lineType:c.lineType,lineWeight:c.lineWeight}],
 TrimEntitiesCommand:params('entityId cuttingEdgeIds clickPoint'),ExtendEntitiesCommand:params('entityId boundaryEdgeIds pickPoint'),
 BreakEntityCommand:params('entityId point1 point2'),OffsetCommand:params('entityId distance sidePoint'),FilletCommand:params('entity1Id entity2Id radius'),
 ChamferCommand:params('entity1Id entity2Id dist1 dist2'),ExplodeCommand:args('entityIds'),JoinCommand:args('entityIds'),
 AutoTeeCommand:params('headerId branchId splitHeader insertSymbol blockName'),AutoBendPolylineCommand:params('entityId vertexIndex radius'),
 MatchPropertiesCommand:args('sourceEntityId targetEntityIds options'),ArrayEntitiesCommand:args('sourceEntityIds params'),
 CreateBlockCommand:args('blockName entityIds basePoint options'),
 EditInsertAttributesCommand:args('entityId updates'),CreateAttributeDefinitionCommand:args('entityId options'),
 BooleanRegionCommand:args('leftIds rightIds operation options'),
 CompositeCadCommand:c=>[c.commands.map(encodeCommand),c.name,c.description]
};
function entityWire(e){if(e.source?.rawTags?.length||e.attributes?.subEntities?.length||e.attributes?.attribs?.length)throw Error('Worker AddEntity requires a generated standalone entity');return pick(e,'type layerId space layoutId ownerHandle style geometry attributes');}
function blockWire(b){if(!b||b.handle||b.source?.headerRawTags?.length||b.source?.endBlkRawTags?.length)throw Error('Worker block definition must be newly generated');return {...pick(b,'name layerId basePoint flags isAnonymous hasAttributes'),entities:b.entities.map(entityWire)};}
/** Transfer only constructor operands, not mutable history or source token streams. */
export function encodeCommand(command){
 const type=command instanceof PointerGripEditCommand?'PointerGripEditCommand':command?.constructor?.name,encode=Object.hasOwn(registry,type)?registry[type]:null;
 if(!encode)throw Error('Unsupported worker command: '+type);
 const values=encode(command);
 return {type,args:values,transactionId:command.transactionId??null};
}
export function decodeCommand(wire){
 if(!wire||!Object.hasOwn(registry,wire.type)||!Array.isArray(wire.args))throw Error('Invalid worker command descriptor');
 const C=wire.type==='PointerGripEditCommand'?PointerGripEditCommand:Commands[wire.type],a=[...wire.args];
 if(wire.type==='CompositeCadCommand')a[0]=a[0].map(decodeCommand);
 if(wire.type==='AddEntityCommand'){a[0]=new DxfEntity({...a[0],state:{modified:true,generated:true}});const b=a[1]?.ensureBlock?.block;if(b)a[1].ensureBlock.block=new DxfBlock({...b,entities:b.entities.map(e=>new DxfEntity(e))});}
 const c=new C(...a);if(wire.transactionId)c.transactionId=wire.transactionId;return c;
}
