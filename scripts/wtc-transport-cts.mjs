// Boundary adapter only. Resolution stays in the independent Python operation.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const gpPin = 'fae69bce4d9a102a3c43ccdbf3a948a7353ae60b46c4b247067c900e63ac583e';
const [rootArg, schemaPath] = process.argv.slice(2);
const root = realpathSync(rootArg);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const schemaBytes = readFileSync(schemaPath);
assert.equal(hash(schemaBytes), gpPin, 'Unexpected GP schema bytes');
const entries = Object.fromEntries(['sdk', 'aeos'].map(name => {
  const entry = join(root, 'packages', name, 'dist/index.js');
  assert.equal(realpathSync(entry), entry, 'Expected a locally built AEON entry point');
  return [name, entry];
}));
const sdk = await import(pathToFileURL(entries.sdk).href);
const aeos = await import(pathToFileURL(entries.aeos).href);
const schema = aeos.parseSchemaSource(schemaBytes.toString('utf8'));
const ids = JSON.parse(readFileSync(0, 'utf8'));
function checkTransport({id, input: {claim, channel}}) {
  const {compile, records, telex} = sdk.aeonToTelex('value:wtc = ' + claim + '\n');
  assert.deepEqual(compile.errors, [], id);
  const outbound = records.find(record => record.path === '$.value');
  assert.equal(outbound?.kind, 'WTCDateTimeLiteral', id);
  assert.equal(outbound?.datatype, 'wtc', id);
  assert.equal(outbound?.value, claim, id);
  if (channel === 'AEOS') {
    const checked = aeos.validateTelex(telex, schema);
    assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  } else {
    assert.equal(channel, 'AES');
  }
  const inbound = sdk.readTelexChecked(telex).records.find(record => record.path === '$.value');
  assert.equal(inbound?.kind, outbound.kind, id);
  assert.equal(inbound?.value, outbound.value, id);
  // These public transport functions accept no timezone callback. The Python
  // authority provider is never passed to or invoked by this boundary.
  return {datatype: inbound.datatype, payload: inbound.value, authorityLookups: 0};
}
const results = Object.fromEntries(ids.map(row => {
  try {
    return [row.id, checkTransport(row)];
  } catch (error) {
    return [row.id, {failure: error.message}];
  }
}));
const git = args => execFileSync('git', args, {cwd: root, encoding: 'utf8'}).trim();
console.log(JSON.stringify({results, transport: {
  checkoutHead: git(['rev-parse', 'HEAD']),
  checkoutDirty: git(['status', '--porcelain']) !== '',
  entrypointSha256: Object.fromEntries(Object.entries(entries).map(([name, path]) => [name, hash(readFileSync(path))])),
  gpSchemaSha256: gpPin,
}}));
