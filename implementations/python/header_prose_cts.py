"""Thin protocol v2 adapter using the public operation contexts."""
import json
import sys
from header_prose import evaluate_comparison, evaluate_string
from list_operations import evaluate_list

req = json.load(sys.stdin)
if req["protocol"] != "cts.protocol.v2":
    raise ValueError("Expected cts.protocol.v2")
fixture = req["fixture"]
request = fixture["request"]
lane = req["lane"]
operation = {"aeonic-comparison": evaluate_comparison, "aeonic-list": evaluate_list,
             "aeonic-string": evaluate_string}[lane]
options = {"target": "header-prose"} if lane == "aeonic-list" else {}
if "policy" in fixture:
    options["resource_limits"] = fixture["policy"]["resourceLimits"]
outcome = operation(request, **options)
operands = request["input"] if lane == "aeonic-comparison" else request["input"]["operands"]
json.dump(dict(protocol=req["protocol"], case_id=req["case_id"], capability=req["capability"],
               ok=True, result=dict(outcome=outcome, operands=operands), errors=[], warnings=[]), sys.stdout)
