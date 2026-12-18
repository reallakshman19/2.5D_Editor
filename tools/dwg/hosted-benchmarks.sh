#!/usr/bin/env bash
set -euo pipefail

python3 - <<'PY'
import hashlib, json, os, platform, shutil, subprocess, sys, zipfile
from pathlib import Path

sources = json.loads(Path('tools/dwg/hosted-fixtures.json').read_bytes())['sources']
cases = {entry['id']: entry for entry in sources}
inputs = Path(os.environ['RUNNER_TEMP']) / 'dwg-benchmark-inputs'
inputs.mkdir(parents=True, exist_ok=True)
out = Path('artifacts/dwg-w5')
out.mkdir(parents=True, exist_ok=True)

receipt = {
    'runner': platform.platform(),
    'cpus': os.cpu_count(),
    'memory': Path('/proc/meminfo').read_text().splitlines()[0].strip(),
    'method': 'One isolated Node process per source with a release build of each WebAssembly codec',
    'cases': [],
}
for nominal in [15, 30, 60]:
    key = f'B{nominal}'
    entry = cases.get(key)
    case = {'id': key, 'nominalMB': nominal, 'status': 'SOURCE_UNAVAILABLE'}
    receipt['cases'].append(case)
    if not entry:
        continue
    case.update(source=entry['source'], publisherPage=entry['publisherPage'], url=entry['url'])
    case_out = out / f'benchmark-{key}'
    case_out.mkdir(parents=True, exist_ok=True)
    try:
        file = inputs / entry['path']
        download = (inputs / f'{key}.zip') if 'zipMember' in entry else file
        subprocess.run(['curl', '--fail', '--silent', '--show-error', '--location', '--proto', '=https',
                        '--max-time', '150', '--retry', '1', entry['url'], '-o', str(download)], check=True)
        if 'zipMember' in entry:
            with zipfile.ZipFile(download) as archive, archive.open(entry['zipMember']) as source, file.open('wb') as dest:
                shutil.copyfileobj(source, dest)
        with file.open('rb') as stream:
            version = stream.read(6).decode('ascii')
            stream.seek(0)
            digest = hashlib.file_digest(stream, 'sha256').hexdigest()
        if (file.stat().st_size, version, digest) != (entry['byteLength'], entry['version'], entry['sha256']):
            raise ValueError('Source does not match the size, version or SHA-256 of the publisher file selected')
        case.update(version=version, bytes=file.stat().st_size, sourceSHA=digest)
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError, zipfile.BadZipFile) as error:
        case.update(status='SOURCE_ERROR', error=str(error))
        print(json.dumps(case), flush=True)
        continue

    manifest = inputs / f'{key}.json'
    manifest.write_text(json.dumps({'sources': [entry]}))
    command = ['/usr/bin/time', '-v', '-o', str(case_out / 'resource.txt'),
               'timeout', '--kill-after=15s', '12m', 'node', '--expose-gc', '--max-old-space-size=8192',
               'tools/dwg/edited-scale-replay.mjs', '--manifest', str(manifest), '--root', str(inputs),
               '--ids', key, '--repeat', '1', '--progress', '1', '--out', str(case_out)]
    trace = case_out / 'progress.log'
    with trace.open('w', encoding='utf-8') as output:
        state = subprocess.run(command, stdout=output, check=False)
    for line in trace.read_text(encoding='utf-8', errors='replace').splitlines():
        if line.startswith('{"id":'):
            try:
                case['lastProgress'] = json.loads(line)
            except json.JSONDecodeError:
                continue
    case['exitCode'] = state.returncode
    matrix = case_out / 'matrix.json'
    if matrix.is_file():
        benchmark, = json.loads(matrix.read_bytes())
        case.update(status=benchmark['status'], receipt=str(matrix.relative_to(out)))
    else:
        case['status'] = 'TIME_LIMIT' if state.returncode == 124 else 'PROCESS_FAILED'
    print(json.dumps(case), flush=True)

(out / 'benchmarks.json').write_text(json.dumps(receipt, indent=2), encoding='utf-8')
sys.exit(0 if all(case['status'] == 'EDITED_BINARY_REOPENED' for case in receipt['cases']) else 1)
PY
