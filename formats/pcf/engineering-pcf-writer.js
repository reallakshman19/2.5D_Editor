import {PCF_EDITABLE_PROJECT,cleanPcfValue,canonicalPcfValue,pcfSemanticAttributes} from './pcf-attribute-contract.js';
import {isVisualRouteCorner} from '../../core/engineering/visual-route-corner.js';
import {portablePortLinks,PCF_TYPE_ALIASES} from './engineering-port-links.js';
import {PCF_BLOCK_TYPES} from '../../js/vendor/splitPcfBlocks.js';
import {boreFromMm,coordFromMm,lengthFromMm} from './pcf-units.js';
import {pcfHeader,pendingRecords,pcfMaterials} from './pcf-document.js';
import {authoredPcfIdentity} from './pcf-identity.js';
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const number=v=>String(Number(v));
const clean=cleanPcfValue;
const keyOk=k=>/^(?:[A-Z][A-Z0-9_-]*|<[^>\r\n]+>)$/.test(k)&&!PCF_BLOCK_TYPES.has(k);
export const MIN_PIPE_LENGTH_MM=.5;
const boltUnits={'BOLT-DIA':'UNITS-BOLT-DIA','BOLT-LENGTH':'UNITS-BOLT-LENGTH'};
const runTypes=new Set(['PIPE','TEE','VALVE','FLANGE','REDUCER','ELBOW','BEND']);
const roleSlot={EP1:'a',RUN_IN:'a',EP2:'b',RUN_OUT:'b',BRANCH_OUT:'branch',CP:'center',ORIGIN:'origin',SUPPORT_ORIGIN:'origin',ANNOTATION_ORIGIN:'origin'};
function bore(v){const n=Number(v);return Number.isFinite(n)&&n>0?n:null;}
export function* engineeringPcfBlocks(graph,warnings=[],editableProject=null){
 const document=graph.document?.pcf||null,units=document?.units||null,position={next:0},items=new Map();
 const all=Object.values(graph.components||{}),point=p=>[p.x,p.y,p.z].map(v=>number(coordFromMm(v,units))).join(' '),boreText=v=>number(boreFromMm(v,units));
 const authoredBolts=all.some(c=>c.type==='BOLT'&&!c.derived?.pcfSource);
 const header=pcfHeader(document,{bolts:authoredBolts});
 const declared=key=>(header.find(l=>l.trim().split(/\s+/)[0]===key)||'').trim().split(/\s+/)[1]?.toUpperCase();
 yield header.join('\n')+'\n'+(editableProject?PCF_EDITABLE_PROJECT+' '+JSON.stringify(editableProject)+'\n':'');
 let written=0;
 const shortPipes=new Set(all.filter(c=>isShortPipe(c,graph)));
 const skippedAnchors=new Set(all.filter(c=>isVisualRouteCorner(c)||shortPipes.has(c)).flatMap(c=>c.anchorIds||[]));
 const links=skippedAnchors.size?(graph.topologyLinks||[]).filter(l=>{
  if(!(l.anchorIds||[]).some(id=>skippedAnchors.has(id)))return true;
  warnings.push('Physical PCF omitted a topology link to a visual-only route corner or zero-length pipe: '+JSON.stringify(l.metadata||{}));return false;
 }):graph.topologyLinks;
 const portLinks=portablePortLinks(skippedAnchors.size?{...graph,topologyLinks:links}:graph,warnings);
 for(const c of all){
  const source=c.derived?.pcfSource||null;
  if(source)yield* pendingRecords(document,position,source.index);
  if(source?.verbatim){
   // Annotation text stays as read. An ID line is added only when its place in the file no longer implies it.
   const identified=c.id==='comp_'+written||source.verbatim.some(l=>/^\s*ENGINEERING-ID\s/.test(l));
   yield [...source.verbatim,...(identified?[]:['    ENGINEERING-ID '+c.id])].join('\n')+'\n';written++;continue;
  }
  const attrs=c.attributes||{},originalType=String(c.type||'').toUpperCase(),type=attrs['ENGINEERING-CLOSURE']==='BLIND_INLET'?'BLIND-FLANGE':PCF_TYPE_ALIASES[originalType]||originalType;
  if(isVisualRouteCorner(c)){warnings.push(c.id+': sharp or unresolved route corner; no physical elbow exported. Select a catalogue elbow or specify a valid bend radius.');continue;}
  if(!PCF_BLOCK_TYPES.has(type)){warnings.push(c.id+': unsupported PCF component '+type);continue;}
  if(shortPipes.has(c)){warnings.push(c.id+': pipe length is '+MIN_PIPE_LENGTH_MM+' mm or less; zero-length PIPE not exported');continue;}
  // First finite anchor in authored order wins, including role aliases.
  const points=Object.create(null);for(const id of c.anchorIds||[]){const anchor=graph.anchors[id],slot=anchor&&Object.hasOwn(roleSlot,anchor.role)?roleSlot[anchor.role]:null;if(slot&&!points[slot]&&finite(anchor.point))points[slot]=anchor.point;}
  const {a,b,branch,center,origin}=points;
  const runBore=bore(c.derived?.bore??attrs.BORE??attrs.SIZE),branchBore=bore(c.derived?.branchBore??attrs.BRANCH_BORE??attrs['BRANCH_SIZE']??attrs['BRANCH-SIZE']);
  const reducer=type.includes('REDUCER'),outletBore=reducer?(bore(c.derived?.outletBore)??branchBore):(bore(c.derived?.outletBore)??runBore);
  if(reducer&&!outletBore)warnings.push(c.id+': reducer outlet bore unavailable');
  const annotation=type==='MESSAGE-SQUARE'?c.derived?.sourceAnnotations?.squareText:type==='MESSAGE-CIRCLE'?c.derived?.sourceAnnotations?.circleText:null;
  if(!a&&!b&&!origin&&!center&&!(type==='MESSAGE-SQUARE'&&(annotation||attrs.TEXT))){warnings.push(c.id+': no exportable coordinate');continue;}
  if(!runBore&&runTypes.has(type))warnings.push(c.id+': bore unavailable');
  if(type==='TEE'&&(!branch||!branchBore))warnings.push(c.id+': branch geometry or bore unavailable');
  if(attrs['ENGINEERING-WARNING'])warnings.push(c.id+': '+attrs['ENGINEERING-WARNING']);
  if(['NOZZLE','EQUIPMENT-SHELL'].includes(originalType))warnings.push(c.id+': '+originalType+' carried as INSTRUMENT with application type, dimensions and portable port links; external readers may not reconstruct equipment semantics');
  if(originalType==='DERIVED-SOLID')warnings.push(c.id+': derived solid stored in application ENGINEERING-GEOMETRY extension; external PCF readers may not reconstruct mesh');
  if(originalType==='SHAPE'||originalType==='PLACED-OBJECT')warnings.push(c.id+': '+(originalType==='SHAPE'?'wall, slab or extrusion':'placed GLB object')+' stored in application ENGINEERING-GEOMETRY extension; external PCF readers will not show it'+(originalType==='SHAPE'?'':', and the GLB file itself stays in the project'));
  const entry=[type],add=(k,v)=>{if(v!==null&&v!==undefined&&v!=='')entry.push('    '+k+' '+clean(v));};
  // Preserve actual coordinates and never synthesize an absent endpoint.
  if(a)add('END-POINT',point(a)+(runBore?' '+boreText(runBore):''));
  if(attrs['ENGINEERING-CLOSURE']==='BLIND_INLET'){if(b)add('ENGINEERING-BLIND-BACK-FACE',point(b));warnings.push(c.id+': single connected blind inlet; physical back face stored in application extension');}
  else if(b)add('END-POINT',point(b)+(outletBore?' '+boreText(outletBore):''));
  if(!a&&b)add('ENGINEERING-ENDPOINT-ROLES',JSON.stringify(['EP2']));
  if(center)add('CENTRE-POINT',point(center));
  if(branch)add('BRANCH1-POINT',point(branch)+(branchBore?' '+boreText(branchBore):''));
  const coordBore=runBore??source?.coordBore??null;
  if(origin&&!a&&!b)add('CO-ORDS',point(origin)+(coordBore!==null?' '+boreText(coordBore):''));
  for(const line of source?.extraLines||[])entry.push('    '+line);
  if(runBore)add('BORE',boreText(runBore));
  if(c.derived?.engineeringGeometry&&Object.keys(c.derived.engineeringGeometry).length)add('ENGINEERING-GEOMETRY',JSON.stringify(canonicalPcfValue(c.derived.engineeringGeometry)));
  add('ENGINEERING-ID',c.id);
  if(type!==originalType)add('ENGINEERING-COMPONENT-TYPE',originalType);
  if(portLinks.has(c.id))add('ENGINEERING-PORT-LINKS',JSON.stringify(canonicalPcfValue(portLinks.get(c.id))));
  // Header values reach a component by inheritance; they are written once, in the header.
  const inherited=k=>document&&source?.inherited&&Object.hasOwn(source.inherited,k)&&String(attrs[k])===source.inherited[k];
  const semantic=pcfSemanticAttributes({...Object.fromEntries(Object.entries(attrs).filter(([k])=>!inherited(k))),...(!source&&annotation!=null?{TEXT:annotation}:{})});
  for(const [k,v] of Object.entries(semantic))if(keyOk(k)&&(typeof v==='string'||typeof v==='number'||typeof v==='boolean')){
   if(source&&v==='')entry.push('    '+k);
   else add(k,!source&&type==='BOLT'&&boltUnits[k]&&Number(v)>0?lengthFromMm(Number(v),declared(boltUnits[k])):v);
  }
  if(!source){
   const identity=authoredPcfIdentity(c,type,{a,b});warnings.push(...identity.warnings);
   for(const [k,v] of Object.entries(identity.attributes))add(k,v);
   if(identity.item)items.set(...identity.item);
  }
  if(Object.keys(semantic).length)add('ENGINEERING-ATTRIBUTES',JSON.stringify(semantic));
  yield entry.join('\n')+'\n';written++;
 }
 yield* pendingRecords(document,position);
 const materials=pcfMaterials(document,items);
 if(materials)yield materials;
}
export function isShortPipe(c,graph){
 if(String(c.type||'').toUpperCase()!=='PIPE')return false;
 const at=slot=>(c.anchorIds||[]).map(id=>graph.anchors[id]).find(p=>p&&roleSlot[p.role]===slot&&finite(p.point))?.point,a=at('a'),b=at('b');
 return !!a&&!!b&&Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)<=MIN_PIPE_LENGTH_MM;
}
export function writeEngineeringPcf(graph,editableProject=null){const warnings=[],text=[...engineeringPcfBlocks(graph,warnings,editableProject)].join('');return {text,warnings};}
// Byte file path never materializes the complete PCF text. Chunk size comes
// from the runtime setting and final contiguous buffer preserves file API.
export function writeEngineeringPcfChunks(graph,chunkBlocks,editableProject=null){
 if(!Number.isSafeInteger(chunkBlocks)||chunkBlocks<1)throw Error('Valid native export chunk setting required');
 const warnings=[],encoder=new TextEncoder(),chunks=[];let block=[],length=0;
 const flush=()=>{if(!block.length)return;const bytes=encoder.encode(block.join(''));chunks.push(bytes.buffer);length+=bytes.byteLength;block=[];};
 for(const text of engineeringPcfBlocks(graph,warnings,editableProject)){block.push(text);if(block.length>=chunkBlocks)flush();}flush();
 return {fileParts:chunks,byteLength:length,warnings};
}
export function writeEngineeringPcfBytes(graph,chunkBlocks,editableProject=null){const {fileParts,byteLength,warnings}=writeEngineeringPcfChunks(graph,chunkBlocks,editableProject),bytes=new Uint8Array(byteLength);let offset=0;for(const part of fileParts){bytes.set(new Uint8Array(part),offset);offset+=part.byteLength;}return {bytes:bytes.buffer,warnings};}
