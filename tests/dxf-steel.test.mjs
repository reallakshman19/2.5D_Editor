// Steel members and cable tray in the DXF export: lines with mark and section, or the solids of the catalogue sections.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createSteelMemberRoute,STEEL_FIELDS as F} from '../core/engineering/steel-member.js';
import {steelSection,steelSections} from '../data/catalogue/steel-catalogue.js';
import {outlineProperties,steelOutline} from '../core/engineering/steel-section-outline.js';
import {steelSolid} from '../geometry/steel-member-mesh.js';
import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {readEngineeringDxfProject} from '../formats/dxf/engineering-project-record.js';
import {DxfDocumentParser} from '../formats/dxf/parser/dxf-document-parser.js';
import {planSteelFromDrawing} from '../formats/dxf/semantic/steel-from-drawing.js';

const P=(x,y,z=0)=>({x,y,z}),UB='UB 254x146x31',UC='UC 203x203x46',TRAY='TRAY 300x50x1.5',near=(a,b,by,what)=>assert.ok(Math.abs(a-b)<=by,`${what}: ${a} is not ${b}`);
const member=(id,start,end,o={})=>createSteelMemberRoute({id,section:UB,start,end,grade:'S355',mark:id,...o}),model=(routes,components=[])=>({routes,components,guides:[],connections:[]});
const SOLID={exportDxfSteelMeshes:1},exportDxf=(m,policy={})=>serializeEngineeringExport('dxf',{asShown:true,model:m,policy});
/** The entities by type, from the text itself: coordinates, layer, text, height and angle as they are written. */
function drawn(text){
 const l=text.split('\n'),at=l.findIndex((v,i)=>v==='ENTITIES'&&l[i-1]==='2')+1,all=[];
 for(let i=at;l[i+1]!=='ENDSEC';){const e={type:l[i+1],tags:[]};for(i+=2;l[i]!=='0';i+=2)e.tags.push([+l[i],l[i+1]]);all.push(e);}
 const v=(e,c)=>e.tags.find(t=>t[0]===c)?.[1],n=(e,...codes)=>codes.map(c=>Number(v(e,c)??0)),of=type=>all.filter(e=>e.type===type);
 return {lines:of('LINE').map(e=>({layer:v(e,8),a:n(e,10,20,30),b:n(e,11,21,31)})),texts:of('TEXT').map(e=>({layer:v(e,8),text:v(e,1),at:n(e,10,20,30),height:n(e,40)[0],turn:n(e,50)[0]})),
  meshes:of('MESH').map(e=>{const t=e.tags.slice(e.tags.findIndex(t=>t[0]===92)),nv=+t[0][1],vertices=Array.from({length:nv},(_,i)=>[0,1,2].map(k=>+t[1+3*i+k][1]));let i=1+3*nv;const list=+t[i++][1],faces=[];for(const end=i+list;i<end;){const k=+t[i++][1];faces.push(t.slice(i,i+k).map(x=>+x[1]));i+=k;}const edges=+t[i++][1];i+=2*edges;return {layer:v(e,8),vertices,faces,edges,creases:t[i]};}),types:new Set(all.map(e=>e.type))};
}
/** Signed volume of a closed solid whose faces look outward; throws when an edge is not shared by exactly two faces. */
function volume({vertices:p,faces}){
 const seen=new Map();let sum=0;for(const f of faces){assert.equal(f.length,3);f.forEach((a,i)=>{const b=f[(i+1)%3],k=a+'>'+b;assert.ok(!seen.has(k),'an edge is used twice in one direction');seen.set(k,b+'>'+a);});const [a,b,c]=f.map(i=>p[i].map((v,k)=>v-p[0][k]));sum+=a[0]*(b[1]*c[2]-b[2]*c[1])-a[1]*(b[0]*c[2]-b[2]*c[0])+a[2]*(b[0]*c[1]-b[1]*c[0]);}
 for(const back of seen.values())assert.ok(seen.has(back),'the solid is open');return sum/6;
}
const area=id=>outlineProperties(steelOutline(steelSection(id))).area;

test('every member of a frame is a line with its mark and section, on the layer of its line',()=>{
 const frame=JSON.parse(readFileSync(new URL('fixtures/steel/portal-frame.solidplan',import.meta.url))).model,m={...frame,routes:[...frame.routes,member('CT1',P(0,1000,4640),P(6000,1000,4640),{section:TRAY})]},r=exportDxf(m),d=drawn(r.text);
 assert.deepEqual([r.metrics.omitted,r.metrics.meshes,r.warnings],[0,0,[]]);assert.deepEqual([...d.types],['LINE','TEXT']);assert.equal(d.lines.length,m.routes.length);
 for(const [i,route] of m.routes.entries()){const {a,b,layer}=d.lines[i],xyz=p=>[p.x,p.y,p.z],c=route.spec.custom;assert.deepEqual([a,b],route.nodes.map(xyz));assert.equal(layer,c[F.section]===TRAY?'CABLE TRAY':'STEEL');assert.equal(d.texts[i].text,c[F.mark]+' '+c[F.section]);assert.equal(d.texts[i].layer,layer);}
 // The project inside the file opens again, and the lines alone make the same members in another project.
 assert.deepEqual(readEngineeringDxfProject(r.text).project.model.routes,m.routes);
 const plan=planSteelFromDrawing(DxfDocumentParser.parse(r.text).entities,{sheet:'MODEL',use:'LINES',mmPerUnit:1});assert.equal(plan.members.length,m.routes.length);
});
test('with solids every section of the catalogue is closed, looks outward and has its area times its length',()=>{
 const all=[...steelSections(),...steelSections({trays:true})],routes=all.map((s,i)=>member('M'+i,P(i*1000,7,3),P(i*1000+300,2400+i,1800),{section:s.id,rollDeg:i%4*30})),r=exportDxf(model(routes),SOLID),d=drawn(r.text);
 assert.equal(r.metrics.meshes,all.length);assert.deepEqual(r.warnings,[]);assert.deepEqual([...d.types],['MESH','TEXT']);
 for(const [i,s] of all.entries()){const [a,b]=routes[i].nodes,length=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z),want=area(s.id)*length,mesh=d.meshes[i];near(volume(mesh),want,want*1e-9,s.id);assert.deepEqual(mesh.creases,[95,String(mesh.edges)]);}
});
test('the solid is the one of the 3D view, with cut-backs, turned section and insertion point',()=>{
 const route=member('B1',P(250000,-90000,4000),P(256000,-90000,4000),{rollDeg:30,insertionPoint:'TOP-CENTRE'});Object.assign(route.spec.custom,{[F.cutStartMm]:100,[F.cutEndMm]:250});
 const d=drawn(exportDxf(model([route]),SOLID).text),[mesh]=d.meshes,[a,b]=route.nodes,shown=steelSolid({geometry:{ep1:a,ep2:b},attributes:route.spec.custom}),box=(v,k)=>[Math.min(...v.map(p=>p[k])),Math.max(...v.map(p=>p[k]))];
 near(volume(mesh),area(UB)*5650,1,'volume');const x=box(mesh.vertices,0);near(x[0],250100,1e-6,'start');near(x[1],255750,1e-6,'end');
 shown.geometry.computeBoundingBox();const {min,max}=shown.geometry.boundingBox;near(box(mesh.vertices,2)[1]-box(mesh.vertices,2)[0],(max.y-min.y)*1000,.01,'height');near(box(mesh.vertices,1)[1]-box(mesh.vertices,1)[0],(max.z-min.z)*1000,.01,'width');
 // As a line it joins its neighbours: the cut-backs belong to the solid.
 assert.deepEqual(drawn(exportDxf(model([route])).text).lines[0],{layer:'STEEL',a:[250000,-90000,4000],b:[256000,-90000,4000]});
});
test('the text reads from left to right, beside its member and no longer than it',()=>{
 const at=P(1000,2000,500),L=3000,turn=deg=>P(at.x+L*Math.cos(deg*Math.PI/180),at.y+L*Math.sin(deg*Math.PI/180),500);
 for(const policy of [{},SOLID])for(let deg=0;deg<360;deg+=15){
  const [t]=drawn(exportDxf(model([member('B1',at,turn(deg))]),policy).text).texts,a=t.turn*Math.PI/180,dir=[Math.cos(a),Math.sin(a)],from=[t.at[0]-at.x,t.at[1]-at.y],m=[Math.cos(deg*Math.PI/180),Math.sin(deg*Math.PI/180)];
  assert.ok(t.turn>-90&&t.turn<=90,'it stands on its head at '+deg);near(Math.abs(dir[0]*m[0]+dir[1]*m[1]),1,1e-9,'along the member');
  const along=from[0]*m[0]+from[1]*m[1],end=along+(dir[0]*m[0]+dir[1]*m[1])*t.height*t.text.length;assert.ok(Math.min(along,end)>=0&&Math.max(along,end)<=L,'it leaves the member at '+deg);
  const beside=from[0]*-dir[1]+from[1]*dir[0];near(beside,.4*t.height+(policy===SOLID?251.4/2:0),1e-6,'beside at '+deg);
 }
 const text=(a,b,o)=>drawn(exportDxf(model([member('C1',a,b,o)])).text).texts[0],column=text(P(0,0,0),P(0,0,4000),{section:UC});assert.deepEqual([column.turn,column.at,column.height],[0,[40,40,2000],100]);
 assert.equal(text(P(0,0,0),P(-1,-2,4000)).turn,0,'a column that is not quite plumb');
 assert.equal(text(P(0,0,0),P(200,0,0)).height,10);assert.equal(text(P(0,0,0),P(1000,0,0)).height,Math.floor(700/'C1 UB 254x146x31'.length));
 // Members above each other, and what lies on them, share one line in plan. Their texts form rows and never cover each other.
 for(const policy of [{},SOLID]){
  const levels=[0,1,2,3].flatMap(i=>[member('L'+i,P(0,0,i*3000),P(6000,0,i*3000)),member('R'+i,P(6000,0,i*3000+40),P(1500,0,i*3000+40),{section:TRAY}),member('C'+i,P(6000,0,i*3000),P(6000,0,i*3000+3000),{section:UC})]),rows=drawn(exportDxf(model(levels),policy).text).texts;
  assert.equal(rows.length,12);for(const [i,p] of rows.entries())for(const q of rows.slice(i+1))assert.ok(p.at[0]+p.text.length*p.height<=q.at[0]||q.at[0]+q.text.length*q.height<=p.at[0]||Math.abs(p.at[1]-q.at[1])>=1.3*Math.min(p.height,q.height)-1e-6,p.text+' lies on '+q.text);
  assert.ok(Math.max(...rows.map(r=>r.at[1]))<12*130+260,'the rows are close together');
 }
 // Beams one after the other have room for their texts in the first row.
 assert.deepEqual(drawn(exportDxf(model([0,1,2].map(i=>member('B'+i,P(i*6000,0),P(i*6000+6000,0))))).text).texts.map(t=>t.at[1]),[40,40,40]);
 // The braces of one bay cross in the middle; their texts do not.
 const [p,q]=[text(P(0,0),P(4000,3000)),text(P(4000,0),P(0,3000))];assert.ok(Math.abs(p.at[1]-q.at[1])>1000);
});
test('a member that lacks its section stays in the drawing, and the export says what is missing',()=>{
 const none=member('X1',P(0,0),P(3000,0));delete none.spec.custom[F.section];const unknown=member('X2',P(0,500),P(3000,500));unknown.spec.custom[F.section]='UB 1x1x1';const cut=member('X3',P(0,900),P(3000,900));cut.spec.custom[F.cutStartMm]=5000;
 const m=model([none,unknown,cut]),lines=exportDxf(m);assert.deepEqual(lines.warnings,[]);assert.equal(drawn(lines.text).lines.length,3);assert.deepEqual(drawn(lines.text).texts.map(t=>t.text),['X1','X2 UB 1x1x1','X3 '+UB]);
 const solid=exportDxf(m,SOLID);assert.equal(drawn(solid.text).lines.length,3);assert.equal(solid.metrics.unresolved,3);assert.match(solid.warnings.join('\n'),/X1.*: No steel section assigned; only the member line is drawn\n.*X2.*: Steel section UB 1x1x1 is not in the catalogue; only the member line is drawn\n.*X3.*: the cut-backs leave no steel; only the member line is drawn/);
 // Pipe and fitting solids are asked for on their own.
 assert.equal(exportDxf(m,{exportDxfPipeMeshes:1,exportDxfFittingMeshes:1}).metrics.unresolved,0);
});
test('end caps and other small parts are in the drawing too',()=>{
 for(const type of ['CAP','COUPLING','UNION','CROSS','FILTER','INSTRUMENT','FLANGE_PAIR','EQUIPMENT']){const r=exportDxf(model([],[{id:'x',type,geometry:{ep1:P(0,0),ep2:P(80,0),origin:P(40,0)},attributes:{},metadata:{}}])),d=drawn(r.text);assert.equal(r.metrics.omitted,0,type);assert.deepEqual(d.lines.map(l=>[l.a,l.b]),[[[0,0,0],[80,0,0]]],type);assert.equal(d.texts[0].text,type);}
});
test('a big frame stays quick',()=>{
 const routes=Array.from({length:3000},(_,i)=>member('B'+i,P(i%50*6000,Math.floor(i/50)*4000,0),P(i%50*6000+5500,Math.floor(i/50)*4000,0)));
 for(const [n,policy,limit] of [[3000,{},4000],[400,SOLID,8000]]){const start=performance.now(),r=exportDxf(model(routes.slice(0,n)),policy),ms=performance.now()-start;assert.equal(r.metrics.omitted,0);assert.ok(ms<limit,Math.round(ms)+' ms');}
});
