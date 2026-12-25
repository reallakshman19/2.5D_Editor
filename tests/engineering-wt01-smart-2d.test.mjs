// WT-01 Smart 2D audit quick fixes (E-32 and later items).
import test from 'node:test';
import assert from 'node:assert/strict';
import {heatmapValue,buildHeatmapRange,componentHeatmapColor} from '../geometry/component-heatmap.js';

test('E-32 T1/T2/P1 heatmap reads canonical TEMPERATURE-n / PRESSURE-1 attributes',()=>{
 const pipe=(t,p)=>({type:'PIPE',attributes:{'TEMPERATURE-1':String(t),'PRESSURE-1':String(p),'TEMPERATURE-2':'21'}});
 const comps=[pipe(250,1500),pipe(180,1500),pipe(120,1500)];
 assert.equal(heatmapValue(comps[0],'T1'),250);assert.equal(heatmapValue(comps[0],'P1'),1500);assert.equal(heatmapValue(comps[0],'T2'),21);
 assert.deepEqual(buildHeatmapRange(comps,'T1'),{min:120,max:250});
 const range=buildHeatmapRange(comps,'T1'),colors=comps.map(c=>componentHeatmapColor(c,'T1',range));
 assert.equal(new Set(colors).size,3);assert.ok(colors.every(c=>c!==0xb8c4d2));
 // Legacy and unit-bearing values still read, in °C.
 assert.equal(heatmapValue({attributes:{T1:'482 F'}},'T1'),250);
 assert.equal(heatmapValue({attributes:{'LFEA-T1-C':'90'}},'T1'),90);
 // Missing or unreadable stays unknown (grey), never zero.
 assert.equal(heatmapValue({attributes:{}},'T1'),null);assert.equal(heatmapValue({attributes:{'TEMPERATURE-1':'hot'}},'T1'),null);
 assert.equal(componentHeatmapColor({attributes:{}},'T1',range),0xb8c4d2);
 // Other fields are unchanged.
 assert.equal(heatmapValue({geometry:{bore:150}},'bore'),150);
});

import {suggestedMaterialDensity} from '../core/engineering/material-density-suggestion.js';
test('E-27 a recognised grade gets a density suggestion; unknown grades get none',()=>{
 for(const m of ['A106-B','ASTM A106 Gr B','A53-B','API 5L X52','A333-6','A335-P11','Carbon steel','CS'])assert.equal(suggestedMaterialDensity(m)?.densityKgM3,7850,m);
 for(const m of ['A312-TP316L','SS316','A403 WP304','Stainless steel'])assert.equal(suggestedMaterialDensity(m)?.densityKgM3,8000,m);
 for(const m of ['','B861 Gr 2','Duplex 2205','HDPE',null,'A1060'])assert.equal(suggestedMaterialDensity(m),null,String(m));
 assert.match(suggestedMaterialDensity('A106-B').basis,/confirm/);
});

import {classCatalogueRequests} from '../core/engineering/catalogue-class-application.js';
test('E-24 a hand-resized span resolves from the class rule for its own size; real overrides are kept',()=>{
 const values={catalogueRules:[{component:'PIPE',size:'DN200',fields:{schedule:'40'}},{component:'PIPE',size:'DN150',fields:{schedule:'40'}}]};
 const route=props=>({id:'R',spec:{size:'200'},segments:[{id:'S',kind:'PIPE',properties:props}]});
 const resized=classCatalogueRequests([route({size:'150'})],values);
 assert.equal(resized.requests.length,1,resized.warnings.join('; '));assert.equal(resized.requests[0].query.size,'150');assert.equal(resized.requests[0].query.schedule,'40');
 for(const props of [{size:'150',schedule:'80'},{size:'150',odMm:168.3},{size:'150',custom:{'CATALOGUE-RECORD-ID':'x'}},{schedule:'40'}]){
  const kept=classCatalogueRequests([route(props)],values);assert.equal(kept.requests.length,0,JSON.stringify(props));assert.match(kept.warnings.join(' '),/override retained/);
 }
});

import {nominalSizeLabel} from '../core/engineering/nominal-size.js';
import {nominalSizeToDn as editorNominal} from '../editor/route-engine-utils.js';
test('E-33 MTO sizes use one format, NPS with DN',()=>{
 for(const [v,label] of [['NPS8','NPS 8 (DN 200)'],['200','NPS 8 (DN 200)'],['DN150','NPS 6 (DN 150)'],['NPS 6','NPS 6 (DN 150)'],['100','NPS 4 (DN 100)'],['50','NPS 2 (DN 50)'],['NPS 1-1/2','NPS 1-1/2 (DN 40)'],['15','NPS 1/2 (DN 15)'],['8"','NPS 8 (DN 200)']])assert.equal(nominalSizeLabel(v),label,v);
 for(const v of ['','NPS6/NPS8','Mixed','7'])assert.equal(nominalSizeLabel(v),v);
 assert.equal(editorNominal('NPS8'),200);
});
