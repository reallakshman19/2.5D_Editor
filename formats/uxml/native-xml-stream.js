// Native bounded transport over the public PipeComponentData schema and writer.
// Derive section names AND publication order from the package's empty graph.
// No dependency on private package paths, no second engineering schema.
import {createAdapterGraph,namespaceImportedIds,fromUxmlXml,toUxmlXml} from '../../vendor/pipe-component-data/src/index.js';
const sample=createAdapterGraph(),keys=new Map(Object.entries(sample).filter(([,v])=>Array.isArray(v)).map(([k])=>[k.toLowerCase(),k]));
const sections=[...toUxmlXml(sample).matchAll(/^  <([\w:.-]+)>\n  <\/\1>$/gm)].map(([,tag])=>[keys.get(tag.toLowerCase()),tag]).filter(([key])=>key);
const ARRAY_SECTION_KEYS=sections.map(([key])=>key),SECTION_TAGS=Object.fromEntries(sections),fields=new Map(sections.map(([key,tag])=>[tag.toLowerCase(),key]));
// XML attribute encoding/decoding (single pass avoids intermediate copies
// of large JSON rows and preserves literal entity text).
const encoded=Object.freeze({'&':'&amp;','"':'&quot;',"'":'&apos;','<':'&lt;','>':'&gt;'});
const decoded=Object.freeze({amp:'&',quot:'"',apos:"'",lt:'<',gt:'>'});
const escapeXml=value=>String(value??'').replace(/[&"'<>]/g,c=>encoded[c]);
const unescapeXml=value=>String(value??'').replace(/&(amp|quot|apos|lt|gt);/g,(_,key)=>decoded[key]);
const objectTags=new Map([['header','header'],['units','units'],['adapter','adapter']]);
const data=value=>escapeXml(JSON.stringify(value));
function* rows(graph){
 yield '<UXML schemaVersion="'+escapeXml(graph.schemaVersion||'uxml-topology-v1')+'" profile="'+escapeXml(graph.profile||'UXML-TOPOLOGY-FULL')+'">';
 for(const [tag,key] of [['Header','header'],['Units','units'],['Adapter','adapter']])yield '  <'+tag+' data="'+data(graph[key]||{})+'"/>';
 for(const key of ARRAY_SECTION_KEYS){
  const tag=SECTION_TAGS[key];yield '  <'+tag+'>';
  for(const value of graph[key]||[])yield '    <Item data="'+data(value)+'"/>';
  yield '  </'+tag+'>';
 }
 yield '</UXML>';
}
// Bound transport chunks, not engineering limits or user-configurable model values.
// A single exceptionally large row is emitted as its own chunk.
export function* nativeXmlChunks(graph,chunkSize=1024*1024){
 let batch=[],size=0,first=true;
 for(const row of rows(graph)){
  const part=(first?'':'\n')+row;first=false;
  if(size+part.length>chunkSize&&batch.length){yield batch.join('');batch=[];size=0;}
  if(part.length>chunkSize){yield part;continue;}
  batch.push(part);size+=part.length;
 }
 if(batch.length)yield batch.join('');
}
export function nativeXmlBlob(graph){
 const parts=[];for(const chunk of nativeXmlChunks(graph))parts.push(new Blob([chunk]));
 return new Blob(parts,{type:'application/xml'});
}
function attrs(token){
 const values=Object.create(null);
 for(const m of token.matchAll(/([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))values[m[1]]=unescapeXml(m[2]??m[3]);
 return values;
}
// A damaged row in this editor's own schema is a damaged file, so it is refused. Other schemas are
// read as far as they can be, and every row left out is named.
function safeJson(raw,label,compatWarnings,native){
 try{return {ok:true,value:JSON.parse(raw)};}
 catch(e){
  if(native)throw Error(`UXML has malformed JSON in <${label}>: ${e?.message||'parse error'}`);
  compatWarnings.push(`Skipped malformed JSON in <${label}> (${e?.message||'parse error'})`);return {ok:false,value:null};
 }
}
const coordinate=v=>typeof v==='number'?v:typeof v==='string'&&v.trim()?Number(v):NaN;
const content=(a,tag,compatWarnings,native)=>{if(Object.hasOwn(a,'data')){const r=safeJson(a.data,tag,compatWarnings,native);return r.ok?r.value:{};}return Object.fromEntries(Object.entries(a));};
function reader(options){
 let root=null,native=false,section=null,ended=false,headers={},sections=Object.fromEntries(ARRAY_SECTION_KEYS.map(k=>[k,[]])),legacy=[];
 const skipStack=[],compatWarnings=[],skippedTags=new Set();
 const warnOnce=(key,msg)=>{if(!skippedTags.has(key)){skippedTags.add(key);compatWarnings.push(msg);}};
 return {
  accept(token){
   if(/^<\?xml\b/i.test(token)||/^<!--/.test(token))return;
   if(/^<!/.test(token)){if(/<!\s*(?:DOCTYPE|ENTITY)/i.test(token))warnOnce('doctype','Ignored XML declaration/DOCTYPE in attribute-only UXML reader');return;}
   const m=/^<(\/?)([\w:.-]+)/.exec(token);if(!m){warnOnce('markup','Ignored unrecognized UXML markup token in compatibility mode');return;}
   const [,close,raw]=m,tag=raw.toLowerCase(),self=/\/\s*>$/.test(token);
   if(!root){
    if(tag!=='uxml'||close)throw Error('UXML root element not found');
    root=attrs(token);native=/^uxml-topology-v1$/i.test(root.schemaVersion||'');
    if(!root.schemaVersion)warnOnce('missing-schema','UXML schemaVersion missing; imported in compatibility mode');
    else if(!native)warnOnce('schema:'+root.schemaVersion,`UXML schemaVersion "${root.schemaVersion}" imported in compatibility mode (warnings only)`);
    return;
   }
   if(ended){warnOnce('trailing','Ignored content after the closing UXML element');return;}
   if(skipStack.length){
    if(close){const idx=skipStack.lastIndexOf(tag);if(idx>=0)skipStack.length=idx;}
    else if(!self)skipStack.push(tag);
    return;
   }
   if(close){
    if(tag==='uxml'&&!section){ended=true;return;}
    if(section===tag){section=null;return;}
    warnOnce('close:'+raw,`Ignored unmatched closing element </${raw}> in compatibility mode`);
    return;
   }
   if(section){
    if(tag==='item'&&fields.has(section)){
     const prefix='<Item data="',suffix='"/>';
     if(self&&token.startsWith(prefix)&&token.endsWith(suffix)&&!token.slice(prefix.length,-suffix.length).includes('"')){
      const r=safeJson(unescapeXml(token.slice(prefix.length,-suffix.length)),section+':Item',compatWarnings,native);
      if(r.ok)sections[fields.get(section)].push(r.value);
     }else{
      const a=attrs(token);
      if(Object.hasOwn(a,'data')){const r=safeJson(a.data,section+':Item',compatWarnings,native);if(r.ok)sections[fields.get(section)].push(r.value);}
      else if(Object.keys(a).length)sections[fields.get(section)].push(a);
      if(!self)skipStack.push(tag);
     }
     return;
    }
    if(tag==='component'&&section==='components'){legacy.push(...fromUxmlXml('<UXML>'+token+(self?'':'</Component>')+'</UXML>').components);if(!self)skipStack.push(tag);return;}
    warnOnce('section:'+section+':'+raw,`Skipped non-v1 section element <${raw}> inside <${section}>`);
    if(!self)skipStack.push(tag);
    return;
   }
   if(objectTags.has(tag)){
    const a=attrs(token),value=content(a,raw,compatWarnings,native);
    headers[objectTags.get(tag)]=tag==='header'&&!Object.hasOwn(a,'data')?{projectId:'',modelId:'',createdBy:'piping-adapter',createdAt:options.now||'1970-01-01T00:00:00.000Z',purpose:'cross-repo-piping-exchange',notes:'',...value}:value;
    if(!self)skipStack.push(tag);
    return;
   }
   if(fields.has(tag)){if(!self)section=tag;return;}
   if(tag==='component'){legacy.push(...fromUxmlXml('<UXML>'+token+(self?'':'</Component>')+'</UXML>').components);if(!self)skipStack.push(tag);return;}
   warnOnce('elem:'+raw,`Skipped non-v1 UXML section <${raw}> in compatibility mode`);
   if(!self)skipStack.push(tag);
  },
  warnText(){warnOnce('text','Ignored unexpected character data inside UXML document');},
  finish(){
   if(!root)throw Error('UXML root element not found');
   // The rest of a cut-off file is unknown, so opening what is left would quietly lose parts.
   if(!ended||section||skipStack.length)throw Error('Incomplete UXML document');
   if(!sections.components.length)sections.components=legacy;
   for(const a of sections.anchors)if(!a.point){const [x,y,z]=[a.x,a.y,a.z].map(coordinate);if(![x,y,z].every(Number.isFinite))continue;a.point={x,y,z};warnOnce('anchor-xyz','Normalized flat anchor x/y/z coordinates');}
   const header=headers.header??{projectId:'',modelId:'',createdBy:'piping-adapter',createdAt:options.now||'1970-01-01T00:00:00.000Z',purpose:'cross-repo-piping-exchange',notes:''};
   const graph=namespaceImportedIds(createAdapterGraph({now:options.now,schemaVersion:root.schemaVersion||'uxml-topology-v1',profile:root.profile||'UXML-TOPOLOGY-FULL',header,units:headers.units,adapter:headers.adapter,...sections}),options.idNamespace||'');
   if(compatWarnings.length)Object.defineProperty(graph,'_uxmlCompatWarnings',{value:compatWarnings,enumerable:false});
   return graph;
  }
 };
}
function tagEnd(text,from){
 const next=/["'>]/g;next.lastIndex=from+1;
 for(let m;(m=next.exec(text));){if(m[0]==='>')return m.index;const close=text.indexOf(m[0],m.index+1);if(close<0)return -1;next.lastIndex=close+1;}
 return -1;
}
// UTF-8 streaming decoder preserves split multibyte codepoints. Only the
// current XML token crosses a chunk boundary, never the complete document.
function nativeTokenizer(options){
 const parser=reader(options);let pending='';
 function feed(text,final=false){
  pending+=text.replace(/^\uFEFF/,'');let pos=0;
  while(pos<pending.length){
   while(pos<pending.length&&/\s/.test(pending[pos]))pos++;
   if(pos===pending.length)break;
   if(pending[pos]!=='<'){const lt=pending.indexOf('<',pos);if(lt<0){pos=pending.length;break;}parser.warnText();pos=lt;continue;}
   // Comments and declarations may span chunks; wait for the complete delimiter.
   // A tag ends at the first ">" outside its quoted values: other writers leave ">" unescaped, which XML allows.
   const comment=pending.startsWith('<!--',pos),decl=pending.startsWith('<?',pos);
   const marker=comment?'-->':decl?'?>':'>',end=comment||decl?pending.indexOf(marker,pos+1):tagEnd(pending,pos);
   if(end<0)break;
   const next=end+marker.length;parser.accept(pending.slice(pos,next));pos=next;
  }
  pending=pending.slice(pos);
  if(final&&pending.trim())throw Error('Incomplete UXML token');
 }
 return {feed,finish:()=>parser.finish()};
}
export function readNativeXmlText(text,options={}){const parser=nativeTokenizer(options);parser.feed(text,true);return parser.finish();}
export async function readNativeXmlStream(blob,options={}){
 const parser=nativeTokenizer(options),stream=blob.stream().getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 try{for(;;){const {done,value}=await stream.read();if(done)break;parser.feed(decoder.decode(value,{stream:true}));}parser.feed(decoder.decode(),true);return parser.finish();}
 catch(error){await stream.cancel().catch(()=>{});throw error;}
 finally{stream.releaseLock();}
}
