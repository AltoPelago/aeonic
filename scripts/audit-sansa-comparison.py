#!/usr/bin/env python3
"""Audit an unchanged SANSA checkout; successful execution is not conformance."""
import argparse
from collections import Counter
import hashlib
import itertools
import json
import os
from pathlib import Path
import runpy
import shlex
import subprocess
from jsonschema.exceptions import ValidationError

ROOT = Path(__file__).resolve().parents[1]


def git(root, *args):
    return subprocess.check_output(['git', '-C', str(root), *args], text=True).strip()


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def classify(expected, observation):
    actual = observation['projected']
    if actual is None:
        return 'adapter_decode_failure'
    if expected['outcome'] == 'value':
        if actual['outcome'] != 'value':
            return 'diagnostic_instead_of_value'
        return 'primitive_value_matches' if actual.get('value') == expected['value'] else 'different_value'
    if actual['outcome'] == 'value':
        return 'value_instead_of_diagnostic'
    return 'diagnostic_reason_matches' if actual['reason'] == expected['reason'] else 'different_diagnostic_reason'


def law_checks(group, observations):
    """Same relation laws as shared Runner.laws, without its contract attestations."""
    n = len(group['values'])
    relations, equality = {}, {}
    missing = []
    for (operation, i, j), observation in observations.items():
        actual = observation['projected']
        allowed = {'less', 'equal', 'greater'} if operation == 'compare' else {'equal', 'notEqual'}
        symbol = actual.get('value', {}).get('value') if actual and actual['outcome'] == 'value' else None
        if symbol not in allowed:
            missing.append('{}/{}/{}'.format(operation, i, j))
        else:
            (relations if operation == 'compare' else equality)[i, j] = symbol
    if missing:
        return {'id': group['id'], 'status': 'incomplete', 'projected_assertions': 0,
                'unavailable_primitives': missing, 'failures': []}
    checks = []
    reverse = {'less': 'greater', 'greater': 'less', 'equal': 'equal'}
    for i, j in itertools.product(range(n), repeat=2):
        checks.append((relations[i, j] == reverse[relations[j, i]], 'reversal'))
        checks.append(((equality[i, j] == 'equal') == (relations[i, j] == 'equal'), 'primitive agreement'))
        if i == j:
            checks.append((relations[i, i] == equality[i, i] == 'equal', 'reflexivity'))
        for k in range(n):
            if relations[i, j] == relations[j, k] and relations[i, j] in {'less', 'greater'}:
                checks.append((relations[i, k] == relations[i, j], 'strict transitivity'))
            if relations[i, j] == 'equal':
                checks.append((relations[i, k] == relations[j, k] and relations[k, i] == relations[k, j], 'equivalence substitution'))
    failures = [label for passed, label in checks if not passed]
    return {'id': group['id'], 'status': 'failed' if failures else 'passed',
            'projected_assertions': 2 * n * n + len(checks), 'failures': failures}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cts-root', type=Path, default=ROOT.parents[1] / 'aeonite-org/aeonite-cts')
    parser.add_argument('--specs-root', type=Path, default=ROOT.parents[1] / 'aeonite-org/aeonite-specs')
    parser.add_argument('--sansa-root', type=Path, default=ROOT.parent / 'sansa')
    parser.add_argument('--report-dir', type=Path, default=ROOT / 'conformance/audits/sansa-snapshot-0.1')
    args = parser.parse_args()
    sansa = args.sansa_root.resolve()
    if git(sansa, 'status', '--porcelain'):
        raise ValueError('Audit requires a clean SANSA checkout')
    sansa_commit = git(sansa, 'rev-parse', 'HEAD')
    sansa_hashes = {name: digest(sansa / name) for name in ['src/index.js', 'package.json']}
    os.environ['AEONIC_AUDIT_SANSA_ROOT'] = str(sansa)
    adapter = ROOT / 'scripts/sansa-comparison-adapter.mjs'
    runner_path = args.cts_root / 'runners/run_aeonic_operations.py'
    tool_hashes = {path: digest(path) for path in [Path(__file__).resolve(), adapter, runner_path]}
    shared = runpy.run_path(str(runner_path), run_name='audit_shared_runner')
    command = ['node', str(adapter)]
    strict_args = argparse.Namespace(
        manifest=args.cts_root / 'cts/aeonic-operations/v1/aeonic-operations-cts.v1.snapshot-0.1.json',
        specs_root=args.specs_root.resolve(), cwd=ROOT, timeout=20.0,
        capability_set='baseline-with-declared-order',
        sut=shlex.join(command + ['--cts']),
        without_declared_order_sut=shlex.join(command + ['--cts', '--without-declared-order']))
    runner = shared['Runner'](strict_args)
    strict = runner.run()
    records, laws = [], []
    executions = 0

    def observe(case):
        nonlocal executions
        envelope = {'lane': 'aeonic-operations', 'case_id': case['id'],
                    'fixture': case['fixture'], 'policy': case.get('policy', {})}
        runner.validators['ctsInput'].validate(envelope)
        completed = subprocess.run(command, input=json.dumps(envelope, ensure_ascii=True),
                                   text=True, encoding='utf-8', capture_output=True, timeout=20)
        if completed.returncode:
            raise ValueError(case['id'] + ': audit harness failure: ' + completed.stderr[:500])
        executions += 1
        return shared['decode'](completed.stdout)

    def record(case, kind):
        observation = observe(case)
        projected = observation['projected']
        exact = False
        if projected is not None:
            ok = projected['outcome'] == 'value'
            output = {'ok': ok, 'errors': [] if ok else [{'code': projected['reason'], 'path': None, 'span': None, 'phase': None}],
                      'warnings': [], 'result': projected}
            try:
                runner.validators['ctsOutput'].validate(output)
                runner.match(case, output)
                exact = True
            except (ValueError, ValidationError):
                pass
        expected = {key: value for key, value in case['expected'].items() if key != 'metadata'}
        entry = {'id': case['id'], 'kind': kind, 'expected': expected, 'exact_contract_match': exact,
                 'classification': classify(case['expected'], observation), **observation}
        records.append(entry)

    for test in runner.tests:
        if test.get('kind') == 'ordering-laws':
            observations = {}
            for i, j in itertools.product(range(len(test['values'])), repeat=2):
                for operation in ['compare', 'equal']:
                    case = {'id': '{}/{}/{}/{}'.format(test['id'], operation, i, j), 'fixture': {'request': {
                        'operation': operation, 'input': {'left': test['values'][i], 'right': test['values'][j], 'policy': test.get('policy', {})}}}}
                    observations[operation, i, j] = observe(case)
            laws.append({**law_checks(test, observations), 'observations': [
                {'operation': op, 'left_index': i, 'right_index': j, **value}
                for (op, i, j), value in observations.items()]})
        elif test.get('kind') == 'resource-boundary':
            record(shared['materialize'](test), 'resource-boundary')
        else:
            record(test, 'operation-case')

    # Additional descriptor ingress probes; these are not part of snapshot 0.1.
    probes = [
        ('numeric_terminal_newline', {'category': 'finiteNumber', 'value': '1\n'}, {'category': 'finiteNumber', 'value': '1'}, '/input/left/value'),
        ('missing_string_payload', {'category': 'string'}, {'category': 'string', 'value': ''}, '/input/left/value'),
        ('boolean_text_false_coercion', {'category': 'boolean', 'value': 'false'}, {'category': 'boolean', 'value': True}, '/input/left/value'),
    ]
    for name, left, right, path in probes:
        record({'id': name, 'fixture': {'request': {'operation': 'equal', 'input': {'left': left, 'right': right}}},
                'expected': shared['diagnostic']('invalid_operand', 4, path)}, 'supplemental-probe')

    if git(sansa, 'rev-parse', 'HEAD') != sansa_commit or git(sansa, 'status', '--porcelain'):
        raise ValueError('SANSA changed during the audit')
    if any(digest(sansa / name) != value for name, value in sansa_hashes.items()):
        raise ValueError('SANSA input changed during the audit')
    if any(not path.exists() or digest(path) != pinned for path, pinned in runner.artifacts.items()):
        raise ValueError('Pinned CTS/specification artifact changed during the audit')
    if any(digest(path) != pinned for path, pinned in tool_hashes.items()):
        raise ValueError('Audit tool or shared runner changed during the audit')
    snapshot_records = [item for item in records if item['kind'] != 'supplemental-probe']
    report = {
        'audit_completed': True, 'stable_conformance_claim': False,
        'scope': 'SANSA exported descriptor value-semantics API; not the query evaluator or other implementations',
        'target': strict['target'], 'manifest_sha256': strict['manifest_sha256'],
        'specification_schema_sha256': strict['specification_schema_sha256'],
        'specification_source_sha256': strict['specification_source_sha256'],
        'shared_runner_sha256': tool_hashes[runner_path],
        'sansa_commit': sansa_commit, 'sansa_version': json.loads((sansa / 'package.json').read_text())['version'],
        'sansa_files_sha256': sansa_hashes,
        'audit_files_sha256': {str(path.relative_to(ROOT)): tool_hashes[path] for path in [Path(__file__).resolve(), adapter]},
        'runtime': subprocess.check_output(['node', '--version'], text=True).strip(),
        'strict_contract': {key: strict[key] for key in ['status', 'stable_conformance_claim', 'operation_cases', 'ordering_groups', 'resource_boundaries', 'sut_executions', 'ordering_assertions']},
        'snapshot_observations': {'operation_cases': sum(item['kind'] == 'operation-case' for item in records),
            'resource_boundaries': sum(item['kind'] == 'resource-boundary' for item in records),
            'ordering_groups': len(laws), 'sut_executions': executions - len(probes),
            'classifications': dict(Counter(item['classification'] for item in snapshot_records)),
            'exact_contract_matches': sum(item['exact_contract_match'] for item in snapshot_records),
            'projected_ordering_groups_passed': sum(group['status'] == 'passed' for group in laws),
            'projected_ordering_assertions': sum(group['projected_assertions'] for group in laws)},
        'supplemental_probes': len(probes),
        'limitations': ['Projection changes result vocabulary only; native outputs are retained.',
            'Aeonic policy, context, admission limits, metadata and staged diagnostics are not synthesized.',
            'requestText uses adapter JSON.parse; decoding success/failure is not native SANSA ingress conformance.',
            'Primitive value agreement and projected laws do not establish operation conformance.',
            'Strict-run ordering groups stop on their first failure; the observation audit expands every pair.'],
        'cases': records, 'ordering_laws': laws,
    }
    args.report_dir.mkdir(parents=True, exist_ok=True)
    (args.report_dir / 'strict-contract.json').write_text(json.dumps(strict, indent=2) + '\n')
    (args.report_dir / 'observations.json').write_text(json.dumps(report, indent=2, ensure_ascii=True) + '\n')
    print(json.dumps({key: report[key] for key in ['audit_completed', 'stable_conformance_claim', 'sansa_commit', 'strict_contract', 'snapshot_observations', 'supplemental_probes']}, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
