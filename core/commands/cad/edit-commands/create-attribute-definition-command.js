import {CadCommand} from '../cad-command.js';
import {ChangeSet} from '../change-set.js';
import {DxfEntity} from '../../../../formats/dxf/model/dxf-entity.js';
import {validateNativeEntity} from '../../../../formats/dxf/writer/dxf-record-writer.js';
import {replaceBlockDefinition} from './block-definition-replacement.js';
const single=value=>typeof value==='string'&&!/[\r\n\0]/.test(value);
export class CreateAttributeDefinitionCommand extends CadCommand{
 constructor(entityId,options){super({name:'CREATE_ATTRIBUTE_DEFINITION',description:'Author shared block attribute definition'});this.entityId=entityId;this.options=structuredClone(options);this._before=null;}
 validateOperands(doc){
  const root=doc.getEntity(this.entityId),o=this.options||{},b=doc.getBlock(root?.attributes?.blockName);
  if(root?.type!=='INSERT'||!b||String(b.name).startsWith('*')||/^CAD_AFFINE_/i.test(b.name))throw Error('Select an INSERT of an ordinary shared block definition');
  if(doc.blockRecords.filter(x=>x.name.toUpperCase()===b.name.toUpperCase()).length!==1)throw Error('Ambiguous shared block definition; source retained');
  if(o.blockName!==b.name)throw Error('Selected shared block has changed');
  if(!single(o.tag)||!o.tag.trim()||/[\s=]/.test(o.tag))throw Error('Enter an explicit attribute tag without spaces');
  if(b.entities.some(e=>e.type==='ATTDEF'&&!e.state.deleted&&String(e.attributes.tag).toUpperCase()===o.tag.toUpperCase()))throw Error('Attribute definition already exists');
  if(!['x','y','z'].every(k=>Number.isFinite(o.position?.[k]))||!Number.isFinite(o.height)||o.height<=0||!Number.isFinite(o.rotation))throw Error('Enter explicit block-local XYZ, positive text height and rotation');
  if(!single(o.text)||!single(o.prompt))throw Error('Enter single-line default value and prompt');
  if(!single(o.styleName)||!o.styleName||o.styleName.toUpperCase()!=='STANDARD'&&!doc.tables.textStyles.getRecord(o.styleName))throw Error('Select an existing text style');
  if(!single(o.layerId)||!o.layerId||o.layerId!=='0'&&!doc.getLayer(o.layerId))throw Error('Select an existing layer');
  if(doc.getLayer(o.layerId)?.locked||doc.getLayer(o.layerId)?.frozen)throw Error('Selected definition layer is locked or frozen');
 }
 execute(doc){
  this.validate(doc);const o=this.options,b=doc.getBlock(o.blockName);this._before=b;
  const handle=doc.handles.allocate(),owner=doc.tables.blockRecords.getRecord(b.name)?.handle||b.ownerHandle||null;
  const def=new DxfEntity({id:doc.id+':committed:'+handle,handle,ownerHandle:owner,type:'ATTDEF',layerId:o.layerId,geometry:{insertionPoint:{...o.position},extrusion:{x:0,y:0,z:1}},attributes:{tag:o.tag,text:o.text,prompt:o.prompt,height:o.height,rotation:o.rotation,styleName:o.styleName,flags:0},state:{generated:true,modified:true}});
  def.documentId=doc.id;validateNativeEntity(def,doc);
  const next=Object.assign(Object.create(Object.getPrototypeOf(b)),b,{entities:[...b.entities,def],flags:b.flags|2,hasAttributes:true});replaceBlockDefinition(doc,next);
  const cs=new ChangeSet(this.name);cs.addResource('block',b.name);cs.addAdded(def);this.executed=true;return cs;
 }
 undo(doc){const cs=new ChangeSet('UNDO_'+this.name),current=doc.getBlock(this.options.blockName);if(this._before){const added=current.entities.filter(e=>!this._before.entities.includes(e));replaceBlockDefinition(doc,this._before);for(const e of added)cs.addDeleted(e);cs.addResource('block',current.name);}this.executed=false;return cs;}
}
