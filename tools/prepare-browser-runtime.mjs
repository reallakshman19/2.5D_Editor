// Shared preparation for local static serving and deployment.
import {existsSync} from 'node:fs';
import {readFile,mkdir,rename,rm,mkdtemp} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {PCD_REVISION,PCD_FAMILIES} from '../data/catalogue/source-pin.js';
const arg=name=>{const i=process.argv.indexOf(name);return i<0?undefined:process.argv[i+1];};
const source=resolve(arg('--source')||process.env.PCD_SOURCE||'.pcd-upstream'),target=resolve(arg('--target')||'.');
const snapshot=join(target,'data/catalogue/snapshot'),repository=process.env.PCD_REPOSITORY_URL||'https://github.com/reallakshman19/PipeComponentData.git';
const run=(cmd,args)=>execFileSync(cmd,args,{stdio:'inherit'});
async function verified(path){
 try{const m=JSON.parse(await readFile(join(path,'manifest.json'),'utf8'));
  if(m.schema!=='editor-pcd-snapshot/v1'||m.revision!==PCD_REVISION||m.families.length!==PCD_FAMILIES.length)return false;
  for(const family of PCD_FAMILIES){const f=m.families.find(x=>x.family===family);if(!f||f.file!==family.toLowerCase()+'.json')return false;
   const bytes=await readFile(join(path,f.file)),pack=JSON.parse(bytes);
   if(createHash('sha256').update(bytes).digest('hex')!==f.sha256||pack.revision!==PCD_REVISION||pack.family!==family||pack.rows.length!==f.rowCount||!f.rowCount)return false;
  }return true;
 }catch{return false;}
}
async function prepareCatalogue(){
 if(await verified(snapshot)){console.log('Catalogue verified at '+PCD_REVISION);return;}
 if(!existsSync(source)){await mkdir(source,{recursive:true});run('git',['-C',source,'init']);run('git',['-C',source,'remote','add','origin',repository]);}
 let head='';try{head=execFileSync('git',['-C',source,'rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}catch{}
 if(head!==PCD_REVISION){
  if(arg('--source')||process.env.PCD_SOURCE||head)throw Error('Use a separate PipeComponentData checkout at '+PCD_REVISION);
  run('git',['-C',source,'fetch','--depth=1','origin',PCD_REVISION]);run('git',['-C',source,'checkout','--detach','FETCH_HEAD']);
 }
 await mkdir(dirname(snapshot),{recursive:true});const temp=await mkdtemp(join(dirname(snapshot),'.snapshot-'));
 try{run(process.execPath,['tools/sync-pcd-catalogue.mjs',source,temp]);if(!await verified(temp))throw Error('Generated catalogue failed source integrity check');
  await rm(snapshot,{recursive:true,force:true});await rename(temp,snapshot);
 }finally{await rm(temp,{recursive:true,force:true});}
}
try{await prepareCatalogue();}catch(e){console.warn('Catalogue unavailable: '+e.message+'; manual modelling remains available.');}
// Both UXML entry points require the existing browser shim for the vendored
// public PCD index. Bundle workers, not the app, and keep all runtime local.
for(const [entry,file] of [['formats/engineering/export-uxml.js','generated-uxml-export.js'],['js/geometry-assembly-worker.js','generated-geometry-assembly.js']]){
 const out=join(target,'runtime/engineering',file);await mkdir(dirname(out),{recursive:true});
 try{const args=[entry,'--bundle','--format=esm','--platform=browser','--minify','--alias:node:assert/strict=./vendor/shims/node-assert.js','--alias:node:assert=./vendor/shims/node-assert.js','--outfile='+out];
  if(process.env.npm_execpath)run(process.execPath,[process.env.npm_execpath,'exec','--yes','--package=esbuild@0.25.12','--','esbuild',...args]);
  else if(process.platform==='win32'){const cli=join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js');if(!existsSync(cli))throw Error('Use npm run prepare:runtime to resolve the installed npm CLI');run(process.execPath,[cli,'exec','--yes','--package=esbuild@0.25.12','--','esbuild',...args]);}
  else run('npx',['--yes','esbuild@0.25.12',...args]);console.log('Browser UXML worker prepared: '+out);
 }catch(e){console.warn(file+' build unavailable: '+e.message+'; other editing remains available.');}
}
