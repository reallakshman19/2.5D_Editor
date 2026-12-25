import {exportDwf3dFromUxml} from '../../formats/dwf/export-dwf.js';
import {writeDwf} from '../../formats/dwf/write-dwf.js';
function bySchema({uxml,...options}){const {bytes,schemaName,reconciliation,warnings}=exportDwf3dFromUxml(uxml,options);return {bytes,schemaName,reconciliation,warnings};}
self.onmessage=({data})=>{
 try{const result=data.uxml?bySchema(data):writeDwf(data);self.postMessage({result},[result.bytes.buffer]);}
 catch(e){self.postMessage({error:e.message});}
};
