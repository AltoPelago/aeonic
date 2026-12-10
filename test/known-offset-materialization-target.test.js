import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { TEMPORAL_KNOWN_OFFSET_MATERIALIZATION_LIMITS as defaults } from '@altopelago/aeonic/temporal-known-offset-materialization';
import { LANES } from '../tools/playground/model.mjs';
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex');

test('materialization evidence binds mutable artifacts and actual provider execution without a frozen claim', () => {
  const record = read('conformance/known-offset-materialization-working.json');
  assert.equal(record.target_status, 'mutable-working'); assert.equal(record.stable_conformance_claim, false);
  assert.equal(record.profile, LANES.offsetMaterialization.profile); assert.equal(LANES.offsetMaterialization.status, 'Working target');
  assert.deepEqual(record.resource_limits, defaults);
  assert.deepEqual(record.capabilities, ['Aeonic.Operations.Temporal.KnownOffset.Materialization']);
  for (const [file, hash] of Object.entries(record.implementation_files_sha256)) assert.equal(sha(file), hash, file);
  for (const [file, hash] of Object.entries(record.report_sha256)) assert.equal(sha('conformance/' + file), hash, file);
  for (const impl of Object.values(record.implementations)) {
    assert.equal(impl.verification, 'author-executed-current-provider');
    const report = read('conformance/' + impl.report);
    assert.equal(report.status, 'passed'); assert.equal(report.target_status, 'mutable-working'); assert.equal(report.target, record.target);
    assert.equal(report.stable_conformance_claim, false); assert.equal(report.semantic_execution, false); assert.equal(report.provider_execution_verified, false);
    assert.equal(report.complete_passing_execution, true); assert.equal(report.protocol_execution, true);
    assert.deepEqual(report.failures, []); assert.equal(report.operation_cases, 248); assert.equal(report.chains, 10);
    assert.equal(report.selector_combinations, 9); assert.equal(report.sut_attempts, 268); assert.equal(report.sut_executions, 268); assert.equal(report.assertions, 268);
    for (const [key, hash] of Object.entries(record.artifact_sha256)) assert.equal(report[key], hash, key);
    assert.deepEqual(report.resource_limits, record.resource_limits); assert.deepEqual(report.helper_hashes, record.helper_sha256);
    const capacity = read('conformance/' + impl.capacity_report);
    assert.equal(capacity.status, 'passed'); assert.equal(capacity.stable_conformance_claim, false);
    assert.equal(capacity.checks, 22); assert.equal(capacity.covered_dimensions.length, 10); assert.equal(capacity.default_threshold_dimensions.length, 8);
    assert.deepEqual(capacity.nonbinding_default_dimensions, ['maxIntermediatePieces', 'maxOutputPieces']);
    assert.equal(capacity.structural_maximum_form_pieces, 366); assert.deepEqual(capacity.defaults, defaults);
    assert.equal(capacity.calibrator_sha256, record.calibrator_sha256);
    for (const path of Object.values(impl.predecessor_reports)) { const previous = read('conformance/' + path); assert.equal(previous.status, 'passed'); assert.equal(previous.target_status, 'immutable-local'); assert.deepEqual(previous.failures, []); }
  }
});

test('materialization driver defaults to mutable next and forwards explicit roots from any cwd', () => {
  const repository = resolve('.'), folder = mkdtempSync(join(tmpdir(), 'aeonic-materialization-driver-'));
  try {
    mkdirSync(join(folder, 'runners'));
    writeFileSync(join(folder, 'runners/run_aeonic_temporal_known_offset_materialization.py'), 'import argparse,json\np=argparse.ArgumentParser()\nfor k in ["manifest","specs-root","cwd","sut","capability-set"]:p.add_argument("--"+k)\nprint(json.dumps(vars(p.parse_args())))\n');
    const invoke = args => {
      const result = spawnSync(process.env.PYTHON || 'python3', [join(repository, 'scripts/run-temporal-known-offset-materialization-cts.py'), ...args], { cwd: tmpdir(), encoding: 'utf8', env: { ...process.env, AEONIC_CTS_ROOT: folder, AEONIC_SPECS_ROOT: 'legacy', AEONIC_KNOWN_OFFSET_MATERIALIZATION_SPECS_ROOT: 'selected' } });
      assert.equal(result.status, 0, result.stderr); return JSON.parse(result.stdout);
    };
    assert.deepEqual(invoke(['--sut', 'adapter --literal "x y"', '--capability-set', 'materialization']), {
      manifest: join(folder, 'cts/aeonic-temporal-known-offset-materialization/v1/aeonic-temporal-known-offset-materialization-cts.v1.next.json'), specs_root: 'selected', cwd: repository, sut: 'adapter --literal "x y"', capability_set: 'materialization',
    });
    assert.match(invoke(['--next']).manifest, /\.next\.json$/u);
    const explicit = invoke(['--cts-root', folder, '--specs-root', 'chosen', '--manifest', 'custom.json', '--cwd', 'provider']);
    assert.equal(explicit.specs_root, 'chosen'); assert.equal(explicit.manifest, 'custom.json'); assert.equal(explicit.cwd, 'provider');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('capacity calibration admits optional scalar diagnostic messages and keeps failure results closed', () => {
  const repository = resolve('.'), folder = mkdtempSync(join(tmpdir(), 'aeonic-materialization-messages-'));
  try {
    const adapter = readFileSync('scripts/temporal-known-offset-materialization-cts-adapter.mjs', 'utf8')
      .replace("'../src/temporal-known-offset-materialization.js'", JSON.stringify(new URL('../src/temporal-known-offset-materialization.js', import.meta.url).href))
      .replace("'../src/rational-json.js'", JSON.stringify(new URL('../src/rational-json.js', import.meta.url).href));
    const stageEncoding = expression => `const write = process.stdout.write.bind(process.stdout);
      process.stdout.write = data => write(data.replace(/"stage":([1-7])(?=[,}])/g, (_, n) => '"stage":' + (${expression})));`;
    const variants = [
      ['message', 'result.message = ' + JSON.stringify('Capacity guard\n💬') + ';', 0],
      ['empty-message', 'result.message = "";', 0],
      ['non-string-message', 'result.message = 7;', 1],
      ['non-scalar-message', 'result.message = "\\ud800";', 1],
      ['unknown-field', 'result.extra = true;', 1],
      ['diagnostic-value', 'result.value = null;', 1],
      ['wrong-outcome', 'result.outcome = "bogus";', 1],
      ['missing-context-path', 'delete result.context.path;', 1],
      ['extra-context-field', 'result.context.extra = true;', 1],
      ['wrong-context-path', 'result.context.path = "/wrong";', 1],
      ['string-context-stage', 'result.context.stage = String(result.context.stage);', 1],
      ['numeric-protocol-ok', '', 1, "const ok = result.outcome === 'value' ? true : 0;"],
      ['decimal-stage', stageEncoding("n + '.0'"), 0],
      ['exponent-stage', stageEncoding("n + 'e0'"), 0],
      ['scaled-stage', stageEncoding("n + '0e-1'"), 0],
      ['zero-exponent-stage', stageEncoding("n + '.000e+0000'"), 0],
      ['fractional-scale-stage', stageEncoding("'0.' + n + 'e1'"), 0],
      ['long-zero-exponent-stage', stageEncoding("n + 'e+' + '0'.repeat(4096)"), 0],
      ['non-integral-stage', stageEncoding("n + '.0000000000000001'"), 1],
      ['boolean-stage', 'result.context.stage = true;', 1],
      ['null-stage', 'result.context.stage = null;', 1],
      ['huge-stage', stageEncoding("n + 'e1000000'"), 1],
      ['object-stage', 'result.context.stage = { text: String(result.context.stage) };', 1],
    ];
    for (const [name, mutation, expected, customOk] of variants) {
      const path = join(folder, name + '.mjs');
      let source = adapter.replace("  const ok = result.outcome === 'value';",
        "  if (result.outcome === 'diagnostic') { " + mutation + " }\n  const ok = result.outcome === 'value';");
      if (customOk) source = source.replace("const ok = result.outcome === 'value';", customOk);
      writeFileSync(path, source);
      const result = spawnSync(process.env.PYTHON || 'python3', ['scripts/calibrate-temporal-known-offset-materialization-capacity.py',
        '--sut', JSON.stringify(process.execPath) + ' ' + JSON.stringify(path)], { cwd: repository, encoding: 'utf8', timeout: 30000 });
      assert.equal(result.error, undefined, name); assert.equal(result.signal, null, name);
      assert.equal(result.status, expected, name + ': ' + result.stderr);
      if (expected === 0) { const report = JSON.parse(result.stdout); assert.equal(report.status, 'passed'); assert.equal(report.checks, 22); }
    }
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
