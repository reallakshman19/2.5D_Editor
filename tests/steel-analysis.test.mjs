import test from 'node:test';
import assert from 'node:assert/strict';
import {createSteelMemberRoute} from '../core/engineering/steel-member.js';
import {analysisGrade,buildSteelAnalysisModel} from '../formats/engineering/export-steel-analysis.js';
const UC='UC 203x203x46',UB='UB 254x146x31',m=(id,section,a,b,o={})=>createSteelMemberRoute({id,section,start:{x:a[0],y:a[1],z:a[2]},end:{x:b[0],y:b[1],z:b[2]},grade:'S355',mark:id,...o});
const portal=(o={})=>[m('C1',UC,[0,0,0],[0,0,4500],o),m('C2',UC,[6000,0,0],[6000,0,4500],o),m('B1',UB,[0,0,4500],[6000,0,4500],o)];
const build=(routes,o)=>buildSteelAnalysisModel({routes},{bases:'FIXED',...o}),by=(r,id)=>r.model.members.find(x=>x.id===id),port=(r,id)=>r.model.joint_ports.find(p=>p.id===id).xyz_m;

test('joints become shared ports in metres with Y up, and only column feet are supported',()=>{
 const r=build(portal());assert.deepEqual([r.summary.members,r.summary.joints,r.summary.supports,r.summary.parts],[3,4,2,1]);
 assert.deepEqual(r.model.supports.map(s=>s.xyz_m),[[0,0,0],[6,0,0]]);assert.ok(r.model.supports.every(s=>s.restraint_6dof.length===6&&s.restraint_6dof.every(v=>v===true)));
 for(const x of r.model.members){assert.deepEqual([x.xi_m,x.yi_m,x.zi_m],port(r,x.ni_port));assert.deepEqual([x.xj_m,x.yj_m,x.zj_m],port(r,x.nj_port));}
 assert.equal(by(r,'C1').nj_port,by(r,'B1').ni_port);assert.deepEqual([by(r,'C1').role,by(r,'B1').role],['column','beam']);
 assert.deepEqual(build([m('Y1',UB,[0,1000,2000],[0,3000,2000])],{bases:'NONE'}).model.joint_ports.map(p=>p.xyz_m),[[0,2,-1],[0,2,-3]]);
});
test('a member is split where another joins, and keeps its full length for buckling',()=>{
 const r=build([...portal(),m('M1',UB,[0,0,2000],[6000,0,2000])]),[a,b]=['C1_1','C1_2'].map(id=>by(r,id));
 assert.equal(r.summary.elements,6);assert.equal(a.nj_port,b.ni_port);assert.equal(a.nj_port,by(r,'M1').ni_port);assert.equal(a.physical_span_id,b.physical_span_id);
 for(const x of [a,b])assert.deepEqual([x.Le_x_m,x.Le_y_m,x.L_ltb_m,x.provenance.physical_span_m],[4.5,4.5,4.5,4.5]);assert.equal(by(r,'B1').Le_x_m,null);
});
test('orientation: zero is a beam on edge; plumb members and roll are turned to match',()=>{
 const rot=(section,a,b,rollDeg)=>build([m('R',section,a,b,{rollDeg})],{bases:'NONE'}).model.members[0].rotation_deg,same=(a,b)=>assert.ok(Math.abs(((a-b)%360+540)%360-180)<1e-4,a+' is not '+b);
 same(rot(UB,[0,0,0],[5000,0,0],0),0);same(rot(UB,[0,0,0],[0,5000,0],0),0);
 // Checked against the SteelSections solver: the depth of a plumb member runs north, a quarter turn from its zero.
 same(Math.abs(rot(UC,[0,0,0],[0,0,5000],0)),90);same(Math.abs(rot(UB,[0,0,0],[5000,0,0],90)),90);same(Math.abs(rot('EA 80x80x10',[0,0,0],[5000,0,0],0)),45);
});
test('nothing is assumed silently: bases, grade and basis must be known',()=>{
 assert.throws(()=>build(portal(),{bases:undefined}),/column bases/);assert.throws(()=>build(portal({grade:'S460'})),/Choose the steel grade/);assert.throws(()=>build(portal(),{codeBasis:'X'}),/design basis/);
 assert.equal(build(portal()).model.grade,'S355');assert.equal(build(portal()).model.interface_loads.length,0);for(const k of ['array_defs','array_instances','foundations','sleepers','custom_sections'])assert.deepEqual(build(portal()).model[k],[],k);
 const mixed=[...portal(),m('B9',UB,[0,0,2000],[6000,0,2000],{grade:'S275'})];assert.deepEqual(analysisGrade(mixed),{grade:'S275',mixed:true});assert.match(build(mixed).warnings.join(),/more than one grade.*S275/);
 assert.match(build(portal({grade:'S275'}),{grade:'S355'}).warnings.join(),/another grade/);
 const odd=portal();odd[2].spec={...odd[2].spec,custom:{...odd[2].spec.custom,'STEEL-SECTION':'HEB 200'}};assert.throws(()=>build(odd),/catalogue section first: B1/);
});
test('missing supports, offsets, elastic-only sections and transfer columns are reported',()=>{
 const w=(routes,o)=>build(routes,o).warnings.join(' ');assert.match(w(portal(),{bases:'NONE'}),/No supports are sent/);assert.match(w([...portal(),m('F',UB,[0,9000,0],[1000,9000,0])]),/1 separate part of the frame has no support/);
 assert.match(w([...portal(),m('B2',UB,[0,0,2000],[6000,0,2000],{insertionPoint:'TOP-CENTRE'})]),/not drawn on the centre of area: B2/);
 const stub=build([...portal(),m('P1',UC,[3000,0,4500],[3000,0,6000])]);assert.equal(stub.summary.supports,2);assert.match(stub.warnings.join(),/P1/);
 const upn=build(portal().concat(m('U1','UPN 100',[0,0,2000],[6000,0,2000])));assert.match(upn.warnings.join(),/no strength check for UPN 100/);assert.match(Object.values(upn.model.metadata.published_section_bindings)[0],/^[0-9a-f]{64}$/);
});
test('large site coordinates are moved near the origin and the move is recorded; marks used twice stay apart',()=>{
 const far=portal().map(r=>({...r,nodes:r.nodes.map(n=>({...n,x:n.x+5e8,y:n.y+2.5e9}))})),r=build(far);assert.deepEqual(r.model.supports.map(s=>s.xyz_m),[[0,0,0],[6,0,0]]);assert.deepEqual(r.model.metadata.source_origin_mm,{x:5e8,y:2.5e9,z:0});assert.match(r.notes.join(),/origin is moved/);
 const two=portal();two[1].spec={...two[1].spec,custom:{...two[1].spec.custom,'STEEL-MARK':'C1'}};const ids=build(two).model.members.map(x=>x.id);assert.equal(new Set(ids).size,3);
});
