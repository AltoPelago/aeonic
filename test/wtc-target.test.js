import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import schema from '../src/wtc-schema.js';
import { WTC_LIMITS } from '@altopelago/aeonic/temporal-wtc';
const read=p=>JSON.parse(readFileSync(p,'utf8')),hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
test('vendored WTC contract/defaults/demo remain pinned and match both runtime representations',()=>{const working=read('conformance/wtc-working.json');assert.deepEqual(schema,read('resources/wtc/wtc-contract.schema.json'));assert.deepEqual(WTC_LIMITS,read('resources/wtc/wtc-resource-defaults.json'));for(const [key,path] of [['schema','resources/wtc/wtc-contract.schema.json'],['defaults','resources/wtc/wtc-resource-defaults.json'],['authority','resources/wtc/demo-authority.json']])assert.equal(hash(path),working.artifact_sha256[key]);assert.equal(working.stable_conformance_claim,false);assert.equal(working.provider_execution_verified,false);});
test('CI pins merged WTC dependencies and includes the binding in aggregate PR checks',()=>{const working=read('conformance/wtc-working.json'),workflow=readFileSync('.github/workflows/temporal-wtc.yml','utf8'),all=readFileSync('.github/workflows/conformance.yml','utf8');assert.ok(workflow.includes(working.cts_commit));assert.ok(workflow.includes(working.merged_specs_commit));assert.match(all,/temporal-wtc:\n\s+uses: \.\/\.github\/workflows\/temporal-wtc\.yml/u);assert.match(all,/- temporal-wtc/u);});

test('current WTC implementation and retained actual reports match declared fingerprints',()=>{const record=read('conformance/wtc-working.json');for(const [path,sha] of Object.entries(record.implementation_files_sha256))assert.equal(hash(path),sha,path);for(const [path,sha] of Object.entries(record.report_sha256))assert.equal(hash('conformance/'+path),sha,path);});
