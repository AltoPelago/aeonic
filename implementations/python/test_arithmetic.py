import sys
import unittest

from arithmetic import evaluate_arithmetic as evaluate, evaluate_arithmetic_text as text


def n(value):
    return dict(number=dict(category="finiteNumber", value=value))


def req(a, b, op="add"):
    return dict(operation=op, input=dict(left=a, right=b))


class ArithmeticTests(unittest.TestCase):
    def test_process_integer_string_limit_is_not_changed(self):
        before = sys.get_int_max_str_digits() if hasattr(sys, 'get_int_max_str_digits') else None
        try:
            if before is not None:
                sys.set_int_max_str_digits(640)
            value = "1" * 5000
            result = evaluate(req(n(value), n('1'), 'multiply'))
            self.assertEqual(result['value']['number']['coefficient'], value)
            if before is not None:
                self.assertEqual(sys.get_int_max_str_digits(), 640)
        finally:
            if before is not None:
                sys.set_int_max_str_digits(before)

    def test_shared_graph_and_cycle(self):
        class Counted(dict):
            visits = 0
            def values(self):
                Counted.visits += 1
                return super().values()
        payload = Counted()
        for _ in range(24):
            payload = Counted(a=payload, b=payload)
        request = req(dict(number=dict(category="container", payload=payload)), n('1'))
        self.assertEqual(evaluate(request)['reason'], 'unsupported_domain')
        self.assertEqual(Counted.visits, 25)
        payload['loop'] = payload
        self.assertEqual(evaluate(request)['reason'], 'invalid_operand')

    def test_history_and_zero(self):
        a = n('-0.0'); a['history'] = 'approximation-declared'
        result = evaluate(req(a, n('1'), 'multiply'))['value']
        self.assertEqual(result['number'], dict(category='exactNumber', coefficient='0', exponent='0'))
        self.assertEqual(result['history'], 'approximation-declared')

    def test_unicode_and_duplicate_keys(self):
        self.assertEqual(evaluate(req(n('😀'), n('1')), dict(maxNumericCharacters=1))['reason'], 'invalid_operand')
        self.assertEqual(text('{"operation":"add","operation":"multiply","input":{}}')['reason'], 'invalid_operand')

    def test_trusted_settings(self):
        for limits in [None, [], 1, dict(maxCoefficientDigits=True), dict(maxCoeffDigits=10)]:
            with self.assertRaises(TypeError):
                evaluate(req(n('1'), n('2')), limits)

    def test_required_history_before_unknown_fields(self):
        a = dict(number=dict(category='exactNumber', coefficient='1', exponent='0'), extra=0)
        self.assertEqual(evaluate(req(a, n('1')))['context']['path'], '/input/left/history')

    def test_configuration_shapes_before_values(self):
        a = req(n('1'), n('2')); a['input'].update(context=dict(profile=0), policy=None)
        self.assertEqual(evaluate(a)['context']['path'], '/input/policy')
        a = dict(operation='materialize', input=dict(value=n('1'), context=dict(profile=0), policy={}))
        self.assertEqual(evaluate(a)['context']['path'], '/input/policy/family')


if __name__ == '__main__':
    unittest.main()
