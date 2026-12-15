// Actual pinned downstream reader, not a copied or simulated importer.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {cegToUxmlXml} from '../formats/uxml/ceg-uxml-writer.js';
import {hostedGraph,elbowGraph} from './p8-native-topology-fixture.mjs';
const [receiver,out]=process.argv.slice(2);if(!receiver||!out)throw Error('Receiver checkout and evidence directory required');
const {uxmlToCanonical}=await import(pathToFileURL(resolve(receiver,'src/core/geometry/adapters/uxmlToCanonical.js')).href);
await mkdir(out,{recursive:true});
const results=[];
for(const [name,g] of [['physical-elbow',elbowGraph()],['visual-corner',elbowGraph(true)],['hosted-outlet',hostedGraph()]]){
 const xml=cegToUxmlXml(g);await writeFile(resolve(out,name+'.uxml'),xml);
 const r=uxmlToCanonical(xml,{}),model=r.geometry;
 const parent=new Map(model.nodes.map(n=>[n.id,n.id])),find=x=>{while(parent.get(x)!==x)x=parent.get(x);return x;};
 for(const s of model.segments)parent.set(find(s.startNodeId),find(s.endNodeId));
 const systems=new Set(model.nodes.map(n=>find(n.id))).size;
 const seat=model.nodes.find(n=>Math.hypot(n.x-500,n.y,n.z)<1e-5);
 const receipt={name,systems,nodes:model.nodes.length,segments:model.segments.length,elbows:model.segments.filter(s=>s.type==='ELBOW').length,seatDegree:seat?model.segments.filter(s=>s.startNodeId===seat.id||s.endNodeId===seat.id).length:null,notes:r.notes};
 results.push(receipt);await writeFile(resolve(out,'receipt.json'),JSON.stringify(results,null,2));
 assert.equal(systems,1,name);if(name==='physical-elbow')assert.equal(receipt.elbows,2);if(name==='visual-corner')assert.equal(receipt.elbows,0);if(name==='hosted-outlet')assert.equal(receipt.seatDegree,3);
}
console.log('P8 Simplified Analysis native reader '+JSON.stringify(results));
