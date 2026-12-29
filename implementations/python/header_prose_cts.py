"""One protocol v2 exchange through the Aeonic operation APIs."""
from copy import deepcopy
import json
import sys

import aeonic
from header_prose import evaluate_comparison, evaluate_string
from list_operations import evaluate_list, ListContext
from string_operations import StringContext


def contract(lane, fixture):
    limits = fixture.get("policy", {}).get("resourceLimits", {})
    if lane == "aeonic-comparison":
        declared = fixture.get("declaredOrder", True)
        try:
            if "requestText" in fixture:
                text = fixture["requestText"]
            else:
                # Preserve the comparison binding's structured admission order.
                request = (json.loads(fixture["structuredJson"]) if "structuredJson" in fixture
                           else fixture["request"])
                aeonic.object_admission(request, aeonic.configured(limits, declared)["maxRequestDepth"])
                text = aeonic.encode_json(request)
            result = aeonic.evaluate_comparison_text(text, limits, declared)
        except aeonic.OperationFailure as failure:
            result = failure.result
        return {k: v for k, v in result.items() if k != "message"}

    options = fixture.get("context", {})
    if lane == "aeonic-list":
        engine = ListContext(**options, target="header-prose")
    elif lane == "aeonic-string":
        engine = StringContext(**options)
    else:
        raise ValueError("Unknown operation lane")
    if "requestText" in fixture:
        return engine.evaluate_text(fixture["requestText"], resource_limits=limits)
    return engine.evaluate(fixture["request"], resource_limits=limits)


def bounded(n, maximum):
    if type(n) is not int or not 0 <= n <= maximum:
        raise ValueError("Invalid snapshot repetition")
    return n


def capacity(fixture):
    if "padding" in fixture:
        fixture["requestText"] += " " * bounded(fixture["padding"], 4194305)
        return fixture
    data = fixture["request"]["input"]
    for side in ("left", "right"):
        parts = fixture.get("runs", {}).get(side)
        if parts is None:
            continue
        bounded(len(parts), 4)
        if any(type(ch) is not str or len(ch) != 1 for ch, _ in parts):
            raise ValueError("Invalid scalar run")
        data[side]["value"] = "".join(ch * bounded(n, 65537) for ch, n in parts)
    if "registry" in fixture:
        registry = fixture["registry"]
        order = registry["order"]
        bounded(len(order), 1024)
        bounded(len(json.dumps(order, separators=(",", ":"), ensure_ascii=False)), 65536)
        data["context"]["declarations"] = [
            dict(id=f"domain.{i}", version="1", order=deepcopy(order))
            for i in range(bounded(registry["count"], 65))
        ]
    return fixture


def order_table(fixture):
    values = fixture["values"]
    bounded(len(values), 8)
    return [
        contract("aeonic-comparison", dict(request=dict(
            operation=op, input=dict(left=left, right=right, policy=fixture["policy"])
        )))
        for left in values for right in values for op in ("compare", "equal")
    ]


def list_laws(fixture):
    outcomes = []
    bounded(len(fixture["steps"]), 10)
    for step in fixture["steps"]:
        operands = []
        for item in step["operands"]:
            if "step" in item:
                item = deepcopy(outcomes[bounded(item["step"], len(outcomes) - 1)]["value"])
            operands.append(item)
        request = dict(binding="aeonic.operations.list.v1", operation=step["operation"],
                       input=dict(operands=operands))
        outcomes.append(contract("aeonic-list", dict(request=request)))
    return outcomes


def run(lane, operation, fixture):
    if operation == "contract":
        return contract(lane, fixture)
    if lane == "aeonic-comparison" and operation == "capacity":
        return contract(lane, capacity(deepcopy(fixture)))
    if lane == "aeonic-comparison" and operation == "order-table":
        return order_table(fixture)
    if lane == "aeonic-list" and operation == "list-laws":
        return list_laws(fixture)
    if operation != "evaluate":
        raise ValueError("Unknown Aeonic operation")
    request = fixture["request"]
    evaluate = {"aeonic-comparison": evaluate_comparison, "aeonic-list": evaluate_list,
                "aeonic-string": evaluate_string}[lane]
    options = {"target": "header-prose"} if lane == "aeonic-list" else {}
    if "policy" in fixture:
        options["resource_limits"] = fixture["policy"]["resourceLimits"]
    outcome = evaluate(request, **options)
    operands = request["input"] if lane == "aeonic-comparison" else request["input"]["operands"]
    return dict(outcome=outcome, operands=operands)


if __name__ == "__main__":
    req = json.load(sys.stdin)
    if req["protocol"] != "cts.protocol.v2":
        raise ValueError("Expected cts.protocol.v2")
    before = deepcopy(req["fixture"])
    result = run(req["lane"], req["operation"], req["fixture"])
    if before != req["fixture"]:
        raise ValueError("Input mutated")
    json.dump(dict(protocol=req["protocol"], case_id=req["case_id"], capability=req["capability"],
                   ok=True, result=result, errors=[], warnings=[]), sys.stdout)
