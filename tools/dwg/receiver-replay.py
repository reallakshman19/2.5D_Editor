#!/usr/bin/env python3
"""Check actual browser-delivered DWGs using separately built native decoders."""
import argparse, hashlib, json, math, os, re, shutil, subprocess
from pathlib import Path
p=argparse.ArgumentParser()
p.add_argument('--browser-dir',required=True,type=Path)
p.add_argument('--libdxfrw',required=True)
p.add_argument('--libredwg',required=True)
p.add_argument('--out',required=True,type=Path)
p.add_argument('--case',action='append',help='Replay only the named fixture ID (repeatable)')
p.add_argument('--corpus-root',type=Path,help='Also reopen each original DWG')
p.add_argument('--manifest',action='append',type=Path,default=[],help='Source manifest for original inputs (repeatable)')
o=p.parse_args()
if bool(o.corpus_root)!=bool(o.manifest):
    p.error('--corpus-root and --manifest must be used together')
o.out.mkdir(parents=True,exist_ok=True)
rows=json.loads((o.browser_dir/'matrix.json').read_bytes())
if o.case:
    missing=set(o.case)-{row['id'] for row in rows}
    if missing:p.error('missing browser receipt IDs: '+', '.join(sorted(missing)))
    rows=[row for row in rows if row['id'] in o.case]
sources={row['id']:row['path'] for manifest in o.manifest for row in json.loads(manifest.read_bytes())['sources']}
def sha256(path):
    with open(path,'rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()

o.libdxfrw=shutil.which(o.libdxfrw) or o.libdxfrw
o.libredwg=shutil.which(o.libredwg) or o.libredwg
builds={key:sha256(path) for key,path in [('libdxfrw',o.libdxfrw),('libredwg',o.libredwg)]}
def receive(path,reader):
    command=[o.libdxfrw,str(path)] if reader=='libdxfrw' else [o.libredwg,'dwg',str(path),os.devnull,os.devnull]
    try:
        result=subprocess.run(command,capture_output=True,text=True,errors='replace',timeout=120)
    except (OSError,subprocess.TimeoutExpired) as error:
        return {'status':'FAIL','stage':'launch-or-timeout','detail':str(error)},None
    if reader=='libdxfrw':
        match=re.search(r'native reader error=(\d+) entityFailures=(\d+)',result.stderr)
        if match:
            number,count=map(int,match.groups())
            stage={7:'read-handles',9:'read-tables',10:'read-blocks',11:'read-entities',12:'read-objects'}.get(number,'dwg-read')
            return {'status':'FAIL','stage':stage,'readerCode':number,'entityFailures':count,'detail':result.stderr.strip()},None
    if result.returncode:
        return {'status':'FAIL','stage':'dwg-read','exitCode':result.returncode,'detail':(result.stdout+result.stderr).strip()},None
    return {'status':'PASS','stage':'dwg-read'},result.stdout

results=[]
for r in rows:
    id=r['id']; i=r['i']
    result={'id':id,'i':i,'sourceSHA':r['sourceSHA'],'target':r['target'],'readerBuildSHA256':builds}
    file=o.browser_dir/f'{id}-{i}.dwg'
    if file.is_file():
        parsed_results={reader:receive(file,reader) for reader in builds}
        result['outputReads']={reader:value[0] for reader,value in parsed_results.items()}
        result['outputSHA']=sha256(file)
    else:
        parsed_results={}
    if o.corpus_root:
        try:
            original=(o.corpus_root/sources[id]).resolve()
            if not original.is_relative_to(o.corpus_root.resolve()):raise ValueError('Original outside corpus root')
            result['originalSHA']=sha256(original)
            if result['originalSHA']!=r['sourceSHA']:raise ValueError('Original SHA differs from browser receipt')
            result['originalReads']={reader:receive(original,reader)[0] for reader in builds}
        except (OSError,KeyError,ValueError) as error:result['originalError']=str(error)
    try:
        sha=result['outputSHA']
        receipt=json.loads((o.browser_dir/f'{id}-{i}.receipt.json').read_bytes())
        assert sha==r['binary']['sha']==receipt['outputSha256'] and sha!=r['sourceSHA']
        assert receipt['nativeGraphAudit']['verifiedPatches']==1
        patch=receipt['patches'][0]
        handle=dict(receipt.get('writerReceipt',{}).get('mapping',[])).get(patch['ref']['handleHex'],patch['ref']['handleHex'])
        result.update(outputSHA=sha,mappedHandle=handle,expected=patch['after'],field=patch['field'])
        check,raw=parsed_results['libdxfrw']
        if check['status']!='PASS':raise ValueError(check)
        parsed=json.loads(raw)
        (o.out/f'{id}-{i}.json').write_text(json.dumps(parsed,indent=2))
        matched=[x for x in parsed['entities'] if x['handle']==handle and x['type']==patch['entityType']]
        assert len(matched)==1
        v=matched[0][patch['field']]
        actual=v if isinstance(v,list) else [v]
        assert len(actual)==len(patch['after']) and all(math.isfinite(a) and abs(a-b)<=1e-8 for a,b in zip(actual,patch['after']))
        result.update(frames=parsed['frames'],parseEntityFailures=parsed['parseEntityFailures'],observed=v,libdxfrw='PASS')
        result['status']='PASS'
    except Exception as e: result.update(status='FAIL',libdxfrw='FAIL',reason=repr(e))
    result['libredwg']=result.get('outputReads',{}).get('libredwg',{}).get('status','FAIL')
    if result['libredwg']!='PASS' or 'originalError' in result or any(r['status']!='PASS' for r in result.get('originalReads',{}).values()):
        result['status']='FAIL'
    results.append(result)
(o.out/'matrix.json').write_text(json.dumps(results,indent=2))
print(f"{sum(r['status']=='PASS' for r in results)}/{len(results)} native binary receivers passed")
raise SystemExit(0 if all(r['status']=='PASS' for r in results) and results else 1)
