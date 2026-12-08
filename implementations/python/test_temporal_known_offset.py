"""Native Python known-offset boundary and exact chaining regressions."""
import json
import unittest
from temporal_known_offset import evaluate_known_offset as evaluate, evaluate_known_offset_text as text, TEMPORAL_KNOWN_OFFSET_PROFILE as PROFILE
from aeonic import RawNumber

def authored(value):return dict(temporal=dict(category='knownOffsetDateTime',value=value))
def request(value,dest='Z'):return dict(operation='convert',input=dict(value=value,policy=dict(profile=PROFILE,destinationOffset=dest)))

class KnownOffsetTests(unittest.TestCase):
    def test_chain_and_metadata(self):
        a=authored('2024-03-01T10:30:00.1000+01:00');a.update(originDateGranularity='year',originClockForm='hour',history=dict(clamping='clamping-declared',approximation='approximation-declared'))
        b=evaluate(request(a))['value'];c=evaluate(request(b,'+02:00'))['value']
        self.assertEqual(c['temporal']['pieces'][0]['at'],'2024-03-01T11:30:00.1')
        self.assertEqual(c['originalOffset'],'+01:00');self.assertEqual(c['history'],a['history']);self.assertEqual(c['originClockForm'],'hour')

    def test_unicode_bytes_depth_and_raw_spelling(self):
        r=request(authored('2024-03-01T09:30Z'));r['input']['context']=dict(profile='é😀\u2028/\n')
        n=len(json.dumps(r,ensure_ascii=False,separators=(',',':')).encode())
        self.assertEqual(evaluate(r,dict(maxRequestBytes=n,maxRequestDepth=4))['outcome'],'value')
        self.assertEqual(evaluate(r,dict(maxRequestBytes=n-1))['context']['stage'],1)
        self.assertEqual(evaluate(r,dict(maxRequestDepth=3))['context']['stage'],1)
        raw=json.dumps(r,separators=(',',':'))
        self.assertEqual(text(raw,dict(maxRequestBytes=n))['context']['stage'],1)

    def test_raw_depth_and_duplicates(self):
        self.assertEqual(text('['*1051+'0'+']'*1051,dict(maxRequestDepth=1))['context']['stage'],1)
        self.assertEqual(text('{"operation":"convert","operation":"compare","input":{}}')['context']['stage'],2)

    def test_shared_graph_cycle_and_surrogates(self):
        node=dict(leaf='x')
        for _ in range(24):node=dict(a=node,b=node)
        self.assertEqual(evaluate(request(dict(temporal=dict(category='container',graph=node))))['context']['stage'],1)
        cycle={};cycle['self']=cycle;self.assertEqual(evaluate(cycle)['context']['stage'],2)
        self.assertEqual(evaluate(request(authored('bad'+chr(0xD800))))['context']['stage'],1)

    def test_exact_raw_number_bytes(self):
        r=request(dict(temporal=dict(category='container',n=RawNumber('-0'))))
        raw=json.dumps(dict(operation='convert',input=dict(value=dict(temporal=dict(category='container',n=0)),policy=dict(profile=PROFILE,destinationOffset='Z'))),separators=(',',':')).replace('"n":0','"n":-0')
        self.assertEqual(evaluate(r,dict(maxRequestBytes=len(raw)))['reason'],'unsupported_domain')
        self.assertEqual(evaluate(r,dict(maxRequestBytes=len(raw)-1))['context']['stage'],1)

    def test_native_number_spelling_bytes(self):
        for value,spelling in ((1.0,'1.0'),(-0.0,'-0.0'),(1e20,'1e+20'),(10**5000,'1'+'0'*5000)):
            r=request(dict(temporal=dict(category='container',n=value)))
            raw=json.dumps(request(dict(temporal=dict(category='container',n=0))),separators=(',',':')).replace('"n":0','"n":'+spelling)
            size=len(raw.encode())
            self.assertEqual(evaluate(r,dict(maxRequestBytes=size))['reason'],'unsupported_domain')
            self.assertEqual(evaluate(r,dict(maxRequestBytes=size-1))['context']['stage'],1)
            self.assertEqual(text(raw,dict(maxRequestBytes=size))['reason'],'unsupported_domain')
            self.assertEqual(text(raw,dict(maxRequestBytes=size-1))['context']['stage'],1)

    def test_exact_large_fraction_and_newline_grammar(self):
        f='0'*12000+'1';r=evaluate(request(authored('2024-03-01T10:30:00.'+f+'+01:00')),dict(maxTemporalCharacters=13000,maxFractionDigits=13000))
        self.assertEqual(r['value']['temporal']['pieces'][0]['at'],'2024-03-01T09:30:00.'+f)
        self.assertEqual(evaluate(request(authored('2024-03-01T09:30Z\n')))['reason'],'invalid_operand')

    def test_trusted_configuration(self):
        r=request(authored('2024-03-01T09:30Z'))
        for limits in (None,[],dict(maxWork=True),dict(typo=1)):
            with self.assertRaises(TypeError):evaluate(r,limits)
        for caps in ([],[None],['conversion','conversion']):
            with self.assertRaises(TypeError):evaluate(r,capabilities=caps)
        self.assertEqual(evaluate(r,capabilities=['relations'])['reason'],'unsupported_operation')

    def test_raw_number_state_rejects_without_key_hooks(self):
        effects = []
        class Key:
            def __init__(self, equal):self.equal = equal
            def __hash__(self):
                effects.append('hash')
                return hash('spelling')
            def __eq__(self, other):
                effects.append('equality')
                return self.equal
        class Text(str):
            def __hash__(self):
                effects.append('text hash')
                return hash('spelling')
            def __eq__(self, other):
                effects.append('text equality')
                return True
        # Build caller-owned state before measuring admission's effects.
        states = [
            {Key(True): '-0'}, {Key(False): '-0'},
            {Text('spelling'): '-0'}, {}, {'other': '-0'},
            {'spelling': '-0', 'extra': True},
            {'spelling': '-0', Key(False): '-0'},
        ]
        for index, state in enumerate(states):
            with self.subTest(state=index):
                wrapped = RawNumber('-0')
                wrapped.__dict__ = state
                effects.clear()
                with self.assertRaises(TypeError):
                    evaluate(request(dict(temporal=dict(category='container', value=wrapped))))
                self.assertEqual(effects, [])
        self.assertEqual(evaluate(request(dict(temporal=dict(category='container', value=RawNumber('-0')))))['reason'], 'unsupported_domain')

    def test_native_subclasses_reject_without_hooks(self):
        effects=[]
        def hook(*args,**kwargs):
            effects.append('called')
            raise AssertionError('native hook executed')
        class Text(str):
            __len__=__iter__=__bool__=encode=hook
        class Integer(int):
            __lt__=__abs__=bit_length=hook
        class Float(float):
            __float__=__repr__=hook
        class Token(RawNumber):
            __getattribute__=hook
        class Pretend:
            __class__=property(hook)
        class Dictionary(dict):
            items=get=__iter__=hook
        class List(list):
            __iter__=__len__=hook
        wrapped=RawNumber('-0');wrapped.__dict__=Dictionary()
        for value in (Text('2024-03-01T09:30Z'),Integer(1),Float(1),Token('-0'),Pretend(),Dictionary(),List(),RawNumber(Text('-0')),wrapped):
            with self.assertRaises(TypeError):evaluate(request(dict(temporal=dict(category='container',value=value))))
        key=Text('value')
        with self.assertRaises(TypeError):evaluate({key:0})
        with self.assertRaises(TypeError):text(Text('{}'))
        with self.assertRaises(TypeError):evaluate(Text('{}'))
        self.assertEqual(effects,[])
        self.assertEqual(evaluate(request(authored('2024-03-01T09:30Z')))['outcome'],'value')

if __name__=='__main__':unittest.main()
