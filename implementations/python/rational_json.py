"""Rational-only strict JSON binding, retaining every numeric token spelling.

Adapted from the iterative parser in aeonic.py. Keep the frozen comparison and
finite bindings unchanged; structured rational fixtures also preserve integer -0.
Outer transport parsing remains outside logical operation byte/depth budgets.
"""
import json

from aeonic import RawNumber, bad_constant


def strict_json(value):
    decoder = json.JSONDecoder(parse_constant=bad_constant, parse_float=RawNumber,
                               parse_int=RawNumber)
    offset = 0; frames = []; result = None; root_set = False
    while True:
        while offset < len(value) and value[offset] in " \r\n\t":
            offset += 1
        if not frames and root_set:
            if offset != len(value):
                raise ValueError("Trailing JSON content")
            return result
        if offset >= len(value):
            raise ValueError("Incomplete JSON")
        if frames:
            current, state, key = frames[-1]
            if state in {"first-key", "key"}:
                if state == "first-key" and value[offset] == "}":
                    frames.pop(); offset += 1; continue
                if value[offset] != '"':
                    raise ValueError("JSON object key required")
                key, offset = decoder.raw_decode(value, offset)
                if key in current:
                    raise ValueError("Duplicate JSON member")
                frames[-1][1:] = ["colon", key]
                continue
            if state == "colon":
                if value[offset] != ":":
                    raise ValueError("JSON colon required")
                frames[-1][1] = "value"; offset += 1; continue
            if state == "comma":
                ending = "}" if isinstance(current, dict) else "]"
                if value[offset] == ending:
                    frames.pop(); offset += 1; continue
                if value[offset] != ",":
                    raise ValueError("JSON comma required")
                frames[-1][1] = "key" if isinstance(current, dict) else "value"
                offset += 1; continue
            if state == "first-value" and value[offset] == "]":
                frames.pop(); offset += 1; continue
        char = value[offset]
        container = char in "[{"
        if container:
            item = {} if char == "{" else []; offset += 1
        else:
            item, offset = decoder.raw_decode(value, offset)
            if isinstance(item, (dict, list)):
                raise ValueError("Unexpected JSON container")
        if frames:
            current, state, key = frames[-1]
            if isinstance(current, dict):
                current[key] = item
            else:
                current.append(item)
            frames[-1][1] = "comma"
        else:
            result = item; root_set = True
        if container:
            frames.append([item, "first-key" if isinstance(item, dict) else "first-value", None])
