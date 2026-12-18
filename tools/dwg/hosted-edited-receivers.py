#!/usr/bin/env python3
"""Replay a recorded edit through independent standalone decoders."""
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def geometry(value, expected):
    values = value if isinstance(value, list) else [value]
    return len(values) == len(expected) and all(
        isinstance(a, (int, float)) and math.isclose(a, b, rel_tol=0, abs_tol=1e-8)
        for a, b in zip(values, expected)
    )


def assess(reader, name, path, patch, handle, owner, expected, temp):
    state = {'status': 'FAIL'}
    inventory = temp / 'inventory.json'
    command = ([str(reader), str(path)] if name == 'libdxfrw' else
               [str(reader), 'dwg', str(path), str(inventory), os.devnull])
    try:
        result = subprocess.run(command, capture_output=True, text=True, errors='replace', timeout=120)
        state['exitCode'] = result.returncode
        if result.stderr:
            state['diagnostics'] = result.stderr[-4000:]
        if result.returncode:
            return state
        if name == 'libdxfrw':
            data = json.loads(result.stdout)
            state['parseEntityFailures'] = data['parseEntityFailures']
            matches = [item for item in data['entities'] if item['handle'] == handle]
            if len(matches) == 1:
                item = matches[0]
                state.update(owner=item['owner'], space=item['space'])
                # libdxfrw retains a null owner for an implicitly owned root entity.
                # Require the decoded space as well, since paper-space roots can also have null owners.
                expected_space = patch['ref']['space']
                owner_ok = item['space'] == expected_space and (
                    item['owner'] == owner or (expected_space in ('model', 'paper') and item['owner'] == '0')
                )
        else:
            data = json.loads(inventory.read_bytes())
            matches = [item for item in data['objects'] if item.get('entity') and item['handleHex'] == handle]
            if len(matches) == 1:
                item = matches[0]
                state.update(owner=item['ownerHex'], space=item['space'])
                owner_ok = item['ownerHex'] == owner and item['space'] == patch['ref']['space']
        if len(matches) != 1:
            state.update(matches=len(matches), issue='edited entity is missing or ambiguous')
            return state
        state['observed'] = item.get(patch['field'])
        if item['type'] == patch['entityType'] and owner_ok and geometry(state['observed'], expected):
            if not state.get('parseEntityFailures'):
                state['status'] = 'PASS'
        return state
    except (OSError, ValueError, KeyError, subprocess.TimeoutExpired) as error:
        state['issue'] = str(error)
        return state


out, build = map(Path, sys.argv[1:])
readers = {'libdxfrw': build / 'receiver-probe', 'libredwg': build / 'native-probe'}
checks = []
with tempfile.TemporaryDirectory() as scratch:
    for case in ['D22', 'N01', 'P01']:
        base = out / f'edits-{case}'
        check = {'id': case, 'status': 'FAIL'}
        checks.append(check)
        try:
            rows = json.loads((base / 'matrix.json').read_bytes())
            row, = rows
            if row['status'] != 'EDITED_BINARY_REOPENED':
                raise ValueError(row.get('reason', row['status']))
            patch = row['patch']
            ref = patch['ref']
            original = Path(row['sourcePath'])
            candidate = base / f'{case}-0.dwg'
            if digest(original) != row['sourceSHA'] or digest(candidate) != row['outputSHA']:
                raise ValueError('Input or output SHA does not match the writer receipt')
            if case == 'D22' and not (
                row['sourceSHA'] == '95cc558d02a2596d13ce2a8da30e22c734a5fba7e0ba990fcf203955674c7f88'
                and ref['handleHex'] == 'BF8C'
                and ref['space'] == 'model'
                and patch['field'] == 'end'
                and geometry(patch['after'], [2907.415143031304, 998.753683151054, 0])
            ):
                raise ValueError('D22 does not use the previously verified edit')
            check.update(sourceSHA=row['sourceSHA'], outputSHA=row['outputSHA'], target=row['version'],
                         patch=patch, mappedHandle=row['mappedHandle'], mappedOwner=row['mappedOwner'])
            cases_to_read = {
                'original': (original, ref['handleHex'], ref['ownerHex'], patch['before']),
                'edited': (candidate, row['mappedHandle'], row['mappedOwner'], patch['after']),
            }
            for label, (path, handle, owner, expected) in cases_to_read.items():
                check[label] = {
                    name: assess(reader, name, path, patch, handle, owner, expected, Path(scratch))
                    for name, reader in readers.items()
                }
            if all(check[label][name]['status'] == 'PASS' for label in cases_to_read for name in readers):
                check['status'] = 'PASS'
        except (OSError, ValueError, KeyError) as error:
            check['issue'] = str(error)
        print(json.dumps(check))
(out / 'edited-receivers.json').write_text(json.dumps(checks, indent=2), encoding='utf-8')
sys.exit(0 if all(check['status'] == 'PASS' for check in checks) else 1)
