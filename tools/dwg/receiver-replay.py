#!/usr/bin/env python3
"""Check actual browser-delivered DWGs using separately built native decoders."""
import argparse, hashlib, json, math, subprocess
from pathlib import Path
p=argparse.ArgumentParser()
p.add_argument('--browser-dir',required=True,type=Path)
p.add_argument('--libdxfrw',required=True)
p.add_argument('--libredwg',required=True)
p.add_argument('--out',required=True,type=Path)
o=p.parse_args()
o.out.mkdir(parents=True,exist_ok=True)
rows=json.loads((o.browser_dir/'matrix.json').read_bytes())
results=[]
for r in rows:
    id=r['id']; i=r['i']
    result={'id':id,'i':i,'sourceSHA':r['sourceSHA'],'target':r['target']}
    try:
        file=o.browser_dir/f'{id}-{i}.dwg'
        sha=hashlib.sha256(file.read_bytes()).hexdigest()
        receipt=json.loads((o.browser_dir/f'{id}-{i}.receipt.json').read_bytes())
        assert sha==r['binary']['sha']==receipt['outputSha256'] and sha!=r['sourceSHA']
        assert receipt['nativeGraphAudit']['verifiedPatches']==1
        patch=receipt['patches'][0]
        handle=dict(receipt.get('writerReceipt',{}).get('mapping',[])).get(patch['ref']['handleHex'],patch['ref']['handleHex'])
        result.update(outputSHA=sha,mappedHandle=handle,expected=patch['after'],field=patch['field'])
        parsed=json.loads(subprocess.check_output([o.libdxfrw,str(file)],timeout=120))
        (o.out/f'{id}-{i}.json').write_text(json.dumps(parsed,indent=2))
        matched=[x for x in parsed['entities'] if x['handle']==handle and x['type']==patch['entityType']]
        assert len(matched)==1
        v=matched[0][patch['field']]
        actual=v if isinstance(v,list) else [v]
        assert len(actual)==len(patch['after']) and all(math.isfinite(a) and abs(a-b)<=1e-8 for a,b in zip(actual,patch['after']))
        result.update(frames=parsed['frames'],parseEntityFailures=parsed['parseEntityFailures'],observed=v,libdxfrw='PASS')
        result['status']='PASS'
    except Exception as e: result.update(status='FAIL',libdxfrw='FAIL',reason=repr(e))
    try:
        subprocess.run([o.libredwg,'dwg',str(file),'/dev/null','/dev/null'],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=120)
        result['libredwg']='PASS'
    except Exception as e: result.update(status='FAIL',libredwg='FAIL',nativeReason=repr(e))
    results.append(result)
(o.out/'matrix.json').write_text(json.dumps(results,indent=2))
print(f"{sum(r['status']=='PASS' for r in results)}/{len(results)} native binary receivers passed")
raise SystemExit(0 if all(r['status']=='PASS' for r in results) and results else 1)
