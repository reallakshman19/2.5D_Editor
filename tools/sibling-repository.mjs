import {execFileSync} from 'node:child_process';
/** Address of a repository with the same owner as this checkout, so that no owner is written into the source. */
export function siblingRepository(name,origin=execFileSync('git',['config','--get','remote.origin.url'],{encoding:'utf8'}).trim()){
 const at=origin.replace(/\/+$/,'').lastIndexOf('/');
 if(at<0)throw Error('This checkout has no origin to find '+name+' beside');
 return origin.slice(0,at+1)+name+'.git';
}
