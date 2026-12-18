import {requireDwg,sha256} from '../../formats/dwg/probe.js';
const hex=value=>typeof value==='bigint'?value.toString(16).toUpperCase():null;
// Explicit reader-only fallback, never used to claim binary encoding.
export async function readOnlyDwg(bytes,createModule){
  const version=requireDwg(bytes),sourceSha256=await sha256(bytes),started=performance.now();
  const m=await createModule(),issues=[{code:'READER_ONLY',stage:'capability',outcome:'unknown',message:'Native writer not installed; original and Export DXF remain available'}];
  let ptr=0;
  try{
    m.FS.writeFile('input.dwg',new Uint8Array(bytes));
    const r=m.dwg_read_file('input.dwg');ptr=r.data;
    if(!ptr||r.error>=128)throw Error('Binary DWG decode failed: '+r.error);
    if(r.error)issues.push({code:'CODEC_FLAGS',stage:'read',outcome:'unknown',message:String(r.error)});
    const objects=[];
    for(let i=0,n=m.dwg_get_num_objects(ptr);i<n;i++){
      const obj=m.dwg_get_object(ptr,i),type=m.dwg_object_get_dxfname(obj),entity=m.dwg_object_get_supertype(obj)===0;
      const handleHex=hex(m.dwg_object_get_handle_object(obj).value);
      let ownerHex=null,space='object';
      if(entity){
        const e=m.dwg_object_to_entity(obj),mode=m.dwg_object_entity_get_entmode(e);
        const owner=m.dwg_object_entity_get_ownerhandle_object(e);
        ownerHex=hex(owner.absolute_ref);
        space=mode===2?'model':mode===1?'paper':'owned';
        if(ownerHex==='0'&&(mode===1||mode===2)){
          const block=mode===2?m.dwg_model_space_object(ptr):m.dwg_paper_space_object(ptr);
          if(block)ownerHex=hex(m.dwg_object_get_handle_object(block).value);
        }
      }
      objects.push({handleHex,ownerHex,type,entity,space});
    }
    const code=m.dwg_write_dxf('input.dwg','output.dxf');
    if(code>=128)throw Error('DWG projection failed: '+code);
    if(code)issues.push({code:'CODEC_FLAGS',stage:'projection',outcome:'unknown',message:String(code)});
    const projection=m.FS.readFile('output.dxf');
    return {version,sourceSha256,inventory:{units:null,objects},projection,issues,readerOnly:true,elapsedMs:performance.now()-started};
  }finally{
    if(ptr)m.dwg_free(ptr);
    for(const p of ['input.dwg','output.dxf'])try{m.FS.unlink(p);}catch{}
  }
}
