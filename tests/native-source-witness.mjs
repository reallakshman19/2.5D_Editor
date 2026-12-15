import {DxfDocumentWriter} from '../formats/dxf/writer/dxf-document-writer.js';
const tokenValue=(key,value)=>value&&typeof value==='object'&&'stream' in value&&'code' in value&&'valueStart' in value?{code:value.code,value:value.value,start:value.start,end:value.end}:value;
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',value))).map(x=>x.toString(16).padStart(2,'0')).join('');
/** Compare actual writer bytes and semantic records; do not serialize the owning token stream. */
export async function nativeSourceWitness(s,{selection=true}={}){
 const doc=s.document;if(!doc)return null;
 const entities=[...doc.entityIndex.values()].map(e=>({id:e.id,handle:e.handle,type:e.type,ownerHandle:e.ownerHandle,layerId:e.layerId,space:e.space,layoutId:e.layoutId,definitionId:e.definitionId,geometry:e.geometry,attributes:e.attributes,style:e.style,state:e.state,source:e.source}));
 const semantic=JSON.stringify(entities,tokenValue),bytes=DxfDocumentWriter.writeBytes(doc);
 return {id:doc.id,revision:doc.revision,contentStateId:doc.contentStateId,count:doc.entities.length,semanticDigest:await digest(new TextEncoder().encode(semantic)),byteDigest:await digest(bytes),undo:s.commandHistory.undoCount,redo:s.commandHistory.redoCount,dirty:s.isDirty(),...(selection?{selected:s.selectionManager.getIds()}: {})};
}
