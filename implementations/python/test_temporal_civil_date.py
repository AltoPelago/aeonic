import copy
import unittest
from unittest.mock import patch
import temporal_civil_date as temporal

def civil(text):
    return dict(temporal=dict(category='civilDate', value=text))

def request(op, value, policy=None, right=None):
    data = dict(context=dict(profile=temporal.TEMPORAL_CIVIL_DATE_PROFILE))
    data.update(dict(left=value, right=right) if op in ('equal', 'compare', 'relate') else dict(value=value))
    if policy is not None:
        data['policy'] = policy
    return dict(operation=op, input=data)

def shift(value, unit='month', count='1', limits=temporal._MISSING):
    return temporal.evaluate_temporal(request('shift', value, dict(unit=unit, count=count)), limits)

class TemporalTests(unittest.TestCase):
    def test_precise_chains_and_clamping(self):
        original = civil('2024-02')
        saved = copy.deepcopy(original)
        first = shift(original)
        self.assertEqual(first['value']['temporal']['ranges'], [dict(start='2024-03-01', end='2024-03-29')])
        self.assertEqual(shift(first['value'], 'day')['value']['temporal']['ranges'], [dict(start='2024-03-02', end='2024-03-30')])
        self.assertEqual(temporal.evaluate_temporal(request('materialize', first['value'], dict(granularity='month')))['reason'], 'unrepresentable_result')
        stepped = temporal.evaluate_temporal(request('step', original, dict(granularity='month', count='1')))
        self.assertEqual(temporal.evaluate_temporal(request('materialize', stepped['value'], dict(granularity='month')))['value']['temporal']['value'], '2024-03')
        january = civil('2023-01-31')
        clamped = shift(january)
        next_value = shift(clamped['value'])
        self.assertEqual(next_value['value']['temporal']['ranges'][0]['start'], '2023-03-28')
        self.assertEqual(next_value['value']['history'], 'clamping-declared')
        self.assertEqual(next_value['metadata']['clamping'], 'not-applied')
        self.assertEqual(shift(january, 'month', '2')['value']['temporal']['ranges'][0]['start'], '2023-03-31')
        self.assertEqual(original, saved)

    def test_preflight_work_before_image_at_two_sizes_and_safe_control(self):
        for text in ['2024-', '2024-01']:
            with patch.object(temporal, 'image', wraps=temporal.image) as image:
                rejected = shift(civil(text), 'year', '1', dict(maxCalendarWork=0))
                self.assertEqual(rejected['context']['stage'], 6)
                image.assert_not_called()
        with patch.object(temporal, 'image', wraps=temporal.image) as image:
            self.assertEqual(shift(civil('2024-01'), 'year', '1', dict(maxCalendarWork=1))['outcome'], 'value')
            image.assert_called_once()

    def test_count_guard_and_domain_before_work(self):
        for n in [40, 80]:
            with patch.object(temporal, 'count_value', wraps=temporal.count_value) as convert:
                result = shift(civil('2024-01-01'), count='9'*n)
                self.assertEqual(result['context'], dict(stage=3, path='/input/policy/count'))
                convert.assert_not_called()
        self.assertEqual(shift(civil('2024-02'), count='😀', limits=dict(maxCountCharacters=1))['reason'], 'invalid_policy')
        self.assertEqual(shift(civil('2024-02'), count='😀', limits=dict(maxCountCharacters=0))['reason'], 'resource_limit')
        self.assertEqual(shift(civil('9999-12-31'), 'day', '1', dict(maxCalendarWork=0))['reason'], 'unrepresentable_result')
        self.assertEqual(shift(civil('2024-01-01'), count='9'*32)['reason'], 'unrepresentable_result')

    def test_input_width_before_endpoint_parsing(self):
        for n in [3, 6]:
            value = dict(temporal=dict(category='civilDateSet', ranges=[dict(start='broken', end='broken')]*n), originGranularity='undeclared', history='none-declared')
            with patch.object(temporal, 'literal', wraps=temporal.literal) as parse:
                result = shift(value, limits=dict(maxInputRanges=2))
                self.assertEqual(result['reason'], 'resource_limit')
                parse.assert_not_called()

    def test_capabilities_selection_and_trusted_limits(self):
        r = request('shift', civil('2024-01'), dict(unit='month', count='1'))
        self.assertEqual(temporal.evaluate_temporal(r, capabilities=('relations',))['reason'], 'unsupported_operation')
        del r['input']['context']
        self.assertEqual(temporal.evaluate_temporal(r)['reason'], 'unsupported_profile')
        for limits in [None, [], dict(maxCalendarWork=None), dict(maxCountCharacters=True), dict(unknown=1)]:
            with self.assertRaises(TypeError):
                temporal.evaluate_temporal(r, limits)
        with self.assertRaises(TypeError):
            temporal.evaluate_temporal(r, capabilities=('relations', 'relations'))

    def test_shared_graph_cyclic_and_raw_ingress(self):
        graph = []
        for _ in range(22):
            graph = [graph, graph]
        self.assertEqual(temporal.evaluate_temporal(graph)['context']['stage'], 1)
        graph = {};graph['self'] = graph
        self.assertEqual(temporal.evaluate_temporal(graph)['reason'], 'invalid_operand')
        self.assertEqual(temporal.evaluate_temporal_text('{"operation":"equal","operation":"shift"}')['context']['stage'], 2)
        self.assertEqual(temporal.evaluate_temporal_text(chr(0xD800))['context']['stage'], 1)

if __name__ == '__main__':
    unittest.main()
