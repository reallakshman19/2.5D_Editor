// The line number of a pipe ("CW-001"). It belongs to the whole line: its pipes, its fittings and supports, the label that
// they show and their layer in the DXF.
import {componentRecords} from './network-record-index.js';
const UNNAMED='ROUTE-AUTHORED',text=v=>String(v??'').trim(),given=v=>{const line=text(v);return line===UNNAMED?'':line;};
/** The line number that a part shows. A line without one is marked with a word of the app, and that is no line number. */
export const lineNumber=attributes=>given(attributes?.['PIPELINE-REFERENCE']);
export const routeLineNumber=route=>given(route?.spec?.pipeline||route?.spec?.pipelineRef);
/** Fittings and supports that are kept beside the lines they belong to. */
export const partsOfLines=(components,ids)=>[...new Set(ids.flatMap(id=>componentRecords(components||[]).owned.get(id)||[]))];
const bare=({pipeline,pipelineRef,...rest}={})=>rest,isNamed=o=>Boolean(o?.pipeline||o?.pipelineRef);
/** A copy of the line with the number, or without one when the value is empty. Parts of the line lose names of their own, so that they follow it. */
export function withLineNumber(route,value){
 const line=text(value).replace(/\s+/g,' '),named=o=>({...bare(o),...(line?{pipeline:line}:{})});if(line.length>80)throw Error('A line number has at most 80 characters');
 return {...route,spec:named(route.spec),...(route.specTemplateId?{specOverrides:named(route.specOverrides)}:{}),...(route.engineering?.some(e=>isNamed(e.payload))?{engineering:route.engineering.map(e=>isNamed(e.payload)?{...e,payload:bare(e.payload)}:e)}:{})};
}
/** A part beside the line, with the number of the line. */
export function onLine(component,route){
 const line=routeLineNumber(route)||UNNAMED,source=component.metadata?.source;
 return {...component,attributes:{...component.attributes,'PIPELINE-REFERENCE':line},...(isNamed(source)?{metadata:{...component.metadata,source:{...bare(source),pipelineRef:line}}}:{})};
}
