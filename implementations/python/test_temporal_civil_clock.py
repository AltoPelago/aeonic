"""Native civil-clock API regression and guard-order checks; Python 3.9+."""
import json
import sys
import unittest
from unittest.mock import patch
import temporal_civil_clock as api

PROFILE=api.TEMPORAL_CIVIL_CLOCK_PROFILE

def civil(text):return dict(temporal=dict(category='civilClock',value=text))
def point(day,time='00:00:00'):return dict(kind='point',at=dict(day=day,time=time))
def derived(pieces):return dict(temporal=dict(category='civilClockSet',pieces=pieces),originClockForm='undeclared',history='none-declared')
def request(op,value,policy=None,other=None):
    data=dict(context=dict(profile=PROFILE))
    if op in ('equal','compare','relate'):data.update(left=value,right=other)
    else:
        data['value']=value
        if op=='shiftClock':data['amount']=other
    if policy is not None:data['policy']=policy
    return dict(operation=op,input=data)
def shift(v,text,**limits):return api.evaluate_civil_clock(request('shiftClock',v,other=dict(number=dict(category='finiteNumber',value=text))),limits)

class CivilClockTests(unittest.TestCase):
    def test_carry_floor_chains_and_history(self):
        first=shift(civil('23:30:00'),'7200')
        self.assertEqual(first['value']['temporal']['pieces'],[point('1','01:30:00')])
        self.assertEqual(shift(first['value'],'-7200')['value']['temporal']['pieces'],[point('0','23:30:00')])
        self.assertEqual(shift(civil('00:00:00'),'-0.5')['value']['temporal']['pieces'],[point('-1','23:59:59.5')])
        q=request('shiftClock',first['value'],other=dict(number=dict(category='exactNumber',coefficient='0',exponent='0'),history='approximation-declared'))
        marked=api.evaluate_civil_clock(q)['value'];self.assertEqual(marked['history'],'approximation-declared')
        self.assertEqual(shift(marked,'0')['value']['history'],'approximation-declared')
        self.assertEqual(api.evaluate_civil_clock(request('equal',first['value'],other=civil('01:30:00')))['value']['value'],'notEqual')

    def test_canonicality_and_exact_materialization(self):
        step=api.evaluate_civil_clock(request('step',civil('23:'),dict(clockForm='hour',count='1')))
        self.assertEqual(step['value']['temporal']['pieces'][0]['start']['day'],'1')
        result=api.evaluate_civil_clock(request('materialize',step['value'],dict(clockForm='hour')))
        self.assertEqual(result['reason'],'unrepresentable_result');self.assertNotIn('value',result)
        self.assertEqual(api.evaluate_civil_clock(request('materialize',civil('23:'),dict(clockForm='hour')))['value']['temporal']['value'],'23:')
        for day in ['+1','01','-0']:
            self.assertEqual(shift(derived([point(day)]),'0')['reason'],'invalid_operand')
        for text in ['09','24:00','00:00:60','09:30Z','09:30+00:00','T09:30']:
            self.assertEqual(shift(civil(text),'0')['reason'],'invalid_operand')

    def test_day_count_and_template_guards_precede_conversion(self):
        for n in [64,128]:
            with patch.object(api,'integer',wraps=api.integer) as convert:
                result=shift(derived([point('1'*n)]),'0',maxRelativeDayDigits=8)
                self.assertEqual(result['context']['stage'],4);convert.assert_not_called()
        count='1'*32;q=request('step',civil('00:00:00'),dict(clockForm='second',count=count))
        with patch.object(api,'integer',wraps=api.integer) as convert:
            self.assertEqual(api.evaluate_civil_clock(q,dict(maxWorkspaceDigits=6))['context']['stage'],6)
            self.assertFalse(any(call.args==(count,) for call in convert.call_args_list))
        with patch.object(api,'reference',wraps=api.reference) as reference:
            self.assertEqual(api.evaluate_civil_clock(q,dict(maxWork=1))['context']['stage'],6);reference.assert_not_called()
        with patch.object(api,'stepped',wraps=api.stepped) as step:
            self.assertEqual(api.evaluate_civil_clock(q,dict(maxIntermediatePieces=1))['context']['stage'],6);step.assert_not_called()

    def test_workspace_zero_and_final_capacity(self):
        for amount in ['1e1000000','1e-1000000']:
            with patch.object(api,'integer',wraps=api.integer) as convert:
                self.assertEqual(shift(civil('00:00:00'),amount)['context']['stage'],6)
                self.assertFalse(any(call.args==('1',) for call in convert.call_args_list))
        self.assertEqual(shift(civil('00:00:00'),'0e1000000',maxWorkspaceDigits=0)['outcome'],'value')
        self.assertEqual(shift(civil('23:'),'777600',maxRelativeDayDigits=1)['context']['stage'],7)
        self.assertEqual(shift(civil('23:'),'777600',maxRelativeDayDigits=2)['value']['temporal']['pieces'][0]['end']['day'],'10')
        value=shift(civil('00:00:00'),'0.0001');size=len(json.dumps(value,separators=(',',':')).encode())
        self.assertEqual(shift(civil('00:00:00'),'0.0001',maxResultBytes=size),value)
        self.assertEqual(shift(civil('00:00:00'),'0.0001',maxResultBytes=size-1)['context']['stage'],7)

    def test_large_admitted_text_avoids_global_integer_ceiling(self):
        before=sys.get_int_max_str_digits() if hasattr(sys,'get_int_max_str_digits') else None
        for n in [4400,5000]:
            q=request('shiftClock',derived([point('-'+'1'*n,'00:00:00.'+'1'*n)]),other=dict(number=dict(category='finiteNumber',value='0')))
            result=api.evaluate_civil_clock(q,dict(maxRelativeDayDigits=n,maxTemporalCharacters=n+9,maxFractionDigits=n,maxRequestBytes=20000,maxResultBytes=20000))
            self.assertEqual(result['outcome'],'value');self.assertEqual(result['value'],q['input']['value'])
        if before is not None:self.assertEqual(sys.get_int_max_str_digits(),before)

    def test_cycles_tokens_selection_and_trusted_limits(self):
        cycle={};cycle['self']=cycle;self.assertEqual(api.evaluate_civil_clock(cycle)['reason'],'invalid_operand')
        q=request('equal',dict(temporal=dict(category='container',payload=0)),other=civil('09:30'))
        text=json.dumps(q,separators=(',',':')).replace('"payload":0','"payload":-0')
        self.assertEqual(api.evaluate_civil_clock_text(text,dict(maxRequestBytes=len(text)-1))['context']['stage'],1)
        self.assertEqual(api.evaluate_civil_clock_text(text,dict(maxRequestBytes=len(text)))['reason'],'unsupported_domain')
        for bad in [None,[],True,dict(maxWork=True),dict(unknown=1)]:
            with self.assertRaises(TypeError):api.evaluate_civil_clock(q,bad)
        self.assertEqual(api.evaluate_civil_clock(request('shiftClock',civil('00:00'),other=dict(number=dict(category='finiteNumber',value='0'))),capabilities=('relations',))['reason'],'unsupported_operation')

if __name__=='__main__':unittest.main()
