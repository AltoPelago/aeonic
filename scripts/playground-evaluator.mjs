import { LIMITS as listLimits } from '../src/list.js';
import { LIMITS as stringLimits } from '../src/string.js';
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repository = fileURLToPath(new URL('..', import.meta.url));
const adapters = { list: ['list_operations.py', 'aeonic-list'], string: ['string_operations.py', 'aeonic-string'], wtc: ['../../scripts/wtc-playground-program.py', 'aeonic-temporal-wtc-playground'], offsetMaterialization: ['temporal_known_offset_materialization.py', 'aeonic-temporal-known-offset-materialization'], offsetArithmetic: ['temporal_known_offset_arithmetic.py', 'aeonic-temporal-known-offset-arithmetic'], offset: ['temporal_known_offset.py', 'aeonic-temporal-known-offset'], anchor: ['temporal_civil_anchor.py', 'aeonic-temporal-civil-anchor'], clock: ['temporal_civil_clock.py', 'aeonic-temporal-civil-clock'], datetime: ['temporal_civil_datetime.py', 'aeonic-temporal-civil-datetime'], temporal: ['temporal_civil_date.py', 'aeonic-temporal-civil-date'], comparison: ['aeonic.py', 'aeonic-operations'], finite: ['arithmetic.py', 'aeonic-arithmetic'],
  rational: ['rational_arithmetic.py', 'aeonic-rational-arithmetic'] };
export const PLAYGROUND_LIMITS = Object.freeze({ maxRequestBytes: 262144, maxTransportBytes: 2097152,
  maxResultBytes: 1048576, timeoutMs: 4000, maxConcurrentRequests: 2 });

export function pythonStatus(executable) {
  return new Promise(resolve => {
    const child = spawn(executable, ['--version'], { stdio: ['ignore', 'pipe', 'ignore'] });
    let output = '', settled = false;
    const finish = value => { if (settled) return; settled = true; clearTimeout(timer); resolve(value); };
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish({ available: false, message: 'Python version check timed out.' }); }, 1500);
    child.stdout.on('data', bytes => { if (output.length < 256) output += bytes.toString('utf8').slice(0, 256); });
    child.on('error', () => finish({ available: false, message: 'Python is unavailable. Select a Python 3.9+ executable with --python.' }));
    child.on('close', code => {
      const match = /^Python (\d+)\.(\d+)\.(\d+)/u.exec(output.trim());
      finish(code === 0 && match && (+match[1] > 3 || (+match[1] === 3 && +match[2] >= 9))
        ? { available: true, version: output.trim() } : { available: false, message: 'Python 3.9 or newer is required.' });
    });
  });
}

export function evaluateJavaScript(lane, requestText, { signal, outputPolicyText, timeoutMs = PLAYGROUND_LIMITS.timeoutMs } = {}) {
  return new Promise(resolve => {
    const worker = new Worker(new URL('./playground-worker.mjs', import.meta.url), {
      workerData: { lane, requestText, outputPolicyText }, resourceLimits: { maxOldGenerationSizeMb: 128, stackSizeMb: 4 },
    });
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort);
      void worker.terminate().then(() => resolve({ runtime: 'javascript', ...value }),
        () => resolve({ runtime: 'javascript', ...value }));
    };
    const abort = () => finish({ status: 'error', error: 'Playground run cancelled.' });
    const timer = setTimeout(() => finish({ status: 'error', error: 'Playground execution timed out.' }), timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    worker.on('message', text => {
      try {
        if (typeof text !== 'string' || Buffer.byteLength(text) > PLAYGROUND_LIMITS.maxResultBytes) throw new Error();
        finish({ status: 'completed', result: JSON.parse(text) });
      } catch { finish({ status: 'error', error: 'Invalid or oversized JavaScript result.' }); }
    });
    worker.on('error', error => finish({ status: 'error', error: error.message.slice(0, 512) }));
    worker.on('exit', () => finish({ status: 'error', error: 'JavaScript worker exited without a result.' }));
  });
}

export function evaluatePython(lane, requestText, executable, { signal, outputPolicyText, timeoutMs = PLAYGROUND_LIMITS.timeoutMs } = {}) {
  return new Promise(resolve => {
    const [normalModule, laneId] = adapters[lane];
    const module = outputPolicyText === undefined ? normalModule : 'convenience.py';
    // A fresh, unwritten cache prefix also bypasses existing .pyc files when a
    // source edit has the same size and second-resolution mtime as its predecessor.
    const child = spawn(executable, ['-B', '-X', `pycache_prefix=${join(tmpdir(), 'aeonic-playground-cache', randomUUID())}`,
      fileURLToPath(new URL(`../implementations/python/${module}`, import.meta.url))],
      { cwd: repository, stdio: ['pipe', 'pipe', 'pipe'] });
    const chunks = []; let size = 0, stderr = '', settled = false, closed = false;
    const finish = value => {
      if (settled) return;
      settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort);
      const complete = () => resolve({ runtime: 'python', ...value });
      if (closed) complete();
      else { child.once('close', complete); child.kill('SIGKILL'); }
    };
    const abort = () => finish({ status: 'error', error: 'Playground run cancelled.' });
    const timer = setTimeout(() => finish({ status: 'error', error: 'Playground execution timed out.' }), timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    child.on('error', () => finish({ status: 'error', error: 'Python could not start. Check --python.' }));
    child.stdin.on('error', () => {}); // A timeout/early adapter exit may close stdin first.
    child.stdout.on('data', bytes => {
      if (settled) return;
      size += bytes.length;
      if (size > PLAYGROUND_LIMITS.maxResultBytes) return finish({ status: 'error', error: 'Playground result exceeds 1 MiB.' });
      chunks.push(bytes);
    });
    child.stderr.on('data', bytes => { if (stderr.length < 4096) stderr += bytes.toString('utf8').slice(0, 4096 - stderr.length); });
    child.on('close', code => {
      closed = true;
      if (settled) return;
      try {
        if (code !== 0) throw new Error(stderr.trim() || 'Python exited without a result.');
        const envelope = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!(lane === 'wtc' ? envelope.result?.outcome === 'wtc-program' && Array.isArray(envelope.result.steps) : ['value', 'diagnostic'].includes(envelope.result?.outcome))) throw new Error('Invalid Python result.');
        finish({ status: 'completed', result: envelope.result });
      } catch (error) { finish({ status: 'error', error: error.message.slice(0, 512) }); }
    });
    child.stdin.end(JSON.stringify(outputPolicyText === undefined
      ? { lane: laneId, case_id: 'playground', fixture: { requestText }, policy: lane === 'list' ? { resourceLimits: listLimits } : lane === 'string' ? { resourceLimits: stringLimits } : {} }
      : { capability: lane, requestText, outputPolicyText }));
  });
}
