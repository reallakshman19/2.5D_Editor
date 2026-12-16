// WT-01 SP-03 step 1: fill the class rules with catalogue-backed B16.9 tee and reducer rules.
import {createCatalogueLibrary} from '../../data/catalogue/library.js';
import {starterFittingRules,mergeStarterRules} from '../../core/engineering/starter-fitting-rules.js';
let library=null;
export function appendStarterFittingRules(root,rulesInput,status){
 const b=document.createElement('button');b.type='button';b.dataset.action='starter-fitting-rules';
 b.textContent='Fill starter fitting rules (B16.9 butt-weld tees and reducers)';
 b.title='Adds a rule per size: STD up to NPS 10 (equal to Sch 40 there), Sch 40 above where the catalogue has it. Reducers adopt the matching pipe-end OD and wall (not a certified fitting wall). Existing rules are kept. Save or preview the class to apply.';
 b.onclick=async()=>{
  try{
   library??=createCatalogueLibrary();
   const rows=[...await library.loadFamily('FITTING'),...await library.loadFamily('REDUCER')];
   const merged=mergeStarterRules(JSON.parse(rulesInput.value.trim()||'[]'),starterFittingRules(rows));
   rulesInput.value=JSON.stringify(merged.rules,null,2);rulesInput.dispatchEvent(new Event('input',{bubbles:true}));
   status.textContent=merged.added?merged.added+' starter fitting rules added; preview or save the class to apply':'Class already has every starter fitting rule';
  }catch(e){status.textContent=e.message;}
 };
 root.append(b);
}
