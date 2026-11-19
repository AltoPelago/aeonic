"""Author tests of the default-admission calibrator, not semantic SUT evidence."""
import copy
import importlib.util
import json
from pathlib import Path
import shlex
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('anchor_capacity', ROOT/'scripts/calibrate-temporal-civil-anchor-capacity.py')
a = importlib.util.module_from_spec(SPEC); SPEC.loader.exec_module(a)


def protocol(result):
    ok = result['outcome'] == 'value'
    return dict(ok=ok, warnings=[], errors=[] if ok else
                [dict(code=result['reason'], path=None, span=None, phase=None)], result=result)


class AnchorCapacityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cases = a.build_cases(); cls.by_id = {c['id']:c for c in cls.cases}

    def test_each_dimension_is_left_at_its_native_default(self):
        self.assertEqual(len(self.cases),26);self.assertEqual(len(self.by_id),26)
        for dimension, value in a.DEFAULTS.items():
            cases = [c for c in self.cases if c['dimension'] == dimension]
            self.assertEqual({c['role'] for c in cases},{'at-default','over-default'})
            for case in cases:
                self.assertNotIn(dimension,case['companion_limits'])
                self.assertEqual(case['observed_quantity'],value+(case['role']=='over-default'))
                if case['role']=='over-default':self.assertEqual(case['expected']['reason'],'resource_limit')

    def test_complete_fixture_replay_has_no_stable_claim(self):
        def replay(command,envelope,timeout):return protocol(self.by_id[envelope['case_id']]['expected'])
        with patch.object(a,'build_cases',return_value=self.cases),patch.object(a,'execute',side_effect=replay) as execute:
            report = a.run('explicit-synthetic-provider')
        self.assertEqual(execute.call_count,26);self.assertEqual(report['status'],'passed')
        self.assertEqual(report['covered_dimensions'],sorted(a.DEFAULTS));self.assertFalse(report['stable_conformance_claim'])
        self.assertTrue(all(c['expected_sha256']==c['actual_sha256'] for c in report['cases']))

    def test_every_diagnostic_reason_stage_and_path_is_asserted(self):
        for case in self.cases:
            if case['expected']['outcome'] != 'diagnostic':continue
            good=protocol(copy.deepcopy(case['expected']));a.check_output(good,case['expected'])
            for field in ['reason','stage','path']:
                bad=copy.deepcopy(good)
                if field=='reason':bad['result']['reason']='invalid_policy';bad['errors'][0]['code']='invalid_policy'
                elif field=='stage':bad['result']['context']['stage']=case['expected']['context']['stage']%7+1
                else:bad['result']['context']['path']='/wrong'
                with self.subTest(case=case['id'],field=field),self.assertRaises(ValueError):a.check_output(bad,case['expected'])

    def test_complete_values_and_protocol_fields_are_asserted(self):
        expected=self.by_id['maxRequestBytes-at-default']['expected']
        for change in [lambda r:r['value']['temporal']['pieces'][0].update(at='2024-01-02T00:00:00'),
                       lambda r:r['value'].update(originClockForm='undeclared'),
                       lambda r:r['value']['history'].update(approximation='approximation-declared'),
                       lambda r:r['metadata'].update(clamping='applied'),
                       lambda r:r.update(unknown=True)]:
            bad=copy.deepcopy(expected);change(bad)
            with self.assertRaises(ValueError):a.check_output(protocol(bad),expected)
        for key,value in [('ok',1),('warnings',['unexpected']),('errors',[{}])]:
            bad=protocol(copy.deepcopy(expected));bad[key]=value
            with self.assertRaises(ValueError):a.check_output(bad,expected)
        extended=protocol(copy.deepcopy(expected));extended['extension']={'allowed':True};a.check_output(extended,expected)
        diagnostic=self.by_id['maxResultBytes-over-default']['expected']
        for key in ['value','metadata','unknown']:
            bad=copy.deepcopy(diagnostic);bad[key]=None
            with self.assertRaises(ValueError):a.check_output(protocol(bad),diagnostic)
        good=copy.deepcopy(diagnostic);good['message']='explanation';a.check_output(protocol(good),diagnostic)
        good['message']='bad'+chr(0xD800)
        with self.assertRaises(ValueError):a.check_output(protocol(good),diagnostic)
        bad=protocol(copy.deepcopy(diagnostic));bad['result']['context']['stage']=True
        with self.assertRaises(ValueError):a.check_output(bad,diagnostic)

    def test_exact_success_byte_boundary_and_explicit_nonvalue_admission(self):
        value=self.by_id['maxResultBytes-at-default']['expected']
        self.assertEqual(len(a.compact(value).encode('utf-8')),131072)
        q=self.by_id['maxResultBytes-over-default']['fixture']['request']
        self.assertEqual(len(a.compact(a.success(q['input']['clock'])).encode('utf-8')),131073)
        ranges=self.by_id['maxInputRanges-at-default']['expected']
        day=self.by_id['maxRelativeDayDigits-at-default']['expected']
        self.assertEqual(ranges,a.diagnostic('incompatible_operand',6,'/input/anchor/temporal'))
        self.assertEqual(day,a.diagnostic('unrepresentable_result',7))
        for case in self.cases:
            if case['role']=='over-default':self.assertNotIn('value',case['expected'])

    def test_output_tokens_are_bounded_before_numerical_conversion(self):
        for token in ['9'*5000,'1e1000000','1e-1000000']:
            result=a.decode('{"extension":'+token+'}')
            self.assertIsInstance(result['extension'],a.OpaqueNumber)
        self.assertEqual(a.decode('{"stage":4.0}')['stage'],4)
        for text in ['{"a":1,"a":2}','{"bad":NaN}']:
            with self.assertRaises(ValueError):a.decode(text)

    def test_subprocess_transport_passing_and_wrong_response_controls(self):
        case=self.by_id['maxRequestBytes-at-default'];expected=case['expected']
        envelope=dict(lane='aeonic-temporal-civil-anchor',case_id=case['id'],fixture=case['fixture'],policy=dict(resourceLimits={}))
        with tempfile.TemporaryDirectory() as directory:
            provider=Path(directory)/'provider.py'
            provider.write_text('import json,sys\ne=json.load(sys.stdin)\nassert e["policy"]["resourceLimits"]=={}\nprint('+repr(json.dumps(protocol(expected)))+')\n')
            command=shlex.quote(sys.executable)+' '+shlex.quote(str(provider))
            a.check_output(a.execute(command,envelope,10),expected)
            bad=copy.deepcopy(expected);bad['metadata']['effectivePolicy']['profile']='wrong'
            provider.write_text('print('+repr(json.dumps(protocol(bad)))+')\n')
            with self.assertRaises(ValueError):a.check_output(a.execute(command,envelope,10),expected)

    def test_failed_observation_makes_the_report_fail(self):
        with patch.object(a,'build_cases',return_value=[self.cases[0]]),patch.object(a,'execute',return_value={'ok':True}):
            report=a.run('synthetic-wrong-provider')
        self.assertEqual(report['status'],'failed');self.assertIn(self.cases[0]['id'],report['failures'])
        self.assertEqual(report['covered_dimensions'],[])
        self.assertFalse(report['stable_conformance_claim'])
        # Even a passing partial replay cannot qualify unobserved dimensions.
        with patch.object(a,'build_cases',return_value=[self.cases[0]]),patch.object(a,'execute',return_value=protocol(self.cases[0]['expected'])):
            partial=a.run('synthetic-incomplete-provider')
        self.assertEqual(partial['status'],'failed');self.assertEqual(partial['covered_dimensions'],[])
        with patch.object(a,'build_cases',return_value=self.cases),patch.object(a,'execute',side_effect=lambda command,envelope,timeout:protocol(self.by_id[envelope['case_id']]['expected'])),patch.object(a,'calibrator_digest',side_effect=['before','changed']):
            changed=a.run('synthetic-provider-during-source-edit')
        self.assertEqual(changed['status'],'failed');self.assertIn('calibrator-integrity',changed['failures'])


if __name__=='__main__':unittest.main()
