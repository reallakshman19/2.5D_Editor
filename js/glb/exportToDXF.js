import {serializeEngineeringExport} from '../../formats/engineering/export-snapshot.js';
import {capabilities} from '../capabilities/capability-registry.js';
function download(result,filename){
 const url=URL.createObjectURL(new Blob([result.text],{type:result.mime})),a=document.createElement('a');
 a.href=url;a.download=filename||result.filename;document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
 capabilities.ready('dxf-export');
 return result;
}
// Compatibility entry points use the same generated conversion contract.
export function exportCegToDXF(graph,filename='scene-ceg.dxf'){return download(serializeEngineeringExport('dxf',{asShown:true,sourceGraph:graph}),filename);}
export function exportToDXF(components,filename='scene.dxf'){return download(serializeEngineeringExport('dxf',{asShown:true,sourceComponents:components}),filename);}
