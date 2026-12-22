#!/usr/bin/env node
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exceedsJsonDepth, parseStrictJson } from '../src/json.js';
import { evaluateJavaScript, evaluatePython, PLAYGROUND_LIMITS, pythonStatus } from './playground-evaluator.mjs';

const assets = new Map(['index.html', 'lists.html', 'lists.mjs', 'strings.html', 'strings.mjs', 'wtc.html', 'wtc.mjs', 'app.mjs', 'model.mjs', 'examples.mjs', 'playground.css']
  .map(name => [`/tools/playground/${name}`, new URL(`../tools/playground/${name}`, import.meta.url)]));
// Only this pure helper is shared with the browser; the source directory stays closed.
assets.set('/src/json.js', new URL('../src/json.js', import.meta.url));
const types = { html: 'text/html', mjs: 'text/javascript', js: 'text/javascript', css: 'text/css' };
const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  'referrer-policy': 'no-referrer' };

function readBody(request, response) {
  return new Promise((resolveBody, reject) => {
    const pieces = []; let bytes = 0, done = false;
    const fail = (message, status = 400) => { if (done) return; done = true; reject(Object.assign(new Error(message), { status })); };
    request.on('data', chunk => {
      if (done) return;
      bytes += chunk.length;
      if (bytes > PLAYGROUND_LIMITS.maxTransportBytes) {
        request.pause(); response.once('finish', () => request.destroy());
        return fail('Playground transport exceeds 2 MiB.', 413);
      }
      pieces.push(chunk);
    });
    request.on('end', () => {
      if (done) return; done = true;
      try { resolveBody(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(pieces))); }
      catch { reject(Object.assign(new Error('Request must be UTF-8.'), { status: 400 })); }
    });
    request.on('error', () => fail('Request was interrupted.'));
    request.on('aborted', () => fail('Request was interrupted.'));
  });
}

export function createPlaygroundServer({ python = process.env.AEONIC_PLAYGROUND_PYTHON || process.env.PYTHON || 'python3' } = {}) {
  if (typeof python !== 'string' || !python.length) throw new TypeError('Python executable must be a nonempty path.');
  let availability, active = 0;
  const getPython = () => availability ??= pythonStatus(python);
  const server = createServer(async (request, response) => {
    const reply = (status, body, type = 'application/json') => {
      if (response.destroyed || response.writableEnded) return;
      response.writeHead(status, { ...headers, 'content-type': `${type}; charset=utf-8`, 'connection': 'close' });
      response.end(request.method === 'HEAD' ? undefined : type === 'application/json' ? JSON.stringify(body) : body);
    };
    try {
      const port = server.address()?.port, host = request.headers.host;
      if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(host) ||
          (request.headers.origin !== undefined && request.headers.origin !== `http://${host}`) ||
          request.headers['sec-fetch-site'] === 'cross-site') return reply(403, { error: 'Use this playground from its local origin.' });
      const pathname = new URL(request.url, 'http://localhost').pathname;
      if (request.method === 'GET' || request.method === 'HEAD') {
        if (pathname === '/api/info') return reply(200, { javascript: process.version, python: await getPython(), limits: PLAYGROUND_LIMITS });
        const file = assets.get(['/', '/tools/playground/'].includes(pathname) ? '/tools/playground/index.html' : pathname);
        if (!file) return reply(404, { error: 'Not found.' });
        return reply(200, await readFile(file, 'utf8'), types[file.pathname.split('.').at(-1)]);
      }
      if (request.method !== 'POST' || pathname !== '/api/evaluate') return reply(405, { error: 'Use GET, HEAD, or POST /api/evaluate.' });
      if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(request.headers['content-type'] ?? '')) return reply(415, { error: 'Use application/json.' });
      if (active >= PLAYGROUND_LIMITS.maxConcurrentRequests) return reply(429, { error: 'Two playground runs are already active. Try again shortly.' });
      active++;
      const controller = new AbortController();
      response.on('close', () => { if (!response.writableEnded) controller.abort(); });
      try {
        const text = await readBody(request, response);
        if (exceedsJsonDepth(text, 1)) return reply(400, { error: 'Playground envelope fields must be scalar.' });
        const body = parseStrictJson(text);
        if (!body || typeof body !== 'object' || Array.isArray(body) ||
            Object.keys(body).some(k => !['lane', 'runtime', 'requestText', 'outputPolicyText'].includes(k)) ||
            !['list', 'string', 'wtc', 'offsetMaterialization', 'offsetArithmetic', 'offset', 'comparison', 'finite', 'rational', 'temporal', 'datetime', 'clock', 'anchor'].includes(body.lane) || !['javascript', 'python', 'both'].includes(body.runtime) ||
            typeof body.requestText !== 'string') return reply(400, { error: 'Expected lane, runtime and requestText.' });
        const combined = Object.hasOwn(body, 'outputPolicyText');
        if (combined && (!['finite', 'rational'].includes(body.lane) || typeof body.outputPolicyText !== 'string')) return reply(400, { error: 'Output policy text is available only for arithmetic.' });
        if (combined && (Buffer.byteLength(body.outputPolicyText) > 16384 || exceedsJsonDepth(body.outputPolicyText, 8))) return reply(413, { error: 'Playground output policy exceeds its text/depth allowance.' });
        if (Buffer.byteLength(body.requestText) + (combined ? Buffer.byteLength(body.outputPolicyText) : 0) > PLAYGROUND_LIMITS.maxRequestBytes) return reply(413, { error: 'Playground logical request exceeds 256 KiB.' });
        if (body.runtime !== 'javascript' && !(await getPython()).available) return reply(503, { error: 'Python is unavailable. Use JavaScript or configure --python.' });
        if (controller.signal.aborted) return;
        const options = { signal: controller.signal, ...(combined ? { outputPolicyText: body.outputPolicyText } : {}) }, pending = [];
        if (body.runtime !== 'python') pending.push(evaluateJavaScript(body.lane, body.requestText, options));
        if (body.runtime !== 'javascript') pending.push(evaluatePython(body.lane, body.requestText, python, options));
        reply(200, { runs: await Promise.all(pending) });
      } finally { controller.abort(); active--; }
    } catch (error) {
      reply(error.status ?? 400, { error: error instanceof SyntaxError ? 'Malformed playground JSON envelope.' : error.message.slice(0, 512) });
    }
  });
  server.requestTimeout = 10000; server.headersTimeout = 5000; server.setTimeout(10000, socket => socket.destroy());
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2), options = {};
    for (let i = 0; i < args.length; i += 2) {
      if (!['--port', '--python'].includes(args[i]) || !args[i + 1] || Object.hasOwn(options, args[i])) throw new Error('Use --port <0..65535> and --python <executable>.');
      options[args[i]] = args[i + 1];
    }
    const rawPort = options['--port'] ?? '4176';
    if (!/^[0-9]+$/u.test(rawPort) || Number(rawPort) > 65535) throw new Error('Port must be an integer from 0 to 65535.');
    const server = createPlaygroundServer({ python: options['--python'] });
    server.on('error', error => { console.error(error.message); process.exitCode = 1; });
    server.listen(Number(rawPort), '127.0.0.1', () => console.log(`Aeonic playground: http://127.0.0.1:${server.address().port}/tools/playground/`));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
