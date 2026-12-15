import {DxfTokenStream} from '../../formats/dxf/parser/dxf-token-stream.js';
/** Pure acquisition service. It never opens or writes a CAD document. */
export function prepareNativeSource(source,progress=()=>{}){
 const stream=new DxfTokenStream(source,{defer:true});let phase;
 for(const step of stream.prepareSteps())if(step.phase!==phase){phase=step.phase;progress(step);}
 progress({phase:'Packing prepared source'});return stream.preparedPacket();
}
export function attachSourcePreparationHost({listen,post}){
 listen(({source})=>{try{
  const packet=prepareNativeSource(source,progress=>post({progress}));
  post({packet},[packet.bytes.buffer,packet.spans.buffer]);
 }catch(error){post({error:error.message});}});
}
