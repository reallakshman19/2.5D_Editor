import {readFileSync} from 'node:fs';
import {ASIM_1835} from './benchmark-source-manifest.mjs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
// Read immutable Git object bytes, not a worktree subject to Windows autocrlf.
export function readAsimFixture(){
 const blob='d6fbe847772b4418305a309a8e0752000729b2f8',bytes=execFileSync('git',['-C','.aa3-upstream','cat-file','blob',blob],{maxBuffer:16*1024*1024});
 const gitHash=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 assert.equal(gitHash,blob,'Pinned source Git blob identity');
 const sha256=createHash('sha256').update(bytes).digest('hex');console.log('ASIM_SOURCE '+JSON.stringify({bytes:bytes.length,gitHash,sha256,reportSha256Matches:sha256==='e9a51723444e9490f5dff9c1ff4a5c56191873033d11a289946746ff1072c5da'}));
 return bytes;
}

export function readAsim1835Fixture({path=process.env.ASIM_1835_PATH,checkout=process.env.AA3_CHECKOUT||'.aa3-upstream'}={}){
 const m=ASIM_1835,bytes=path?readFileSync(path):execFileSync('git',['-C',checkout,'cat-file','blob',m.blob],{maxBuffer:m.crlfBytes*2});
 const sha256=createHash('sha256').update(bytes).digest('hex');
 const representation=bytes.length===m.lfBytes&&sha256===m.lfSha256?'LF':bytes.length===m.crlfBytes&&sha256===m.crlfSha256?'CRLF':null;
 assert.ok(representation,'B01 source bytes do not match either pinned representation');
 if(!path){assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),m.blob);}
 const parsed=JSON.parse(bytes),roots=parsed.objects;
 assert.equal(parsed.schema,'inputxml-managed-stage/v1');assert.equal(roots.length,m.roots);
 let count=0;const visit=n=>{for(const c of n.children||[]){count++;visit(c);}};roots.forEach(visit);
 assert.equal(count,m.children);
 const receipt={benchmark:'B01',representation,bytes:bytes.length,sha256,roots:roots.length,children:count};
 console.log('ASIM1835_SOURCE '+JSON.stringify(receipt));return {bytes,parsed,receipt};
}

// Unenriched original raw source, independent of the 1885 enriched fixture.
export function readRawSjsonFixture(checkout=process.env.AA3_CHECKOUT||'.aa3-upstream'){
 const blob='f3400dc9cbffa079d89ad850f0acc7a3709a21d9',bytes=execFileSync('git',['-C',checkout,'cat-file','blob',blob],{maxBuffer:2*1024*1024});
 assert.equal(bytes.length,733806);assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),blob);
 return {bytes,parsed:JSON.parse(bytes),receipt:{blob,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}};
}
