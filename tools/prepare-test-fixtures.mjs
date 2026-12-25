// Fetches what the pinned-source tests need and the repository does not hold:
//   .aa3-upstream                  AA3 benchmark files at the commit pinned in tests/benchmark-source-manifest.mjs
//   integration/cad/node_modules   the locked parser of the CAD source-boundary guard
// Usage: npm run prepare:test-fixtures
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {siblingRepository} from './sibling-repository.mjs';
import {ASIM_1835} from '../tests/benchmark-source-manifest.mjs';
const target='.aa3-upstream',run=(command,args,options={})=>execFileSync(command,args,{stdio:['ignore','pipe','inherit'],encoding:'utf8',...options});
const git=(...args)=>run('git',['-C',target,...args]).trim();
const head=()=>{try{return git('rev-parse','HEAD');}catch{return null;}};
if(existsSync(target)){
 // Never repair or replace a folder this script did not finish creating.
 if(!existsSync(target+'/.git')||head()!==ASIM_1835.commit)throw Error(target+' exists but is not AA3 at '+ASIM_1835.commit+'. Move it away and run this again.');
}else{
 mkdirSync(target);run('git',['init','-q',target]);git('remote','add','origin',siblingRepository(ASIM_1835.repo));
 git('config','core.sparseCheckout','true');
 writeFileSync(target+'/.git/info/sparse-checkout',['/benchmarks/1885Sjson','/benchmarks/Sjson.json','/'+ASIM_1835.path].join('\n')+'\n');
 git('fetch','-q','--depth','1','--filter=blob:none','origin',ASIM_1835.commit);git('checkout','-q','--detach','FETCH_HEAD');
 if(head()!==ASIM_1835.commit)throw Error('AA3 checkout is not the pinned commit');
}
run('npm',['ci','--prefix','integration/cad','--ignore-scripts','--no-audit','--no-fund'],{shell:process.platform==='win32'});
console.log('Test fixtures ready: AA3 '+ASIM_1835.commit.slice(0,7)+', CAD boundary parser');
