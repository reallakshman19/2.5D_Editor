// File/document records and transport extensions are not engineering properties.
// Keep source text in raw attributes, but never feed envelopes back into themselves.
export const PCF_EDITABLE_PROJECT = 'ENGINEERING-EDITABLE-PROJECT';
const transport = new Set(['END-POINT','CO-ORDS','CENTRE-POINT','BRANCH1-POINT','BORE',
 'ENGINEERING-ID','ENGINEERING-GEOMETRY','ENGINEERING-ATTRIBUTES','ENGINEERING-ENDPOINT-ROLES',
 'ENGINEERING-COMPONENT-TYPE','ENGINEERING-PORT-LINKS','ENGINEERING-BLIND-BACK-FACE', PCF_EDITABLE_PROJECT]);
export const isPcfDocumentAttribute = key => key==='ISOGEN-FILES'||key.startsWith('UNITS-')||key===PCF_EDITABLE_PROJECT;
export const isPcfTransportAttribute = key => transport.has(key)||isPcfDocumentAttribute(key);
export const isPcfSemanticAttribute = key => !isPcfTransportAttribute(key)&&!['__proto__','constructor','prototype'].includes(key);
export const cleanPcfValue = value => String(value).replace(/[\r\n]+/g,' ');
// Stable order for native lines and typed JSON, including nested custom data.
export function canonicalPcfValue(value){
 if(Array.isArray(value))return value.map(canonicalPcfValue);
 if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonicalPcfValue(value[key])]));
 return value;
}
export function pcfSemanticAttributes(attributes){
 return canonicalPcfValue(Object.fromEntries(Object.entries(attributes||{}).filter(([key])=>isPcfSemanticAttribute(key))));
}
