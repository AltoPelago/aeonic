import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

test('Python typed admission memoizes shared payloads while preserving depth and cycle failures', () => {
  const source = `
import runpy
evaluate = runpy.run_path('implementations/python/aeonic.py')['evaluate_comparison']
visits = 0
class Counted(dict):
    def values(self):
        global visits
        visits += 1
        assert visits <= 100, 'shared graph repeatedly expanded'
        return super().values()
def request(payload):
    return {'operation': 'compare', 'input': {
        'left': {'category': 'container', 'value': payload},
        'right': {'category': 'finiteNumber', 'value': '1'}}}
def diagnostic(reason, stage, path=None):
    return {'outcome': 'diagnostic', 'reason': reason, 'context': {'stage': stage, 'path': path}}
payload = Counted()
for _ in range(24):
    payload = Counted(left=payload, right=payload)
assert evaluate(request(payload)) == diagnostic('unsupported_domain', 5, '/input/left/category')
shared = {'child': {}}
assert evaluate(request({'deep': {'shared': shared}, 'shallow': shared}),
                resource_limits={'maxRequestDepth': 6}) == diagnostic('resource_limit', 1)
cycle = {}
cycle['self'] = cycle
assert evaluate(request(cycle)) == diagnostic('invalid_operand', 2)
assert evaluate(request(cycle), resource_limits={'maxRequestDepth': 4}) == diagnostic('resource_limit', 1)
print('Python shared graph, greater-depth revisit and cycle precedence checks passed')
`;
  const completed = spawnSync('python3', ['-c', source], { encoding: 'utf8' });
  assert.equal(completed.status, 0, completed.stderr);
});
