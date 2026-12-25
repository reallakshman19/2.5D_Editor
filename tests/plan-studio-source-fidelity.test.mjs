import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteEngine} from '../editor/route-engine.js';
import {createSteelMemberRoute} from '../core/engineering/steel-member.js';
import {serializeEngineeringExport} from '../formats/engineering/export-snapshot.js';
import {uxmlToCeg} from '../formats/uxml/ceg-uxml-bridge.js';
import {hydrateEditableUxml} from '../formats/uxml/editable-uxml-import.js';
import {parseUxmlToPlanDocument,resolveSectionProps,serializePlanDocToFullUxmlV21} from '../js/popups/plan/uxml-universal-parser.js';
import {computeDynamicPlanMTO,getPlanMeta,makeInitialPlanState} from '../js/popups/plan/plan-mto-engine.js';
import {getDetailCards,getOptText,renderPlanSvg,renderThreeSheetA3Html} from '../js/popups/plan/plan-svg-sheets.js';
import {buildPlanPdfBytes} from '../js/popups/plan/plan-export-writers.js';
import {buildStandardUxmlZ,gunzipUxml,gzipUxml,readUxmlContainer} from '../js/popups/shared/uxml-transport.js';

const item=o=>`    <Item data='${JSON.stringify(o).replace(/&/g,'&amp;').replace(/'/g,'&apos;').replace(/</g,'&lt;')}'/>`;
const section=(tag,rows)=>`  <${tag}>\n${rows.map(item).join('\n')}\n  </${tag}>`;
// The acceptance witness of GLB-UXML-IR02: nothing in it matches Plan Studio's own standard details.
const witnessParts={
 components:[{id:'C1',type:'STEEL-MEMBER',sectionRef:'W8X31-SRC',material:'ASTM A992',orientation:'VERTICAL',anchorIds:['C1:1','C1:2'],localFrame:{memberAxis:[0,0,1],majorAxis:[1,0,0],webPlaneAxis:[0,1,0],rollDeg:90},physicalEnds:{startSetbackMm:0,endSetbackMm:0,workPointLengthMm:2000,cutLengthMm:2000},draftingRole:{memberMark:'C1'},rawAttributes:{'STEEL-SECTION':'W8X31-SRC',NOTE:'keep <this> & that'}}],
 anchors:[{id:'C1:1',componentId:'C1',role:'EP1',point:{x:0,y:0,z:0}},{id:'C1:2',componentId:'C1',role:'EP2',point:{x:0,y:0,z:2000}}],
 templates:[{templateId:'CUSTOM-BP6',detailRef:'D1X',family:'BASE_PLATE',parts:[{partKey:'PLATE',shape:'BASE_PLATE',material:'ASTM A36',thicknessMm:25,lengthXjMm:400,widthYjMm:400,heightZjMm:25},{partKey:'GROUT',shape:'GROUT_PAD',material:'NON_SHRINK_GROUT',thicknessMm:40,lengthXjMm:400,widthYjMm:400,heightZjMm:40}],boltGroups:[{groupKey:'ANCHOR_BOLTS',rows:2,cols:3}],welds:[{weldKey:'COL',legMm:9,allAround:true}]}],
 supports:[{id:'S1',componentId:'C1',templateId:'CUSTOM-BP6',detailRef:'D1X'}],
 holds:[{holdId:'SOURCE-CONTROL',status:'PENDING',description:'Anchor specification by others'}],
};
const witness=(over={})=>{const p={...witnessParts,...over};return [
 '<?xml version="1.0" encoding="utf-8"?>','<!-- made by hand -->','<UXML schemaVersion="uxml-topology-v2.1" profile="UXML-STRUCTURAL-CAD-FULL">',
 `  <Header data='{"projectId":"WITNESS","modelId":"W-1","createdBy":"SteelSections","createdAt":"2026-12-24T08:00:00Z","calcDocumentRef":"CALC-77","axes":{"version":"uxml-axes/2.1","stored":{"id":"PSI116_XYZ_MM","up":"+Z","unit":"mm"},"plantTieIn":{"plantNorthDegFromPlusY":30,"originEastMm":1000,"originNorthMm":2000,"originElevMm":100000},"verticalZeroRollRule":{"webDirAtRollZero":[1,0,0]}},"datumContract":{"zZeroMeaning":"TOP_OF_CONCRETE","status":"CONFIRMED"}}'/>`,
 `  <Units data='{"coordinates":"MM","length":"MM"}'/>`,
 `  <GridSystem data='{"xGrids":[{"label":"7","coordMm":0}],"yGrids":[{"label":"K","coordMm":0}],"levels":[]}'/>`,
 section('SectionCatalog',[{sectionId:'W8X31-SRC',profileShape:'I_SECTION',D_mm:203,B_mm:203,tw_mm:7.2,tf_mm:11,massKgPerM:46.1}]),
 section('Components',p.components),section('Anchors',p.anchors),section('ConnectionTemplates',p.templates),
 ...(p.connections?[section('Connections',p.connections)]:[]),section('Supports',p.supports),section('HoldLedger',p.holds),
 `  <CustomFutureBlock data='{"custom":true}'/>`,'</UXML>',''].join('\n');};
const loaded=(text,name='witness.uxml')=>{const doc=parseUxmlToPlanDocument(text,name),state=makeInitialPlanState();state.sample='uploaded';return {doc,state,meta:()=>getPlanMeta(state,doc),mto:()=>computeDynamicPlanMTO(state,doc),xml(){return serializePlanDocToFullUxmlV21(state,doc,this.meta(),this.mto());}};};
const near=(a,b,t=1e-6)=>assert.ok(Math.abs(a-b)<=t,`${a} is not ${b}`);
const sectionItems=(xml,tag)=>{const m=new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml);return m?[...m[1].matchAll(/data='([^']*)'/g)].map(x=>JSON.parse(x[1].replace(/&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&'))):[];};

test('IR02 quantities come from the bound template, and unknown values stay on hold',()=>{
 const w=loaded(witness()),m=w.mto();
 near(m.rolledMass,92.2);near(m.mPl,31.4);near(m.mGross,123.6);assert.equal(m.totalBolts,6);
 const row=cat=>m.rows.find(r=>r.cat===cat);
 assert.equal(row('Anchor bolts').qty,6);assert.match(row('Anchor bolts').size,/HOLD/);
 assert.match(row('Grout').lv,/^0\.0064/);assert.match(row('Base plate').size,/ASTM A36 400x400x25/);
 assert.equal(JSON.stringify(m.rows).includes('S355'),false);assert.equal(/M20|8\.8/.test(JSON.stringify(m.rows)),false);
 assert.ok(m.holds.some(h=>/diameter/i.test(h)));
});
test('IR02 no edit: the file comes back unchanged, plain, gzip and zip',async()=>{
 const text=witness(),w=loaded(text),xml=w.xml();assert.equal(xml,text);
 assert.equal(new TextDecoder().decode(await gunzipUxml(await gzipUxml(xml))),text);
 assert.equal((await readUxmlContainer((await buildStandardUxmlZ(xml,{})).bytes)).text,text);
});
test('IR02 one explicit edit changes only its own fields and records them',()=>{
 const text=witness(),w=loaded(text);w.state.decisions.H5.value='WEB_PARALLEL_TO_X_GRID_AB';w.state.decisions.H5.confirmed=true;
 const xml=w.xml();
 for(const keep of ['<!-- made by hand -->',"<CustomFutureBlock data='{\"custom\":true}'/>",'keep &lt;this> &amp; that','2026-12-24T08:00:00Z','"createdBy":"SteelSections"','CALC-77','TOP_OF_CONCRETE'])assert.ok(xml.includes(keep),keep);
 const col=sectionItems(xml,'Components')[0];assert.deepEqual(col.localFrame.webPlaneAxis,[1,0,0]);assert.equal(col.localFrame.rollDeg,0);assert.equal(col.sectionRef,'W8X31-SRC');
 assert.equal(Object.keys(col).some(k=>k.startsWith('_')),false);
 for(const tag of ['Anchors','ConnectionTemplates','Supports','SectionCatalog'])assert.deepEqual(sectionItems(xml,tag),sectionItems(text,tag),tag);
 const ledger=sectionItems(xml,'HoldLedger');assert.deepEqual(ledger[0],witnessParts.holds[0]);assert.equal(ledger.length,2);
 assert.match(ledger[1].holdId,/H5/);assert.equal(ledger[1].status,'RESOLVED');assert.deepEqual(ledger[1].affectedFields,['Components/C1/localFrame']);
 const again=loaded(xml);near(again.mto().mGross,123.6);assert.equal(again.xml(),xml);
});
test('source header, datum and orientation are shown, not Plan Studio defaults',()=>{
 const w=loaded(witness()),meta=w.meta();
 assert.equal(meta.calcRef,'CALC-77');assert.deepEqual([meta.originE,meta.originN,meta.originEL,meta.plantNorthDeg],[1000,2000,100000,30]);
 assert.equal(/BS 5950/.test(meta.p.code),false);assert.match(getOptText(w.state,'H4',w.doc),/file.*TOP_OF_CONCRETE/i);
 assert.match(renderPlanSvg(w.state,meta,w.doc),/rotate\(-?90\)/,'the web runs along Y in the file');
 const card=getDetailCards(w.state,meta,w.mto(),w.doc);assert.equal(card.length,1);assert.equal(card[0].tplId,'CUSTOM-BP6');assert.equal(card[0].rows*card[0].cols,6);
 const html=renderThreeSheetA3Html(w.state,meta,w.mto(),w.doc);assert.ok(html.includes('SOURCE-CONTROL')&&html.includes('Anchor specification by others'));
});
test('columns without a stated support get no base plate, and a missing template is a hold',()=>{
 const none=loaded(witness({supports:[]})).mto();assert.equal(none.mPl,0);assert.equal(none.totalBolts,0);assert.equal(none.rows.some(r=>r.cat==='Grout'&&r.qty),false);
 const lost=loaded(witness({supports:[{id:'S1',componentId:'C1',templateId:'GONE'}]})).mto();assert.equal(lost.mPl,0);assert.ok(lost.holds.some(h=>/GONE/.test(h)));
});
test('an unknown section has no invented size or weight, and is not written into the file as one',()=>{
 const notes=[],s=resolveSectionProps('UB 150',notes);assert.equal(s.massKgPerM,null);assert.equal(s.D_mm,null);assert.equal(notes.length,1);
 const odd={...witnessParts.components[0],sectionRef:'MYSTERY-9',rawAttributes:{}};
 const w=loaded(witness({components:[odd]})),m=w.mto();assert.equal(m.rolledMass,0);assert.ok(m.holds.some(h=>/MYSTERY-9/.test(h)));assert.match(m.rows[0].mass,/HOLD/);
});
test('rows are split by section and material instead of taking the first member for all',()=>{
 const c=witnessParts.components[0],two={...c,id:'C2',material:'S275',sectionRef:'UC 203x203x46',anchorIds:['C2:1','C2:2'],draftingRole:{memberMark:'C2'}};
 const m=loaded(witness({components:[c,two],anchors:[...witnessParts.anchors,{id:'C2:1',point:{x:3000,y:0,z:0}},{id:'C2:2',point:{x:3000,y:0,z:2000}}]})).mto();
 const rolled=m.rows.filter(r=>r.cat==='Rolled steel');assert.equal(rolled.length,2);assert.deepEqual(rolled.map(r=>r.qty),[1,1]);
});
test('a custom beam detail survives a column turn, and H6 is the only thing that replaces details',()=>{
 const beam={id:'B1',type:'STEEL-MEMBER',sectionRef:'UB 254x146x31',material:'S275',anchorIds:['B1:1','B1:2'],orientation:'HORIZONTAL'};
 const over={components:[...witnessParts.components,beam],anchors:[...witnessParts.anchors,{id:'B1:1',point:{x:0,y:0,z:1800}},{id:'B1:2',point:{x:3000,y:0,z:1800}}],connections:[{id:'J1',templateId:'CUSTOM-BP6',detailRef:'D2X',supportingComponentId:'C1',supportedComponentId:'B1',entryFace:'COLUMN_WEB_MINOR'}]};
 const w=loaded(witness(over));w.state.decisions.H5.value='WEB_PARALLEL_TO_X_GRID_AB';w.state.decisions.H5.confirmed=true;
 const turned=sectionItems(w.xml(),'Connections')[0];assert.equal(turned.templateId,'CUSTOM-BP6');assert.equal(turned.entryFace,'COLUMN_FLANGE_MAJOR');assert.ok(turned.reviewRequired);
 const m=loaded(witness(over));m.state.decisions.H6.value='MOMENT_FRAME_X_AND_Y';m.state.decisions.H6.confirmed=true;
 const xml=m.xml(),joint=sectionItems(xml,'Connections')[0];assert.equal(joint.templateId,'TPL-MOMENT-ENDPLATE-6M20');assert.equal(joint.previousTemplateId,'CUSTOM-BP6');
 assert.ok(sectionItems(xml,'ConnectionTemplates').some(t=>t.templateId==='TPL-MOMENT-ENDPLATE-6M20'));assert.ok(sectionItems(xml,'ConnectionTemplates').some(t=>t.templateId==='CUSTOM-BP6'));
});
test('a column from the editor keeps its own direction through Plan Studio and back',()=>{
 for(const [roll,web] of [[0,[0,1,0]],[90,[-1,0,0]]]){
  const engine=createRouteEngine();
  try{
   const model={...engine.getState().model,routes:[createSteelMemberRoute({id:'c1',section:'UC 203x203x46',start:{x:0,y:0,z:0},end:{x:0,y:0,z:4000},grade:'S355',rollDeg:roll}),createSteelMemberRoute({id:'b1',section:'UB 254x146x31',start:{x:0,y:0,z:3800},end:{x:5000,y:0,z:3800},grade:'S355'})]};
   const w=loaded(serializeEngineeringExport('uxml',{sourceGraph:null,sourceComponents:[],model}).text,'editor.uxml');
   assert.equal(w.doc.columns.length,1);assert.deepEqual(w.doc.columns[0].localFrame.webPlaneAxis.map(v=>Math.round(v)+0),web);
   const joint=w.doc.Connections.find(c=>c.supportedEnd==='EP1');assert.equal(joint.entryFace,roll?'COLUMN_FLANGE_MAJOR':'COLUMN_WEB_MINOR');assert.match(joint.status,/PROVISIONAL/);
   const back=hydrateEditableUxml(uxmlToCeg(w.xml(),{skipCatalogueEnrichment:true}),'back.uxml').project.model.routes;
   const col=back.find(r=>r.nodes[1].z===4000&&r.nodes[1].x===0);assert.equal(Number(col.spec.custom['STEEL-ROLL-DEG']),roll);
  }finally{engine.dispose();}
 }
});
test('a version-2 column without a stated roll takes the direction of its web when the editor opens it',()=>{
 const flat=web=>{const c={...witnessParts.components[0],localFrame:{...witnessParts.components[0].localFrame,webPlaneAxis:web}};
  return Math.abs(Number(hydrateEditableUxml(uxmlToCeg(witness({components:[c]}),{skipCatalogueEnrichment:true}),'v2.uxml').project.model.routes[0].spec.custom['STEEL-ROLL-DEG']));};
 assert.equal(flat([0,1,0]),0);assert.equal(flat([1,0,0]),90);
});
test('piping supports in a version-1 file are not counted as column bases',()=>{
 const text=`<UXML schemaVersion="uxml-topology-v1"><Header data='{}'/>${section('Components',[{id:'C1',type:'STEEL-MEMBER',anchorIds:['a','b'],rawAttributes:{'STEEL-SECTION':'UC 203x203x46',MATERIAL:'S355'}}])}${section('Anchors',[{id:'a',point:{x:0,y:0,z:0}},{id:'b',point:{x:0,y:0,z:3000}}])}${section('Supports',[1,2,3].map(n=>({id:'PS'+n,supportKind:'GUIDE',hostCandidates:[]})))}</UXML>`;
 const w=loaded(text);const m=w.mto();assert.equal(m.d1Qty,1);assert.equal(sectionItems(w.xml(),'Supports').filter(s=>s.supportKind==='GUIDE').length,3);
});
test('a cut-off file is refused, and cut lengths stated by the editor are kept',()=>{
 assert.throws(()=>parseUxmlToPlanDocument(witness().slice(0,-60),'cut.uxml'),/Incomplete/);
 const engine=createRouteEngine();
 try{
  const route=createSteelMemberRoute({id:'b1',section:'UB 254x146x31',start:{x:0,y:0,z:0},end:{x:5000,y:0,z:0},grade:'S355'});route.spec.custom['STEEL-CUT-START-MM']=100;route.spec.custom['STEEL-CUT-END-MM']=150;
  const w=loaded(serializeEngineeringExport('uxml',{sourceGraph:null,sourceComponents:[],model:{...engine.getState().model,routes:[route]}}).text);
  assert.equal(w.doc.beams[0].physicalEnds.cutLengthMm,4750);
 }finally{engine.dispose();}
});
test('a tray choice adds steel only where there is a tray',()=>{
 const w=loaded(witness()),before=w.mto().rolledMass;for(const [h,v] of [['H2','UNISTRUT_41MM_RAISE_TRAY'],['H3','STUB_2_2000']]){w.state.decisions[h].value=v;w.state.decisions[h].confirmed=true;}
 near(w.mto().rolledMass,before);
});
test('long quantity lists and many details run on to more sheets instead of off the page',()=>{
 const templates=Array.from({length:9},(_,i)=>({...witnessParts.templates[0],templateId:'T'+i}));
 const over={templates,components:templates.map((_,i)=>({...witnessParts.components[0],id:'C'+i,material:'G'+i,draftingRole:{memberMark:'C'+i},anchorIds:['C1:1','C1:2']})),supports:templates.map((t,i)=>({id:'S'+i,componentId:'C'+i,templateId:t.templateId}))};
 const w=loaded(witness(over)),pdf=new TextDecoder('latin1').decode(buildPlanPdfBytes(w.state,w.meta(),w.mto(),w.doc));
 assert.ok(Number(/\/Count (\d+)/.exec(pdf)[1])>=6);assert.ok(pdf.includes('T8'));
 for(const m of pdf.matchAll(/ (-?[\d.]+) Td \(/g))assert.ok(Number(m[1])>=14,'text above the lower frame: '+m[1]);
});
test('the 12-bay sample draws and exports all of its members, and the reference sample keeps its weight',()=>{
 const st=makeInitialPlanState();near(computeDynamicPlanMTO(st,null).mGross,2011.514,.002);
 for(const [sample,columns,beams] of [['sample4',4,7],['pr101',26,123]]){
  st.sample=sample;const meta=getPlanMeta(st,null),mto=computeDynamicPlanMTO(st,null),xml=serializePlanDocToFullUxmlV21(st,null,meta,mto);
  const back=loaded(xml,sample+'.uxml');assert.equal(back.doc.columns.length,columns);assert.equal(back.doc.beams.length,beams);
  near(back.mto().rolledMass,mto.rolledMass,.01);near(back.mto().mGross,mto.mGross,.01);
 }
 assert.ok(renderThreeSheetA3Html(st,getPlanMeta(st,null),computeDynamicPlanMTO(st,null),null).includes('>13<'),'grid 13 is on the sheet');
});
