// Private local runtime only: never modifies deployment workflow.
import {readFile,writeFile,mkdir,copyFile,stat,readdir} from 'node:fs/promises';
import {dirname,resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {args} from './inventory.mjs';
const o=args(),root=resolve(fileURLToPath(new URL('../..',import.meta.url))),destination=resolve(o.out);
if(!o.out||destination===root||!relative(root,destination).startsWith('..'))throw Error('Specify a separate local package directory outside the source checkout');
await mkdir(destination,{recursive:true});
if((await readdir(destination)).length)throw Error('Use an empty package directory to prevent stale runtime files');
const roots=new Set(['assets','core','css','data','domains','editor','formats','geometry','hud','integration','js','macro','runtime','vendor']);
const tracked=execFileSync('git',['-C',root,'ls-files','-z'],{encoding:'utf8'}).split('\0').filter(f=>roots.has(f.split('/')[0])||['index.html','capabilities-status.json','design-canvas.state.json'].includes(f)||/^benchmarks\/[^/]+\.js$/.test(f));
const codecs=['codec.mjs','codec.wasm','geometry-copy.mjs','geometry-copy.wasm','typed-drawing.mjs','typed-drawing.wasm'].map(f=>'runtime/dwg/generated/'+f);
const artifacts=[],warnings=[];
for(const file of [...tracked,...codecs,'runtime/engineering/generated-uxml-export.js']){
 const from=resolve(root,file),to=resolve(destination,file);
 try{await mkdir(dirname(to),{recursive:true});await copyFile(from,to);const bytes=await readFile(to);artifacts.push({file,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});}
 catch(e){if(codecs.includes(file)||tracked.includes(file))throw e;warnings.push(file+': '+e.message);}
}
try{await stat(resolve(root,'data/catalogue/snapshot/manifest.json'));warnings.push('Catalogue snapshot requires separate source-backed prepare:runtime step; not included in this package.');}
catch{warnings.push('Pinned catalogue unavailable locally; manual modelling remains available.');}
const receipt={purpose:'Private local development; not public distribution',sourceHead:execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),workingTree:execFileSync('git',['-C',root,'status','--porcelain'],{encoding:'utf8'}),codecPins:{libredwg:'97c7225596c17430b82fd0161e7eff6beb5b1034',libdxfrw:'d68fb1ed937ad2a74a54f6208277ec10a1b031b0'},artifacts,warnings};
await writeFile(resolve(destination,'dwg-local-manifest.json'),JSON.stringify(receipt,null,2));
console.log(JSON.stringify({destination,artifacts:artifacts.length,warnings}));
