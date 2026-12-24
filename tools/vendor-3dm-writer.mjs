/**
 * Copy the RVM writer of the 3DM project, unchanged, with every module it needs.
 *   node tools/vendor-3dm-writer.mjs --source ../3dm
 * SOURCE.json records the commit and a hash for each file (without CR, which git may change); tests/rvm-export.test.mjs checks them.
 */
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import * as esbuild from 'esbuild';
const at=process.argv.indexOf('--source');if(at<0)throw Error('Give the 3DM checkout: --source <folder>');
const source=path.resolve(process.argv[at+1]),out=fileURLToPath(new URL('../vendor/3dm',import.meta.url)),git=(...a)=>execFileSync('git',['-C',source,...a],{encoding:'utf8'}).trim();
if(git('status','--porcelain','--','src','vendor'))throw Error('The 3DM checkout has changes that are not committed');
const {metafile}=await esbuild.build({absWorkingDir:source,entryPoints:['src/geometry-rvm-compiler.js'],bundle:true,format:'esm',write:false,metafile:true,logLevel:'silent'});
// Licences travel with the code they belong to.
const names=[...Object.keys(metafile.inputs),'vendor/earcut-r160/LICENSE.txt'].sort(),files={};
rmSync(out,{recursive:true,force:true});
for(const name of names){mkdirSync(path.dirname(path.join(out,name)),{recursive:true});cpSync(path.join(source,name),path.join(out,name));files[name]=createHash('sha256').update(readFileSync(path.join(source,name),'utf8').replaceAll('\r\n','\n')).digest('hex');}
writeFileSync(path.join(out,'SOURCE.json'),JSON.stringify({repository:'reallakshman19/3DM',commit:git('rev-parse','HEAD'),entry:'src/geometry-rvm-compiler.js',files},null,1)+'\n');
console.log(names.length+' files from '+git('rev-parse','--short','HEAD'));
