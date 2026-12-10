import unittest
from aeonic import RawNumber
from temporal_known_offset_materialization import evaluate_known_offset_materialization as evaluate, evaluate_known_offset_materialization_text as text, TEMPORAL_KNOWN_OFFSET_MATERIALIZATION_PROFILE as PROFILE

def request(value=None):
    return dict(operation='materialize',input=dict(value=value or dict(temporal=dict(category='knownOffsetDateTime',value='2024-03-01T09:30:00.1000+00:00')),policy=dict(profile=PROFILE,dateGranularity='day',clockForm='second')))

class MaterializationNativeTests(unittest.TestCase):
    def test_scalar_subclasses_do_not_invoke_hooks(self):
        effects=[]
        class Number(int):
            def bit_length(self):effects.append('bit_length');return 1
            def __str__(self):effects.append('str');return '1'
        class Text(str):
            def encode(self,*a,**kw):effects.append('encode');return b'x'
        class List(list):
            def __iter__(self):effects.append('iter');return iter(())
        for value in [Number(1),Text('x'),List([])]:
            with self.assertRaises(TypeError):evaluate(value)
        self.assertEqual(effects,[])

    def test_raw_negative_zero_and_duplicate_admission(self):
        import json
        logical=request(dict(temporal=dict(category='container',n=RawNumber('-0'))))
        raw=json.dumps(logical,separators=(',',':'),default=lambda x:None).replace('"n":null','"n":-0')
        n=len(raw.encode('utf8'))
        self.assertEqual(evaluate(logical,dict(maxRequestBytes=n))['reason'],'unsupported_domain')
        self.assertEqual(evaluate(logical,dict(maxRequestBytes=n-1))['context']['stage'],1)
        self.assertEqual(text('{"operation":"materialize","operation":"materialize","input":{}}')['context']['stage'],2)

    def test_trusted_configuration_is_not_logical_policy(self):
        for limits in [None,dict(maxWork=True),dict(typo=1),dict(maxOutputCharacters=-1)]:
            with self.assertRaises(TypeError):evaluate(request(),limits)
        for caps in [(),('materialization','materialization'),('conversion',),None]:
            with self.assertRaises(TypeError):evaluate(request(),capabilities=caps)
        self.assertEqual(evaluate(request(),capabilities=('materialization',))['outcome'],'value')

    def test_chain_is_exact_and_keeps_complete_bundle(self):
        first=evaluate(request());again=evaluate(request(first['value']))
        self.assertEqual(first,again)
        self.assertEqual(first['literal'],'2024-03-01T09:30:00.1+00:00')
        self.assertEqual(first['value']['originalOffset'],'+00:00')

    def test_shared_native_graph_is_bounded(self):
        dag={}
        for _ in range(24):dag=dict(a=dag,b=dag)
        self.assertEqual(evaluate(request(dict(temporal=dict(category='container',dag=dag))))['context']['stage'],1)

if __name__=='__main__':unittest.main()
