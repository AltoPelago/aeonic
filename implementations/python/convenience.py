"""Application-level calculation/materialization composition; not a new CTS lane."""
import json
import sys

from arithmetic import evaluate_arithmetic, evaluate_arithmetic_text
from rational_arithmetic import evaluate_rational_arithmetic, evaluate_rational_arithmetic_text
from rational_json import strict_json

_MISSING = object()


def _combine(request, output, resource_limits, first, next_operation, rational):
    if not isinstance(output, dict) or "family" not in output:
        raise TypeError("Combined arithmetic requires an output object with an explicit family.")
    def invoke(function, value):
        return function(value) if resource_limits is _MISSING else function(value, resource_limits)
    calculated = invoke(first, request)
    if calculated["outcome"] != "value":
        return dict(calculated, step="calculation")
    steps = [dict(step="calculation", metadata=calculated["metadata"])]
    context = dict(profile=calculated["metadata"]["effectivePolicy"]["profile"])
    value = calculated["value"]
    if rational and "quantize" in output:
        quantized = invoke(next_operation, dict(operation="quantize", input=dict(value=value, context=context, policy=output["quantize"])))
        if quantized["outcome"] != "value":
            return dict(quantized, step="quantization")
        steps.append(dict(step="quantization", metadata=quantized["metadata"]))
        value = quantized["value"]
    policy = {key: value for key, value in output.items() if key != "quantize"} if rational else output
    materialized = invoke(next_operation, dict(operation="materialize", input=dict(value=value, context=context, policy=policy)))
    if materialized["outcome"] != "value":
        return dict(materialized, step="materialization")
    steps.append(dict(step="materialization", metadata=materialized["metadata"]))
    return dict(outcome="value", value=materialized["value"], metadata=dict(steps=steps))


def evaluate_arithmetic_and_materialize(request, output, resource_limits=_MISSING):
    return _combine(request, output, resource_limits, evaluate_arithmetic, evaluate_arithmetic, False)


def evaluate_arithmetic_and_materialize_text(request_text, output, resource_limits=_MISSING):
    return _combine(request_text, output, resource_limits, evaluate_arithmetic_text, evaluate_arithmetic, False)


def evaluate_rational_arithmetic_and_materialize(request, output, resource_limits=_MISSING):
    return _combine(request, output, resource_limits, evaluate_rational_arithmetic, evaluate_rational_arithmetic, True)


def evaluate_rational_arithmetic_and_materialize_text(request_text, output, resource_limits=_MISSING):
    return _combine(request_text, output, resource_limits, evaluate_rational_arithmetic_text, evaluate_rational_arithmetic, True)


def main():
    # Fixed local-playground transport. No code/executable/settings are admitted.
    if len(sys.argv) != 1:
        raise ValueError("Unknown convenience adapter argument")
    envelope = strict_json(sys.stdin.buffer.read().decode("utf-8"))
    if (not isinstance(envelope, dict) or set(envelope) != {"capability", "requestText", "outputPolicyText"}
            or envelope["capability"] not in ("finite", "rational")
            or not isinstance(envelope["requestText"], str) or not isinstance(envelope["outputPolicyText"], str)):
        raise ValueError("Malformed convenience envelope")
    output_text = envelope["outputPolicyText"]
    from aeonic import scalar, text_depth
    if not scalar(output_text) or len(output_text.encode("utf-8")) > 16384 or text_depth(output_text, 8):
        raise ValueError("Playground output policy exceeds its text/depth allowance")
    output = strict_json(output_text)
    function = evaluate_arithmetic_and_materialize_text if envelope["capability"] == "finite" else evaluate_rational_arithmetic_and_materialize_text
    print(json.dumps(dict(result=function(envelope["requestText"], output)), ensure_ascii=True))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("Convenience API failure: " + str(error), file=sys.stderr)
        sys.exit(1)
