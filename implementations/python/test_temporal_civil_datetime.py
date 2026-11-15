import unittest
from unittest.mock import patch
import temporal_civil_datetime as api

PROFILE=api.TEMPORAL_CIVIL_DATETIME_PROFILE

def civil(value): return dict(temporal=dict(category='civilDateTime',value=value))
def req(op,value,policy=None,amount=None):
    data=dict(value=value,context=dict(profile=PROFILE))
    if policy is not None:data['policy']=policy
    if amount is not None:data['amount']=dict(number=dict(category='finiteNumber',value=amount))
    return dict(operation=op,input=data)

class DateTimeTests(unittest.TestCase):
    def test_chaining_history_and_exactness(self):
        shifted=api.evaluate_civil_datetime(req('shift',civil('2023-01-31T09:30'),dict(unit='month',count='1')))
        self.assertEqual(shifted['value']['history']['clamping'],'clamping-declared')
        moved=api.evaluate_civil_datetime(req('shiftClock',shifted['value'],amount='0.5'))
        self.assertEqual(moved['value']['temporal']['pieces'][0]['start'],'2023-02-28T09:30:00.5')
        self.assertEqual(moved['value']['originClockForm'],'minute')
        self.assertEqual(moved['value']['history']['clamping'],'clamping-declared')
    def test_work_guard_before_source_and_target_expansion(self):
        r=req('step',civil('2024-02T09:30'),dict(dateGranularity='month',clockForm='minute',count='1'))
        original=api.expand;source_form=api.expand_form;counts=[]
        def counted(f):counts.append(f['count']);return original(f)
        with patch.object(api,'expand',counted), patch.object(api,'expand_form',lambda f: (counts.append(f['count']), source_form(f))[1]):
            result=api.evaluate_civil_datetime(r,dict(maxWork=57))
            self.assertEqual(result['reason'],'resource_limit');self.assertEqual(counts,[29])
            counts.clear();result=api.evaluate_civil_datetime(r,dict(maxWork=88))
            self.assertEqual(result['reason'],'resource_limit');self.assertEqual(counts,[29,29])
    def test_result_budget_before_coordinate_render(self):
        r=req('shiftClock',civil('2024-03-01T00:00:00'),amount='0.1')
        # coordinate plans may be built; their render callbacks must remain unevaluated.
        original=api.coordinate_plan;renders=[]
        def counted(value):
            plan=original(value);render=plan.render
            def observe():renders.append(value);return render()
            plan.render=observe;return plan
        with patch.object(api,'coordinate_plan',counted):
            self.assertEqual(api.evaluate_civil_datetime(r,dict(maxResultBytes=100))['context']['stage'],7)
            self.assertEqual(renders,[])
    def test_native_graph_limits_and_invalid_configuration(self):
        for depth in (20,24):
            graph=[]
            for _ in range(depth):graph=[graph,graph]
            result=api.evaluate_civil_datetime(graph,dict(maxRequestBytes=256,maxRequestDepth=100))
            self.assertEqual(result['reason'],'resource_limit')
        cycle=[];cycle.append(cycle)
        self.assertEqual(api.evaluate_civil_datetime(cycle)['reason'],'invalid_operand')
        r=req('shiftClock',civil('2024-03-01T00:00:00'),amount='0')
        for limits in (None,[],dict(maxWork=None),dict(maxWork=True),dict(unknown=1)):
            with self.assertRaises(TypeError):api.evaluate_civil_datetime(r,limits)
    def test_finite_grammar_and_unicode_character_units(self):
        for value in ('01','00','-01.2','+01e2'):
            result=api.evaluate_civil_datetime(req('shiftClock',civil('2024-03-01T09:30:00'),amount=value))
            self.assertEqual(result,dict(outcome='diagnostic',reason='invalid_operand',context=dict(stage=4,path='/input/amount/number/value')))
        for value in ('0','0.1','.1','+1','-0','1E+0002'):
            self.assertEqual(api.evaluate_civil_datetime(req('shiftClock',civil('2024-03-01T09:30:00'),amount=value))['outcome'],'value')
        for value in ('😀','é'):
            for limit,reason in ((0,'resource_limit'),(1,'invalid_operand')):
                result=api.evaluate_civil_datetime(req('shiftClock',civil(value),amount='0'),dict(maxTemporalCharacters=limit))
                self.assertEqual(result['reason'],reason)
    def test_profile_and_operand_wrong_types_never_throw(self):
        for value in (None,[],{},True,1):
            r=req('shift',civil('2024-03-01T09:30'),dict(unit=value,count='1'))
            self.assertEqual(api.evaluate_civil_datetime(r)['reason'],'invalid_policy')
            r=req('shiftClock',dict(civil('2024-03-01T09:30'),originClockForm=value),amount='0')
            self.assertEqual(api.evaluate_civil_datetime(r)['reason'],'invalid_operand')

if __name__=='__main__':unittest.main()
