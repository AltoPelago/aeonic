"""Independent Python native contracts for coordinate arithmetic, including high precision."""
import copy
import json
import unittest
from temporal_known_offset_arithmetic import (evaluate_known_offset_arithmetic as evaluate,
    evaluate_known_offset_arithmetic_text as text,TEMPORAL_KNOWN_OFFSET_ARITHMETIC_PROFILE as PROFILE)
from arithmetic import evaluate_arithmetic
from aeonic import RawNumber

def authored(v):return dict(temporal=dict(category='knownOffsetDateTime',value=v))
def number(v,h='none-declared'):return dict(number=dict(category='finiteNumber',value=v),history=h)
def request(op,a,b):return dict(operation=op,input=dict(context=dict(profile=PROFILE),**(dict(value=a,amount=b) if op=='shiftClock' else dict(left=a,right=b))))
A=authored('2024-03-01T10:00:00.125+01:00');B=authored('2024-03-01T09:00:00Z')

class ArithmeticTests(unittest.TestCase):
    def diagnostic(self,r,reason,stage,path=None):self.assertEqual(r,dict(outcome='diagnostic',reason=reason,context=dict(stage=stage,path=path)))

    def test_difference_chains_into_shift_and_numerical_arithmetic(self):
        q=request('difference',A,B);saved=copy.deepcopy(q);r=evaluate(q)
        self.assertEqual(r['value'],dict(number=dict(category='exactNumber',coefficient='125',exponent='-3'),history='none-declared'))
        self.assertEqual(r['metadata']['operandOffset'],dict(left='+01:00',right='Z'))
        shifted=evaluate(request('shiftClock',B,r['value']))
        self.assertEqual(shifted['value']['temporal']['pieces'],[dict(kind='point',at='2024-03-01T09:00:00.125')])
        result=evaluate_arithmetic(dict(operation='multiply',input=dict(left=r['value'],right=number('8'))))
        self.assertEqual(result['value']['number']['coefficient'],'1');self.assertEqual(q,saved)

    def test_cross_frame_zero_and_representation(self):
        r=evaluate(request('difference',authored('2024-03-01T10:00:00+01:00'),authored('2024-03-01T09:00:00+00:00')))
        self.assertEqual(r['value']['number'],dict(category='exactNumber',coefficient='0',exponent='0'))
        self.assertEqual(r['metadata']['operandOriginalOffset'],dict(left='+01:00',right='+00:00'))

    def test_zero_retains_histories_and_origins(self):
        v=copy.deepcopy(A);v.update(originDateGranularity='year',originClockForm='hour',history=dict(clamping='clamping-declared',approximation='none-declared'))
        r=evaluate(request('shiftClock',v,number('-0e1000000','approximation-declared')),dict(maxWorkspaceDigits=0))
        self.assertEqual(r['value']['originDateGranularity'],'year')
        self.assertEqual(r['value']['history'],dict(clamping='clamping-declared',approximation='approximation-declared'))
        self.diagnostic(evaluate(request('shiftClock',v,number('0e1000001'))),'resource_limit',4,'/input/amount/number/value')

    def test_gaps_flags_and_original_frame_survive_round_trip(self):
        v=dict(temporal=dict(category='knownOffsetDateTimeSet',offset='+00:00',pieces=[dict(kind='interval',start='2024-03-01T09:00:00',end='2024-03-01T10:00:00',includeStart=False,includeEnd=False),dict(kind='interval',start='2024-03-01T10:00:00',end='2024-03-01T11:00:00',includeStart=False,includeEnd=True)]),originDateGranularity='undeclared',originClockForm='minute',history=dict(clamping='none-declared',approximation='none-declared'),originalOffset='Z')
        forward=evaluate(request('shiftClock',v,number('.125')))['value']
        self.assertEqual(evaluate(request('shiftClock',forward,number('-.125')))['value'],v)

    def test_boundaries(self):
        v=authored('9999-12-31T23:59Z')
        self.assertEqual(evaluate(request('shiftClock',v,number('-.125')))['value']['temporal']['pieces'][0]['end'],'9999-12-31T23:59:59.875')
        self.diagnostic(evaluate(request('shiftClock',v,number('.125'))),'unrepresentable_result',6)
        self.diagnostic(evaluate(request('shiftClock',authored('0001-01-01T00:00:00Z'),number('-.1'))),'unrepresentable_result',6)

    def test_validation_and_budget_order(self):
        self.diagnostic(evaluate(request('shiftClock',authored('2024-03-01T09:00-00:00'),number('bad'))),'invalid_operand',4,'/input/amount/number/value')
        q=request('difference',authored('2024-03-01T09:00Z'),B)
        self.diagnostic(evaluate(q,dict(maxWork=0,maxWorkspaceDigits=0)),'resource_limit',6)
        self.diagnostic(evaluate(q,dict(maxWorkspaceDigits=0)),'incompatible_operand',6,'/input/left/temporal')

    def test_numeric_and_arity_substeps(self):
        amount=dict(number=dict(category='exactNumber',coefficient='123',exponent='999'),history='none-declared')
        self.diagnostic(evaluate(request('shiftClock',A,amount),dict(maxCoefficientDigits=2,maxExponentMagnitude=2)),'resource_limit',4,'/input/amount/number/coefficient')
        q=request('difference',A,B);q['input'].update(value=A,amount=number('1'))
        self.diagnostic(evaluate(q),'invalid_operand',2,'/input/value')

    def test_extreme_compact_amounts(self):
        for v in ['1e1000000','1e-1000000']:self.diagnostic(evaluate(request('shiftClock',A,number(v))),'resource_limit',6)
        self.diagnostic(evaluate(request('shiftClock',A,number('1e1000000')),dict(maxWorkspaceDigits=2000000)),'unrepresentable_result',6)

    def test_difference_zero_still_pays_workspace_and_output_capacity(self):
        self.diagnostic(evaluate(request('difference',A,A),dict(maxWorkspaceDigits=15)),'resource_limit',6)
        self.diagnostic(evaluate(request('difference',A,B),dict(maxCoefficientDigits=2)),'resource_limit',7)
        self.diagnostic(evaluate(request('difference',A,B),dict(maxExponentMagnitude=2)),'resource_limit',7)

    def test_high_precision_beyond_process_integer_string_limit(self):
        fraction='1'+'0'*4499+'1'
        r=evaluate(request('difference',authored('2024-03-01T00:00:00.'+fraction+'Z'),authored('2024-03-01T00:00:00Z')),dict(maxTemporalCharacters=6000,maxFractionDigits=5000,maxWorkspaceDigits=6000,maxCoefficientDigits=5000))
        self.assertEqual(r['value']['number'],dict(category='exactNumber',coefficient=fraction,exponent='-4501'))

    def test_raw_boundary_and_token_spelling(self):
        self.diagnostic(text('{"operation":"shiftClock","operation":"difference","input":{}}'),'invalid_operand',2)
        self.diagnostic(text('['*1500+'0'+']'*1500),'resource_limit',1)
        q=request('shiftClock',A,dict(number=dict(category='exactRational',payload=RawNumber('-0'))))
        raw=json.dumps(q,default=lambda x:None,separators=(',',':')).replace('"payload":null','"payload":-0')
        self.diagnostic(evaluate(q,dict(maxRequestBytes=len(raw.encode())-1)),'resource_limit',1)

    def test_host_subclasses_reject_without_property_callbacks(self):
        effects=[]
        class Bad(dict):
            def items(self):effects.append('items');raise AssertionError('callback')
        with self.assertRaises(TypeError):evaluate(Bad())
        self.assertEqual(effects,[])

    def test_complete_capability_and_trusted_limits(self):
        q=request('shiftClock',A,number('0'))
        for limits in [None,[],dict(maxWork=True),dict(maxWork=-1),dict(unknown=1)]:
            with self.assertRaises(TypeError):evaluate(q,limits)
        for capabilities in [None,[],['arithmetic','arithmetic'],['conversion']]:
            with self.assertRaises(TypeError):evaluate(q,capabilities=capabilities)

    def test_profile_and_configuration(self):
        q=request('shiftClock',A,number('0'));del q['input']['context']
        self.diagnostic(evaluate(q),'invalid_policy',3,'/input/policy/profile')
        q['input']['policy']=dict(profile='aeonic.operations.temporal.known-offset.v1')
        self.diagnostic(evaluate(q),'unsupported_profile',3,'/input/policy/profile')

if __name__=='__main__':unittest.main()
