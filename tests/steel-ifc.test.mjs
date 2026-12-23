import test from 'node:test';
import assert from 'node:assert/strict';
import {createSteelMemberRoute} from '../core/engineering/steel-member.js';
import {assignSteel} from '../core/engineering/steel-member-edit.js';
import {steelExportMembers} from '../core/engineering/steel-export-members.js';
import {exportSteelIfc,real,text} from '../formats/ifc/export-steel-ifc.js';
import {ifcGuid,murmur128} from '../formats/ifc/ifc-guid.js';
const m=(id,section,a,b,o={})=>createSteelMemberRoute({id,section,start:{x:a[0],y:a[1],z:a[2]},end:{x:b[0],y:b[1],z:b[2]},grade:'S355',mark:id,...o});
const write=(routes,o)=>{const {members,projectId}=steelExportMembers({routes});return exportSteelIfc(members,{projectId,now:new Date(0),...o});};
const frame=()=>[m('C1','UC 203x203x46',[0,0,0],[0,0,4500]),assignSteel(m('B1','UB 254x146x31',[0,0,4500],[6000,0,4500]),{cutStartMm:3.6,cutEndMm:10}),m('BR','EA 80x80x10',[0,0,0],[6000,0,4500]),m('B2','PFC 200x75x23',[0,0,2500],[6000,0,2500],{insertionPoint:'TOP-CENTRE'}),m('T1','CHS 168.3x8',[0,900,0],[6000,900,0]),m('H1','SHS 200x200x10',[0,1800,0],[6000,1800,0])];

test('numbers and text follow the STEP rules',()=>{
 assert.deepEqual([0,-0,5,-2.5,1e-9,1e21].map(real),['0.','0.','5.','-2.5','1.E-9','1.E21']);
 assert.equal(text("O'Neil \\ é"),"'O''Neil \\\\ \\X2\\00E9\\X0\\'");assert.equal(text(''),'$');
});
test('IDs are 22 characters, stable and tied to the key',()=>{
 // Published MurmurHash3 x64 128 value for this text with seed 0.
 assert.equal(murmur128('hello').toString(16),'cbd8a7b341bd9b025b1e906a48ae1d19');
 assert.match(ifcGuid('x'),/^[0-3][0-9A-Za-z_$]{21}$/);assert.equal(ifcGuid('x'),ifcGuid('x'));assert.notEqual(ifcGuid('x'),ifcGuid('y'));
});
test('members become columns, beams and members with their own profile and cut length',()=>{
 const {text:t,count,warnings}=write(frame());assert.equal(count,6);assert.deepEqual(warnings,[]);
 const n=k=>t.split('='+k+'(').length-1;assert.deepEqual([n('IFCCOLUMN'),n('IFCBEAM'),n('IFCMEMBER')],[1,4,1]);
 for(const k of ['IFCISHAPEPROFILEDEF','IFCUSHAPEPROFILEDEF','IFCLSHAPEPROFILEDEF','IFCRECTANGLEHOLLOWPROFILEDEF','IFCCIRCLEHOLLOWPROFILEDEF'])assert.ok(n(k),k);
 assert.match(t,/IFCEXTRUDEDAREASOLID\(#\d+,#\d+,#\d+,5986\.4\)/);assert.match(t,/IFCPOLYLINE/);assert.match(t,/FILE_SCHEMA\(\('IFC4'\)\)/);
 assert.match(t,new RegExp("'NetWeight','Catalogue kg/m times cut length',\\$,"+String(Number((31.1*5.9864).toFixed(9))).replace('.','\\.')));
});
test('every reference exists and every global ID is used once',()=>{
 const t=write(frame()).text,ids=new Set([...t.matchAll(/^#(\d+)=/gm)].map(x=>x[1]));for(const [,r] of t.matchAll(/#(\d+)(?!\d*=)/g))assert.ok(ids.has(r),'#'+r);
 const g=[...t.matchAll(/^#\d+=IFC\w+\('([0-9A-Za-z_$]{22})'/gm)].map(x=>x[1]);assert.ok(g.length>20);assert.equal(new Set(g).size,g.length);
});
test('a member keeps its ID when others are added, and the same model writes the same file',()=>{
 const id=t=>/IFCCOLUMN\('([^']+)'/.exec(t)[1],a=write(frame()).text;assert.equal(a,write(frame()).text);assert.equal(id(a),id(write([...frame().slice(1),frame()[0]]).text));
});
test('a member without a catalogue section is written as a line and named',()=>{
 const odd=m('Z9','UB 254x146x31',[0,0,0],[1000,0,0]);odd.spec={...odd.spec,custom:{...odd.spec.custom,'STEEL-SECTION':'HEB 200'}};
 const r=write([odd]);assert.match(r.warnings[0],/written as a line only: Z9/);assert.doesNotMatch(r.text,/IFCEXTRUDEDAREASOLID/);assert.match(r.text,/'HEB 200'/);
 assert.throws(()=>exportSteelIfc([]),/no steel members/);
});
