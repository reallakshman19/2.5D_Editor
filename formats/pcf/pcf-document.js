// Rebuild the parts of a PCF around its components: header, non-component records, materials.
const DEFAULT_HEADER=['ISOGEN-FILES','UNITS-BORE MM','UNITS-CO-ORDS MM','UNITS-WEIGHT KGS'];
const keyOf=line=>line.trim().split(/\s+/)[0];
// Imported header lines stay exactly as they were read. Only missing declarations are added.
export function pcfHeader(document,{bolts=false}={}){
 const source=document?.headerLines||[],keys=new Set(source.map(keyOf)),missing=k=>!keys.has(keyOf(k));
 const added=[...DEFAULT_HEADER.slice(1),...(bolts?['UNITS-BOLT-DIA MM','UNITS-BOLT-LENGTH MM']:[])].filter(missing);
 if(!source.length)return [DEFAULT_HEADER[0],...added];
 const at=source.findIndex(l=>keyOf(l)==='ISOGEN-FILES')+1;
 return [...(at?source.slice(0,at):[DEFAULT_HEADER[0]]),...added,...source.slice(at)];
}
// Records keep their place between the imported components. A deleted neighbour does not delete them.
export function* pendingRecords(document,state,beforeIndex=Infinity){
 const records=document?.records||[];
 while(state.next<records.length&&records[state.next].after<=beforeIndex)yield records[state.next++].lines.join('\n')+'\n';
}
export function pcfMaterials(document,items){
 const source=document?.materials||[],known=new Set(source.filter(l=>keyOf(l)==='ITEM-CODE').map(l=>l.trim().replace(/^ITEM-CODE\s*/,'')));
 const added=[...items].filter(([code])=>!known.has(code)).flatMap(([code,description])=>['ITEM-CODE '+code,'    DESCRIPTION '+description]);
 if(!source.length&&!added.length)return null;
 return [...(source.length?source:['MATERIALS']),...added].join('\n')+'\n';
}
