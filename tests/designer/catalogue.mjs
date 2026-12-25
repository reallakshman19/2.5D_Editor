// The app's own catalogue snapshot, read from disk, for the designer jobs and stress models.
import {readFile} from 'node:fs/promises';
import {createCatalogueLibrary,createDesignerCatalogueResolver,preloadPipeSections} from '../../data/catalogue/library.js';
import {createMasterDbStore} from '../../data/masterdb-store.js';
import {PCD_FAMILIES} from '../../data/catalogue/source-pin.js';
let loaded=null;
export function loadCatalogue(){
 return loaded??=(async()=>{
  const library=preloadPipeSections(createCatalogueLibrary({read:async name=>JSON.parse(await readFile(new URL('../../data/catalogue/snapshot/'+name,import.meta.url)))}));
  const resolver=createDesignerCatalogueResolver(createMasterDbStore(),library);
  await Promise.all(PCD_FAMILIES.map(f=>library.loadFamily(f)));
  /** The one record with these values; asking for something that is not there or not unique is a mistake in the test. */
  const row=(family,values)=>{const rows=library.rows(family).filter(r=>Object.entries(values).every(([k,v])=>String(r[k]??'')===String(v)));if(rows.length!==1)throw Error(rows.length+' records in '+family+' for '+JSON.stringify(values));return rows[0];};
  const byId=id=>{for(const f of PCD_FAMILIES){const r=library.rows(f).find(r=>r.id===id);if(r)return r;}throw Error('No record '+id);};
  return {library,resolver,row,byId};
 })();
}
