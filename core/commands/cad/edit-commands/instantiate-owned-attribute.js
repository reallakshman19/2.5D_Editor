import {DxfEntity} from '../../../../formats/dxf/model/dxf-entity.js';
import {createInsertTransform,occurrenceWorldMatrix} from '../../../../formats/dxf/render/dxf-block-renderer.js';
import {affinePoint,affineVector,ocsAffine,inverseOcsPoint,cross3,dot3,multiplyAffine} from '../../../../geometry/cad/affine3d.js';
import {validateNativeEntity} from '../../../../formats/dxf/writer/dxf-record-writer.js';
const norm=p=>Math.hypot(p.x,p.y,p.z),scale=(p,s)=>({x:p.x*s,y:p.y*s,z:p.z*s});
const rad=d=>d*Math.PI/180,deg=r=>r*180/Math.PI;
const tagOf=e=>String(e.attributes?.tag||'').toUpperCase();
/** Resolve a unique owned value or an actual nonconstant ATTDEF.
 * Missing/ambiguous source definitions cannot supply placement or font data.
 * Never insert an arbitrary tag or edit a shared definition implicitly.
 */
export function resolveAttributeTarget(owner,doc,tag){
 const key=String(tag).trim().toUpperCase(),existing=(owner.attributes.attribs||[]).filter(a=>!a.state?.deleted&&tagOf(a)===key);
 if(existing.length===1)return {entity:existing[0]};
 if(existing.length>1)throw Error('Ambiguous owned attribute: '+tag+'; source retained');
 const block=doc.getBlock(owner.attributes.blockName),defs=(block?.entities||[]).filter(e=>e.type==='ATTDEF'&&!e.state?.deleted&&tagOf(e)===key);
 if(defs.length!==1)throw Error(defs.length?'Ambiguous ATTDEF '+tag+'; source retained':'No ATTDEF '+tag+' in this block; define tag, location and text height explicitly before creating an instance. Source retained.');
 if(defs[0].attributes.flags&2)throw Error('Constant ATTDEF '+tag+' belongs to the shared block definition; source retained');
 if((owner.attributes.rows??1)!==1||(owner.attributes.columns??1)!==1)throw Error('Array INSERT shares one attribute sequence; select an individual INSERT or edit its definition explicitly. Source retained.');
 return {definition:defs[0],block};
}
/** Express the placed text basis in its own OCS. The transformed baseline
 * and slanted up-vector determine height, width, rotation and obliquity;
 * no guessed position or font size. Reflection is carried by the new normal.
 */
export function placedAttributeSpec(owner,definition,block,text){
 const a=definition.attributes,g=definition.geometry,ig=owner.geometry;
 if(!(Number.isFinite(a.height)&&a.height>0))throw Error('ATTDEF has no valid text height; source retained');
 const matrix=occurrenceWorldMatrix(createInsertTransform(ig.insertionPoint,ig.scale,ig.rotation,ig.extrusion),block.basePoint);
 const m=multiplyAffine(matrix,ocsAffine(g.extrusion)),r=rad(a.rotation??0),sh=Math.tan(rad(a.obliqueAngle??0));
 const width=Number(a.widthFactor??1),flags=Number(a.textGenFlags??0);
 if(!(width>0)||!Number.isFinite(sh))throw Error('Invalid ATTDEF text basis; source retained');
 const ux={x:Math.cos(r),y:Math.sin(r),z:0},uy={x:-Math.sin(r),y:Math.cos(r),z:0};
 const u=affineVector(ux,m),v=affineVector(uy,m),up={x:v.x+sh*u.x,y:v.y+sh*u.y,z:v.z+sh*u.z};
 const len=norm(u),n0=cross3(u,v),nlen=norm(n0);
 if(!(len>0&&nlen>0))throw Error('Degenerate INSERT text transform; source retained');
 const n=scale(n0,1/nlen),axis=scale(u,1/len),vertical=cross3(n,axis),hs=dot3(up,vertical);
 if(!(hs>0&&Number.isFinite(hs)))throw Error('Invalid placed text height; source retained');
 const ocs=ocsAffine(n),xaxis=inverseOcsPoint(axis,ocs),point=p=>p?inverseOcsPoint(affinePoint(p,m),ocs):null;
 // Existing mirror flags still apply in the placed plane. For a backwards
 // glyph, the layout shears before mirroring, so adjust shear accordingly.
 const mirrorX=flags&2?-1:1,mirrorY=flags&4?-1:1;
 const actualShear=(dot3(v,axis)*mirrorY/(mirrorX)+sh*len)/hs;
 return {geometry:{insertionPoint:point(g.insertionPoint),alignmentPoint:point(g.alignmentPoint),extrusion:n},
  attributes:{...a,text,tag:a.tag,height:a.height*hs,widthFactor:width*len/hs,rotation:deg(Math.atan2(xaxis.y,xaxis.x)),obliqueAngle:deg(Math.atan(actualShear))},
  style:{...definition.style},layerId:definition.layerId||'0'};
}
export function instantiateOwnedAttribute(owner,definition,block,text,doc,identity={}){
 const spec=placedAttributeSpec(owner,definition,block,text),handle=identity.handle||doc.handles.allocate();
 const child=new DxfEntity({...spec,id:doc.id+':committed:'+handle,handle,ownerHandle:owner.handle,type:'ATTRIB',space:owner.space,layoutId:owner.layoutId,state:{generated:true,modified:true}});
 delete child.attributes.prompt;child.documentId=doc.id;
 validateNativeEntity(child,doc);return child;
}
