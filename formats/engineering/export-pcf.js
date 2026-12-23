import {normalizeRuntimeSettings} from '../../core/engineering/runtime-settings.js';
import {writeEngineeringPcf,writeEngineeringPcfBytes,writeEngineeringPcfChunks} from '../pcf/engineering-pcf-writer.js';
import {makeEditablePcfProject} from '../pcf/editable-pcf-project.js';
import {buildEngineeringExportGraph} from './export-graph.js';
function prepare(snapshot){
 const warnings=[],editable=makeEditablePcfProject(snapshot,warnings);
 return {graph:buildEngineeringExportGraph({...snapshot,mirrorEngineeringAttributes:false}),editable,warnings};
}
function resultFor(result,extraWarnings){
 const warnings=[...result.warnings,...extraWarnings];
 return {...result,warnings,filename:'engineering.pcf',mime:'text/plain',warning:'PCF component conversion; '+warnings.length+' warnings. Use native project for full editable fidelity.'};
}
export function serializeEngineeringPcf(snapshot){
 const {graph,editable,warnings}=prepare(snapshot);
 return resultFor(writeEngineeringPcf(graph,editable),warnings);
}
export function serializeEngineeringPcfFile(snapshot,chunkBlocks,{parts=false}={}){
 const configured=normalizeRuntimeSettings(snapshot.policy);if(chunkBlocks===undefined)chunkBlocks=configured.nativePcfChunkBlocks;
 const {graph,editable,warnings}=prepare(snapshot);
 return resultFor((parts?writeEngineeringPcfChunks:writeEngineeringPcfBytes)(graph,chunkBlocks,editable),warnings);
}
