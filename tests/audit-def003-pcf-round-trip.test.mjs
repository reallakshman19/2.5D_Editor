import test from 'node:test';
import assert from 'node:assert/strict';
import {splitPcfBlocks,splitPcfDocument} from '../js/vendor/splitPcfBlocks.js';
import {parsePcf} from '../domains/piping/parser.js';
import {pcfToUxmlCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {serializeEngineeringPcf} from '../formats/engineering/export-pcf.js';
import {writeEngineeringPcf} from '../formats/pcf/engineering-pcf-writer.js';
import {pcfComponentsToCeg} from '../formats/pcf/pcf-to-ceg.js';

const SOURCE=`ISOGEN-FILES ISOGEN.FLS
UNITS-BORE INCH
UNITS-CO-ORDS INCH
UNITS-BOLT-LENGTH INCH
UNITS-BOLT-DIA INCH
UNITS-WEIGHT LBS
PIPELINE-REFERENCE P-101-CS150
    PIPING-SPEC CS150
    REVISION 2
FLANGE
    END-POINT 0 0 0 6
    END-POINT 3.5 0 0 6
    SKEY FLWN
    ITEM-CODE FL-6-150
GASKET
    END-POINT 3.5 0 0 6
    END-POINT 3.625 0 0 6
    SKEY GASK
    ITEM-CODE GK-6-150
BOLT
    CO-ORDS 3.5 0 0 6
    BOLT-DIA 0.75
    BOLT-LENGTH 4.25
    BOLT-QUANTITY 8
    BOLT-ITEM-CODE BO-34
REDUCER-ECCENTRIC
    END-POINT 3.625 0 0 6
    END-POINT 9.125 0 1.0625 4
    SKEY REBW
    FLAT-DIRECTION UP
PIPE
    END-POINT 9.125 0 1.0625 4
    END-POINT 60.0001 0 1.0625 4
    PIPING-SPEC SS300
TEE
    END-POINT 60.0001 0 1.0625 4
    END-POINT 68.25 0 1.0625 4
    CENTRE-POINT 64.12505 0 1.0625
    BRANCH1-POINT 64.12505 4.125 1.0625 2.5
    SKEY TEBW
VALVE
    END-POINT 68.25 0 1.0625 4
    END-POINT 77.25 0 1.0625 4
    SKEY VGFL
    SPINDLE-DIRECTION UP
ELBOW
    END-POINT 77.25 0 1.0625 4
    END-POINT 83.25 6 1.0625 4
    CENTRE-POINT 83.25 0 1.0625
    ANGLE 9000
    SKEY ELBW
    COMPONENT-ATTRIBUTE1 first
    COMPONENT-ATTRIBUTE1 second
MESSAGE-SQUARE
    Tie-in by others, see P&ID
SUPPORT
    CO-ORDS 30 0 1.0625 4
    <SUPPORT_NAME> PS-12
    SKEY 01HG
CONTINUATION
    CO-ORDS 83.25 6 1.0625 4
    CONTINUATION-REFERENCE P-102
END-CONNECTION-PIPELINE
    CO-ORDS 83.25 6 1.0625 4
    PIPELINE-REFERENCE P-102-CS150
MATERIALS
ITEM-CODE FL-6-150
    DESCRIPTION FLANGE WN RF CL150
ITEM-CODE GK-6-150
    DESCRIPTION GASKET SPIRAL WOUND
`;
const log={info(){},warn(){},error(){},count(){return 0;}};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} differs from ${b}`);
const read=text=>{const components=parsePcf(text,log);return {components,graph:pcfToUxmlCeg(components,'x.pcf')};};
const save=({components,graph})=>serializeEngineeringPcf({sourceGraph:graph,sourceComponents:components,model:{}});
const lines=text=>text.split('\n').map(l=>l.trim()).filter(Boolean);

test('DEF-003 trailing CONTINUATION, END-CONNECTION and MATERIALS never enter the last component',()=>{
 const blocks=splitPcfBlocks(SOURCE),last=blocks.at(-1);
 assert.equal(last.type,'SUPPORT');
 assert.deepEqual(last.lines.map(l=>l.trim()),['SUPPORT','CO-ORDS 30 0 1.0625 4','<SUPPORT_NAME> PS-12','SKEY 01HG']);
 const {document}=splitPcfDocument(SOURCE);
 assert.deepEqual(document.records.map(r=>[r.lines[0],r.after]),[['CONTINUATION',10],['END-CONNECTION-PIPELINE',10]]);
 assert.equal(document.materials.length,5);
 assert.equal(document.units.bore,'INCH');
});

test('DEF-003 inch coordinates and nominal bores are read into the millimetre model',()=>{
 const {components}=read(SOURCE),flange=components[0],tee=components.find(c=>c.type==='TEE');
 near(flange.geometry.ep2.x,88.9);assert.equal(flange.geometry.bore,150);
 near(tee.geometry.bp.y,104.775);assert.equal(tee.geometry.branchBore,65);
 assert.equal(components.some(c=>Object.keys(c.attributes).some(k=>k.startsWith('UNITS-'))),false);
 assert.equal(flange.attributes['PIPELINE-REFERENCE'],'P-101-CS150');
});

test('DEF-003 every source line survives an untouched export and header keys do not leak',()=>{
 const {text,warnings}=save(read(SOURCE)),out=lines(text);
 for(const line of lines(SOURCE))assert.ok(out.includes(line),'lost: '+line);
 assert.equal(out.filter(l=>l.startsWith('UNITS-BOLT-DIA')).length,1);
 assert.equal(out.filter(l=>l==='PIPELINE-REFERENCE P-101-CS150').length,1);
 assert.equal(out.filter(l=>l==='PIPING-SPEC CS150').length,1);
 assert.ok(text.indexOf('CONTINUATION\n')>text.indexOf('<SUPPORT_NAME>'));
 assert.ok(text.indexOf('MATERIALS\n')>text.indexOf('END-CONNECTION-PIPELINE\n'));
 assert.deepEqual(warnings,[]);
});

test('DEF-003 export of import is a fixed point and does not nest the attribute mirror',()=>{
 const second=save(read(save(read(SOURCE)).text)).text,third=save(read(second)).text;
 assert.equal(third,second);
 assert.equal(/ENGINEERING-ATTRIBUTES [^\n]*ENGINEERING-ATTRIBUTES/.test(third),false);
 const a=read(SOURCE).components,b=read(third).components;
 assert.deepEqual(b.map(c=>c.type),a.map(c=>c.type));
 for(const [i,c] of a.entries())for(const k of ['ep1','ep2','cp','bp'])if(c.geometry[k])for(const axis of ['x','y','z'])near(b[i].geometry[k][axis],c.geometry[k][axis]);
});

test('DEF-003 a second pipeline header stays between its components and scopes its attributes',()=>{
 const text='ISOGEN-FILES\nUNITS-BORE MM\nUNITS-CO-ORDS MM\nPIPELINE-REFERENCE A\n    PIPING-SPEC S1\nPIPE\n    END-POINT 0 0 0 100\n    END-POINT 100 0 0 100\nPIPELINE-REFERENCE B\n    REVISION 7\nPIPE\n    END-POINT 100 0 0 100\n    END-POINT 200 0 0 100\n';
 const model=read(text);
 assert.deepEqual(model.components.map(c=>[c.attributes['PIPELINE-REFERENCE'],c.attributes['PIPING-SPEC'],c.attributes.REVISION]),[['A','S1',undefined],['B',undefined,'7']]);
 const out=save(model).text;
 assert.deepEqual(lines(out).filter(l=>/^(PIPE$|PIPELINE)/.test(l)),['PIPELINE-REFERENCE A','PIPE','PIPELINE-REFERENCE B','PIPE']);
});

test('DEF-003 unknown sections are kept verbatim, reported, and unindented files still parse',()=>{
 const seen=[],text='UNITS-BORE MM\nPIPE\n    END-POINT 0 0 0 100\n    END-POINT 100 0 0 100\nFLOW-ARROW\n    CO-ORDS 50 0 0\nCAP\n    END-POINT 100 0 0 100\n';
 const {document,blocks}=splitPcfDocument(text,{info(){},warn:(c,d)=>seen.push(d.message)});
 assert.deepEqual(blocks.map(b=>b.type),['PIPE','CAP']);assert.equal(blocks[0].rawAttrs['CO-ORDS'],undefined);
 assert.deepEqual(document.records.map(r=>r.lines),[['FLOW-ARROW','    CO-ORDS 50 0 0']]);assert.match(seen[0],/FLOW-ARROW/);
 const flat=splitPcfBlocks('PIPE\nEND-POINT 0 0 0 100\nEND-POINT 100 0 0 100\nPIPELINE-REFERENCE A\nMATERIAL CS\n');
 assert.equal(flat[0].rawAttrs['PIPELINE-REFERENCE'],'A');assert.equal(flat[0].rawAttrs.MATERIAL,'CS');
});

test('DEF-003 unsupported units are reported and never silently rescaled',()=>{
 const {document,warnings}=splitPcfDocument('UNITS-CO-ORDS FURLONG\nPIPE\n    END-POINT 1 0 0 100\n');
 assert.equal(document.units.coords,'MM');assert.match(warnings[0],/FURLONG/);
});

test('DEF-004 the writer omits a pipe of 0.5 mm or less with a warning and keeps a longer one',()=>{
 const pipe=(id,x)=>({id,type:'PIPE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x,y:0,z:0},bore:100},attributes:{}});
 const {graph}=pcfComponentsToCeg([pipe('zero',0),pipe('half',.5),pipe('ok',.51)]),{text,warnings}=writeEngineeringPcf(graph);
 assert.equal((text.match(/^PIPE$/gm)||[]).length,1);assert.match(text,/ENGINEERING-ID ok/);
 assert.equal(warnings.filter(w=>/zero-length PIPE not exported/.test(w)).length,2);
});
