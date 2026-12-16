// WT-01 SP-03 step 1 (E-28): a starter class for B16.9 butt-weld fittings, so tees and reducers
// resolve a catalogue record (and so a mass) by size. Built from the catalogue's own rows:
// Sch 40 where the catalogue has that row (it matches Sch 40 pipe by schedule); otherwise STD up to
// NPS 10, where STD and Sch 40 are the same wall.
import {canonicalNps} from '../../data/catalogue/nominal.js';
import {npsToDn} from './nominal-size.js';
import {normalizeCatalogueRules} from './catalogue-class-rules.js';
// Reducer rows carry no wall and OD to the whole mm; the starter class adopts the matching
// pipe-end OD and wall explicitly (the Catalogue dialog's same choice).
const FAMILIES=[{component:'TEE',fields:{endType:'BW'}},{component:'REDUCER',fields:{pipeEnds:'MATCHING_PIPE'}}];
const npsValue=t=>{const m=String(t).match(/^(\d+)(?:\+(\d+)\/(\d+))?$/);return m?Number(m[1])+(m[2]?Number(m[2])/Number(m[3]):0):null;};
export function starterFittingRules(rows=[]){
 const rules=[];
 for(const {component,fields} of FAMILIES){
  const bySize=new Map();
  for(const r of rows){if(r.component!==component)continue;const n=canonicalNps(r.nominalNps);if(!n)continue;if(!bySize.has(n))bySize.set(n,new Set());bySize.get(n).add(String(r.schedule||'').toUpperCase());}
  for(const [n,schedules] of [...bySize].sort((a,b)=>npsValue(a[0])-npsValue(b[0]))){
   const nps=npsValue(n),schedule=schedules.has('40')?'40':nps<=10&&schedules.has('STD')?'STD':null;if(!schedule)continue;
   const dn=npsToDn(nps),f={schedule,...fields};
   rules.push({component,size:'NPS '+n,fields:f});if(dn)rules.push({component,size:'DN '+dn,fields:{...f}});
  }
 }
 return normalizeCatalogueRules(rules);
}
// Add starter rules that the class does not already have (same component, size, branch, angle).
export function mergeStarterRules(existing=[],starter=[]){
 const key=r=>[r.component,r.size,r.branchSize||'',r.angle??''].join('|'),have=new Set(normalizeCatalogueRules(existing).map(key));
 const added=starter.filter(r=>!have.has(key(r)));
 return {rules:[...existing,...added],added:added.length};
}
