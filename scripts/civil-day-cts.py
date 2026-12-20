"""One shift per CTS process, observing resolver entry independently."""
import json
from pathlib import Path
import sys


class Observer:
    calls = 0

    def find_spec(self, fullname, path, target=None):
        if fullname.split(".")[-1] in {"wtc_authority", "wtc_binding", "temporal_wtc", "zoneinfo"}:
            self.calls += 1
            raise ImportError("Unexpected timezone dependency")


observer = Observer()
sys.meta_path.insert(0, observer)
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "implementations/python"))
from wtc_civil_day import CivilDayContext, LIMITS

envelope = json.load(sys.stdin)
fixture = envelope["fixture"]
limits = envelope["policy"]["resourceLimits"]
if (envelope["lane"] != "aeonic-temporal-wtc-civil-day" or type(limits) is not dict
        or limits.keys() != LIMITS.keys() or ("request" in fixture) == ("requestText" in fixture)):
    raise ValueError("Invalid civil-day harness input")
context = CivilDayContext(**fixture.get("context", {}))
result = (context.shift_civil_day(fixture["request"], limits) if "request" in fixture
          else context.shift_civil_day_text(fixture["requestText"], limits))
ok = result["outcome"] == "derived"
errors = [] if ok else [dict(code=result["reason"], path=None, span=None, phase=None)]
print(json.dumps(dict(ok=ok, warnings=[], errors=errors,
                      result=dict(result=result, authorityLookups=observer.calls))))
