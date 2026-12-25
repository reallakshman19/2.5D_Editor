import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {execFileSync} from 'node:child_process';
import {APP_STORAGE_KEYS,readBrandStorage} from '../core/branding.js';
import {PROJECT_FORMAT,parseProject,serializeProject} from '../core/engineering/project-format.js';
import {catalogueSourceUrl} from '../core/engineering/catalogue-source-link.js';
import {openProjectDb} from '../runtime/engineering/project-db.js';
import {canOpen,isProjectFile,projectFileName} from '../js/ui/work-files.js';
import {siblingRepository} from '../tools/sibling-repository.mjs';

// The names used before the product was renamed, put together here so that they stay out of the source.
const OLD=String(5*5)+'d',OLD_POINT=String(5/2)+'d';

test('a project saved before the rename opens and is saved under the new format',()=>{
 const text=gunzipSync(readFileSync(new URL('fixtures/pr41-benchmark/R22-final.solidplan.gz',import.meta.url))).toString('utf8'),saved=JSON.parse(text);
 assert.equal(saved.format,'engineering-'+OLD_POINT+'-project');
 const {project}=parseProject(text);assert.equal(JSON.parse(serializeProject(project)).format,PROJECT_FORMAT);assert.equal(project.format,PROJECT_FORMAT);assert.deepEqual(project.model.routes.map(r=>r.id),saved.model.routes.map(r=>r.id));
 assert.throws(()=>parseProject(JSON.stringify({...saved,format:'engineering-other-project'})),/Unsupported/);
});
test('files saved before the rename are still project files',()=>{
 for(const name of ['Unit 12.solidplan','Unit 12.eng'+OLD,'UNIT.ENG'+OLD.toUpperCase()])assert.ok(isProjectFile(name)&&canOpen(name),name);
 assert.equal(projectFileName('Unit 12.eng'+OLD),'Unit 12.solidplan');assert.equal(projectFileName('Unit 12.solidplan'),'Unit 12.solidplan');assert.equal(projectFileName('a/b'),'a-b.solidplan');
 assert.equal(canOpen('photo.jpg'),false);assert.equal(canOpen('model.uxmlz'),true);
});
test('settings stored before the rename are carried over, newer ones win',()=>{
 const values=new Map([['editor-'+OLD+'-theme','light'],['editor-'+OLD+':macro-script-library:v1','{"entries":[1]}'],['glb-pcf-editor-theme','dark']]);
 const storage={get length(){return values.size;},key:i=>[...values.keys()][i],getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
 assert.equal(readBrandStorage(storage,APP_STORAGE_KEYS.theme),'light');assert.equal(readBrandStorage(storage,APP_STORAGE_KEYS.macros),'{"entries":[1]}');
 assert.equal(readBrandStorage(storage,APP_STORAGE_KEYS.masterdb),null);
 values.set(APP_STORAGE_KEYS.theme,'dark');assert.equal(readBrandStorage(storage,APP_STORAGE_KEYS.theme),'dark');assert.ok(values.has('editor-'+OLD+'-theme'));
});
test('recovery copies stored before the rename stay in use',async()=>{
 const old='engineering-'+OLD_POINT+'-projects-v1';
 const opened=async databases=>{let name;const factory={databases,open(n){name=n;const r={};queueMicrotask(()=>{r.result={};r.onsuccess();});return r;}};await openProjectDb(factory);return name;};
 assert.equal(await opened(async()=>[{name:'other'},{name:old}]),old);
 assert.equal(await opened(async()=>[{name:old},{name:'solid-plan-projects-v1'}]),'solid-plan-projects-v1');
 assert.equal(await opened(async()=>[]),'solid-plan-projects-v1');assert.equal(await opened(undefined),'solid-plan-projects-v1');
 assert.equal(await opened(async()=>{throw Error('blocked');}),'solid-plan-projects-v1');
});
test('repositories are found beside this one, without a written owner',()=>{
 for(const origin of ['https://github.com/someone/editor','https://github.com/someone/editor.git','https://github.com/someone/editor/'])assert.equal(siblingRepository('AA3',origin),'https://github.com/someone/AA3.git');
 assert.equal(siblingRepository('AA3','git@github.com:someone/editor.git'),'git@github.com:someone/AA3.git');
 assert.equal(catalogueSourceUrl('abc','a.csv',7,'someone.github.io'),'https://github.com/someone/PipeComponentData/blob/abc/a.csv#L7');
 assert.equal(catalogueSourceUrl('abc','a.csv',7,'localhost'),null);
});
test('no tracked text names the earlier product or an account',()=>{
 const pattern='(^|[^0-9.])'+OLD_POINT[0]+'[.]5[ -]?d([^a-z0-9]|$)|(eng|editor-)'+OLD+'|PCF-2[.]5|real'+'laksh';
 let found='';try{found=execFileSync('git',['grep','-IilE',pattern,'--',':!test/'],{encoding:'utf8',cwd:new URL('..',import.meta.url)});}catch(e){if(e.status!==1)throw e;}
 assert.equal(found,'');
});
