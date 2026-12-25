import test from 'node:test';
import assert from 'node:assert/strict';
import {Blob} from 'node:buffer';
import {createAdapterGraph,toUxmlXml} from '../vendor/pipe-component-data/src/index.js';
import {uxmlToCeg,uxmlBlobToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {readNativeXmlStream,readNativeXmlText} from '../formats/uxml/native-xml-stream.js';
import {buildStandardUxmlZ,openUxmlZip} from '../js/popups/shared/uxml-transport.js';
import {exportEditorUxml} from '../js/ui/uxml-export-actions.js';
import {openIsolatedStudioModal} from '../js/popups/shared/popup-dialog-host.js';

const quiet={skipCatalogueEnrichment:true};
const pipeItem=(extra='')=>`<Components><Item data='{"id":"P1","type":"PIPE","bore":100,"material":"A106-B","anchorIds":["P1:1","P1:2"]${extra}}'/></Components>`;
const anchors=`<Anchors><Item data='{"id":"P1:1","componentId":"P1","role":"EP1","point":{"x":0,"y":0,"z":0}}'/><Item data='{"id":"P1:2","componentId":"P1","role":"EP2","point":{"x":2500,"y":0,"z":0}}'/></Anchors>`;
const units=`<Units data='{"coordinates":"MM","length":"MM"}'/>`;
const doc=({schema='uxml-topology-v1',header='{}',body=anchors+pipeItem()}={})=>`<?xml version="1.0"?><UXML schemaVersion="${schema}"><Header data='${header}'/>${units}${body}</UXML>`;

test('a UXML file that stops part-way is refused in every schema, by both readers',async()=>{
 for(const schema of ['uxml-topology-v1','uxml-topology-v2.1','custom-plant-v99'])for(const cut of [8,60]){
  const text=doc({schema}).slice(0,-cut);
  assert.throws(()=>readNativeXmlText(text),/Incomplete/,schema+' text');
  await assert.rejects(uxmlBlobToCeg(new Blob([text]),quiet),/Incomplete/,schema+' blob');
 }
});
test('a damaged row in this editor\'s own schema is refused; in another schema it is skipped and reported',async()=>{
 const body=anchors+`<Components><Item data='{broken'/><Item data='{"id":"P1","type":"PIPE","anchorIds":["P1:1","P1:2"]}'/></Components>`;
 assert.throws(()=>readNativeXmlText(doc({body})),/malformed JSON/i);
 const other=await uxmlBlobToCeg(new Blob([doc({schema:'custom-plant-v99',body})]),quiet);
 assert.equal(other.components.length,1);assert.ok(other.ceg.uxmlDocument.issues.some(i=>/malformed JSON/i.test(i)));
});
test('content after the closing root element is reported',()=>{
 assert.ok(readNativeXmlText(doc()+'<Extra/>')._uxmlCompatWarnings.some(w=>/after/i.test(w)));
});
test('plain-attribute anchors keep their coordinates although XML attributes are text',async()=>{
 const body=`<Anchors><Item id="P1:1" componentId="P1" role="EP1" x="0" y="0" z="0"/><Item id="P1:2" componentId="P1" role="EP2" x="2500" y="0" z="-12.5"/></Anchors>`+pipeItem();
 const graph=readNativeXmlText(doc({schema:'custom-plant-v99',body}));
 assert.deepEqual(graph.anchors.map(a=>a.point),[{x:0,y:0,z:0},{x:2500,y:0,z:-12.5}]);
 const blank=readNativeXmlText(doc({schema:'custom-plant-v99',body:`<Anchors><Item id="A" x="1" y="" z="3"/></Anchors>`}));
 assert.equal(blank.anchors[0].point??null,null,'a blank coordinate is not zero');
});
test('axes: a valid block is honoured in any schema, a sideways one is refused in any schema',()=>{
 const block=up=>JSON.stringify({axes:{version:'uxml-axes/1',stored:{id:'PSI116_XYZ_MM',up:'+Z',unit:'mm'},source:{format:'InputXML',up,map:up==='+Y'?'X,-Z,Y':'X,Y,Z',plantNorth:null}}});
 const good=uxmlToCeg(doc({schema:'uxml-topology-v2.1',header:block('+Y')}),quiet);
 assert.ok(!good.ceg.uxmlDocument.issues.some(i=>/AXES_/.test(i)),JSON.stringify(good.ceg.uxmlDocument.issues));
 const sideways=JSON.stringify({axes:{version:'uxml-axes/2.1',stored:{id:'OTHER',up:'+Y',unit:'mm'}}});
 for(const schema of ['uxml-topology-v1','uxml-topology-v2.1','custom-plant-v99'])assert.throws(()=>uxmlToCeg(doc({schema,header:sideways}),quiet),/AXES_STORED_NOT_Z_UP/,schema);
 const newer=JSON.stringify({axes:{version:'uxml-axes/2.1',stored:{id:'PSI116_XYZ_MM',up:'+Z',unit:'mm'}}});
 assert.ok(uxmlToCeg(doc({schema:'uxml-topology-v2.1',header:newer}),quiet).ceg.uxmlDocument.issues.some(i=>/AXES_SCHEMA_COMPAT/.test(i)));
 assert.throws(()=>uxmlToCeg(doc({schema:'uxml-topology-v2.1',header:'{"createdBy":"InputXML converter"}'}),quiet),/AXES_MISSING_INPUTXML/);
});
test('steel hints never leak into piping, and a stated roll of zero wins over the frame',()=>{
 const pipe=uxmlToCeg(doc(),quiet).ceg.components.P1;assert.equal(pipe.derived?.material,undefined);
 const steel=(raw)=>`<Components><Item data='{"id":"P1","type":"STEEL-MEMBER","anchorIds":["P1:1","P1:2"],"sectionRef":"UB 254x146x31","localFrame":{"rollDeg":90},"rawAttributes":${raw}}'/></Components>`;
 const roll=raw=>hydrateEditableUxml(uxmlToCeg(doc({body:anchors+steel(raw)}),quiet),'s.uxml').project.model.routes[0].spec.custom['STEEL-ROLL-DEG'];
 assert.equal(Number(roll('{"STEEL-SECTION":"UB 254x146x31","STEEL-ROLL-DEG":0}')),0);
 assert.equal(Number(roll('{"STEEL-SECTION":"UB 254x146x31"}')),90);
});
test('a UXMLZ always states the digest of the model it holds',async()=>{
 const xml=toUxmlXml(createAdapterGraph({now:'2026-12-11T00:00:00Z'}));
 const pkg=await buildStandardUxmlZ(xml,{metadata:{modelSha256:'0'.repeat(64),scope:'X',note:'kept'}});
 assert.notEqual(pkg.manifest.metadata.modelSha256,'0'.repeat(64));assert.equal(pkg.manifest.metadata.note,'kept');
 const opened=await openUxmlZip(pkg.bytes);assert.equal(new TextDecoder().decode(await opened.readEntry('model.uxml')),xml);
});
test('a failed container export reaches the status line instead of vanishing',async()=>{
 for(const format of ['uxmlgz','uxmlz']){
  const seen=[];await exportEditorUxml(format,{cad:{hasDocument:()=>false},routeEngine:null,engineeringWorkspace:null,bridge:{prepareModelUXML:()=>{throw Error('no model');}},status:(...a)=>seen.push(a)});
  assert.deepEqual(seen,[['no model','error']],format);
 }
});
function fakeDom(){
 const nodes=[];
 const el=tag=>{const n={tag,style:{},children:[],listeners:{},isConnected:false,open:false,setAttribute(){},addEventListener(t,f){(this.listeners[t]||=[]).push(f);},appendChild(c){this.children.push(c);c.isConnected=true;},remove(){this.isConnected=false;},showModal(){this.open=true;},close(){this.open=false;for(const f of this.listeners.close||[])f();}};
  if(tag==='iframe')n.contentDocument={readyState:'complete',body:{children:[1]},getElementById:()=>null};nodes.push(n);return n;};
 return {document:{createElement:el,body:el('body')},dialogs:()=>nodes.filter(n=>n.tag==='dialog'&&n.isConnected)};
}
test('a studio that fails to start leaves no empty dialog, and a double click opens one studio',async()=>{
 const before=globalThis.document,dom=fakeDom();globalThis.document=dom.document;
 try{
  const base={title:'S',cssText:'',bodyHtml:''};let released=0;
  await assert.rejects(openIsolatedStudioModal({...base,ownWorkspaceDialog:()=>()=>released++,mountApp(){throw Error('boom');}}),/boom/);
  assert.equal(dom.dialogs().length,0);
  const [a,b]=await Promise.all([openIsolatedStudioModal({...base,mountApp:()=>({})}),openIsolatedStudioModal({...base,mountApp:()=>({})})]);
  assert.equal(dom.dialogs().length,1);assert.equal([a,b].filter(Boolean).length,1);(a||b).close();assert.equal(dom.dialogs().length,0);
 }finally{globalThis.document=before;}
});
test('an unescaped ">" inside a quoted value is read as text, also when the file arrives in pieces',async()=>{
 const xml=`<UXML schemaVersion="uxml-topology-v2.1"><Header data='{"projectId":"A>B"}'/><Components><Item data='{"id":"p1","type":"PIPE","rawAttributes":{"NOTE":"x > y"},"anchorIds":[]}'/></Components></UXML>`;
 const whole=readNativeXmlText(xml),bytes=new TextEncoder().encode(xml);let at=0;
 const pieces={stream:()=>new ReadableStream({pull(c){if(at>=bytes.length)return c.close();c.enqueue(bytes.slice(at,at+=7));}})};
 for(const graph of [whole,await readNativeXmlStream(pieces)]){assert.equal(graph.header.projectId,'A>B');assert.equal(graph.components[0].rawAttributes.NOTE,'x > y');}
});
