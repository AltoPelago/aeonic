"""Structural descriptor checks shared by all five operations."""

import json
from pathlib import Path
import re
from calendar import monthrange

from string_operations import _Operand
from prose import established_prose

_SOURCE = json.loads(
    (Path(__file__).resolve().parents[2] / "resources/list/lexical.json").read_text(
        "utf-8"
    )
)
_RULES = {}
for key, pattern in _SOURCE.items():
    _SOURCE[key] = re.sub(
        r"\{([a-zA-Z]+)\}", lambda m: "(?:" + _SOURCE[m[1]] + ")", pattern
    )
    _RULES[key] = re.compile(_SOURCE[key])
_LITERAL = {
    "finiteNumber",
    "toggle",
    "infinity",
    "nan",
    "hex",
    "radix",
    "encoding",
    "symbol",
    "sep",
    "reference",
    "date",
    "time",
    "datetime",
    "wtc",
    "null",
}


def bad():
    raise _Operand("invalid_operand")


def _datatype(text, qualifier=False):
    if type(text) is not str:
        bad()
    depth = i = 0
    state = "name"
    while i < len(text):
        match = _RULES["typeToken"].match(text, i)
        if not match:
            bad()
        t = match[0]
        i = match.end()
        if t[0] in "/ \t\r\n":
            if qualifier or i == len(t) or i == len(text):
                bad()
            continue
        if state == "name":
            if not _RULES["name"].fullmatch(t):
                bad()
            state = (
                "clarifier"
                if not qualifier and _RULES["nonGeneric"].fullmatch(t)
                else "generic"
            )
        elif state == "arg":
            if not (
                _RULES["finiteNumber"].fullmatch(t)
                or _RULES["double" if qualifier else "quoted"].fullmatch(t)
            ):
                bad()
            state = "close"
        elif state == "close":
            if t == ",":
                state = "arg"
            elif t == "]":
                state = "done"
            else:
                bad()
        elif t == "<" and state == "generic":
            depth += 1
            state = "name"
        elif t == "[" and state != "done":
            state = "arg"
        elif t == ">" and depth:
            depth -= 1
            state = "generic" if qualifier else "clarifier"
        elif (depth and t == ",") or (not depth and qualifier and t == "|"):
            state = "name"
        else:
            bad()
    if depth or state not in ("generic", "clarifier", "done"):
        bad()


def _unescape(m):
    a, b, c = m.groups()
    if c:
        return dict(n="\n", r="\r", t="\t", b="\b", f="\f").get(c, c)
    return chr(int(a or b, 16))


def _scalar(k, v, revised):
    if k == "boolean":
        if type(v) is not bool:
            bad()
        return
    if type(v) is not str:
        bad()
    if k == "string" or (not revised and k == "trimtick") or (revised and k == "prose" and established_prose(v)):
        return
    if k == "sansa":
        prefix = _RULES["address"].match(v)
        if not prefix:
            bad()
        if prefix.end() != len(v):
            if v[prefix.end()] != ":":
                bad()
            _datatype(v[prefix.end() + 1 :], True)
        return
    if k not in _LITERAL:
        bad()
    match = _RULES[k].fullmatch(v)
    if not match:
        bad()
    if k == "null" and v[1] in ('"', "'"):
        reason = re.sub(
            r"\\(?:u\{([\da-fA-F]+)\}|u([\da-fA-F]{4})|([\s\S]))", _unescape, v[2:-1]
        )
        if not reason.strip(" \t\r\n\f\v") or reason in (
            "none",
            "notSet",
            "notApplicable",
            "tombstone",
        ):
            bad()
    if k in ("date", "datetime", "wtc"):
        year, month, day = match.groups()[:3]
        if day and int(day) > monthrange(int(year), int(month))[1]:
            bad()
        if k == "wtc" and match[4].lower() == "local" and match[4] != "local":
            bad()


def inspect_value(root, revised=False):
    """Inspect the entire descriptor before reporting identity collisions."""
    pending = [root]
    ids = set()
    duplicate = references = False

    def entries(rows):
        if type(rows) is not list:
            bad()
        keys = set()
        for row in rows:
            if type(row) is not dict or row.keys() != {"key", "value"}:
                bad()
            key, value = row["key"], row["value"]
            if type(key) is not str or key in keys or type(value) is not dict:
                bad()
            if value.get("category") == "node" and value.get("tag") != key:
                bad()
            keys.add(key)
            pending.append(value)

    while pending:
        x = pending.pop()
        if type(x) is not dict or type(x.get("category")) is not str:
            bad()
        fields = {"category"}
        if "metadata" in x:
            fields.add("metadata")
            m = x["metadata"]
            if (
                type(m) is not dict
                or not m
                or m.keys() - {"identity", "datatype", "attributes"}
            ):
                bad()
            if "identity" in m:
                name = m["identity"]
                if type(name) is not str or not _RULES["identity"].fullmatch(name):
                    bad()
                if name in ids:
                    duplicate = True
                ids.add(name)
            if "attributes" in m:
                entries(m["attributes"])
            if "datatype" in m:
                _datatype(m["datatype"])
        k = x["category"]
        if k == "object":
            fields.add("entries")
            entries(x.get("entries"))
        elif k in ("node", "list", "tuple"):
            if k == "node":
                fields.add("tag")
                if type(x.get("tag")) is not str:
                    bad()
            field = "children" if k == "node" else "elements"
            fields.add(field)
            if type(x.get(field)) is not list:
                bad()
            pending.extend(x[field])
        else:
            fields.add("value")
            _scalar(k, x.get("value"), revised)
            if k == "reference":
                if x.get("kind") != (
                    "pointer" if x["value"].startswith("~>") else "clone"
                ):
                    bad()
                fields.add("kind")
                references = True
        if fields != x.keys():
            bad()
    return duplicate, references
