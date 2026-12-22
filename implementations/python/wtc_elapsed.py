"""Synchronous authority-backed WTC elapsed arithmetic. No host time zone or float conversions."""

from copy import deepcopy
from dataclasses import dataclass
from types import MappingProxyType
from weakref import WeakKeyDictionary
import hashlib, json, re, math
import wtc_binding as w
import wtc_civil_day as civil
from wtc_data import (
    ROOT,
    NS,
    DAY,
    Failure,
    coordinate,
    coordinate_text,
    logical_bytes,
    bounded_bytes,
    parse_claim,
    named_zone,
    validate,
    admit,
    check,
    fail,
    integer_value,
)


def load(name):
    return json.loads(
        (ROOT / "resources/wtc" / ("wtc-elapsed-" + name + ".json")).read_text()
    )


_SCHEMA = load("contract.schema")
_DEFAULT = load("resource-defaults")
LIMITS = MappingProxyType(_DEFAULT["operation"])
PROFILE = "aeon.wtc.elapsed.v1"
BINDING = "aeonic.operations.temporal.wtc-elapsed.v1"
CAPABILITY = "Aeonic.Operations.Temporal.WTC.ElapsedArithmetic"
BASE = dict(
    conflictAuthority="reject",
    disambiguation="preserve",
    gap=dict(action="preserveClaim"),
)
NONE = "none-declared"
APPROX = "approximation-declared"
_EPOCH = coordinate("1970-01-01T00:00:00")
_handles = WeakKeyDictionary()
_contexts = WeakKeyDictionary()


def valid(name, x):
    return validate(_SCHEMA["$defs"][name], x, _SCHEMA)


def compatible(auth):
    state = w.authority_state(auth)
    return state and state["execution"] == "sync" and state.get("whole_seconds", True)


def require(test):
    if not test:
        raise TypeError("Invalid elapsed configuration")


def limits(base, over, capacity=None):
    require(
        type(over) is dict
        and all(
            k in base and type(v) is int and 0 <= v <= 2147483647
            for k, v in over.items()
        )
    )
    out = {**base, **over}
    require(capacity is None or all(v <= capacity[k] for k, v in out.items()))
    return out


def canonical(x):
    # Closed ASCII field names and signed 32-bit integers are the entire JCS subset.
    return json.dumps(
        x, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    ).encode()


def install(raw, pin, verify, settings):
    l = limits(_DEFAULT["configuration"], settings)
    require(type(raw) in (str, bytes) and len(raw) <= l["rawBytes"])
    if type(raw) is bytes:
        raw = raw.decode("utf8")
    require(len(raw.encode()) <= l["rawBytes"])

    def pairs(rows):
        d = dict(rows)
        require(len(d) == len(rows))
        return d

    def number(s):
        require(len(s) <= 11 and s != "-0")
        return int(s)

    envelope = json.loads(
        raw,
        object_pairs_hook=pairs,
        parse_int=number,
        parse_float=lambda s: require(False),
        parse_constant=lambda s: require(False),
    )
    stack = [(envelope, 1)]
    nodes = size = 0
    while stack:
        x, d = stack.pop()
        nodes += 1
        if type(x) in (list, dict):
            require(d <= l["depth"])
            if type(x) is dict:
                size += sum(len(k.encode()) for k in x)
            stack.extend((v, d + 1) for v in (x.values() if type(x) is dict else x))
        elif type(x) is str:
            size += len(x.encode())
        require(nodes <= l["nodes"] and size <= l["textBytes"])
    schema = load("authority.schema")
    require(validate(schema, envelope, schema))
    p = envelope["payload"]
    data = canonical(p)
    require(
        len(data) <= l["canonicalBytes"] and len(p["adjustments"]) <= l["adjustments"]
    )
    digest = hashlib.sha256(data).hexdigest()
    require(envelope["sha256"] == digest)
    s, e = coordinate(p["coverageStart"]), coordinate(p["coverageEndExclusive"])
    require(s is not None and e is not None and s < e)
    ident = dict(
        sha256=digest,
        **{k: p[k] for k in ("profile", "version", "epoch", "authority", "release")},
    )
    changes = [(s, p["initialTaiMinusUtc"])]
    for event in p["adjustments"]:
        at = coordinate(event["effectiveDate"] + "T00:00:00")
        offset = changes[-1][1] + event["adjustment"]
        require(
            at is not None and changes[-1][0] < at <= e and -(2**31) <= offset < 2**31
        )
        changes.append((at, offset))

    def midnight(day):
        lo, hi = 0, len(changes)
        while hi - lo > 1:
            mid = (hi + lo) // 2
            if changes[mid][0] <= day:
                lo = mid
            else:
                hi = mid
        return (day - _EPOCH) // NS + changes[lo][1]

    require(midnight(s) > 0)
    expected = dict(authority=p["authority"], release=p["release"], sha256=digest)
    if verify is None:
        require(pin == expected)
    else:
        require(
            pin is None
            and callable(verify)
            and l["verificationWork"]
            and len(canonical(envelope)) <= l["verificationInputBytes"]
        )
        response = verify(canonical(envelope))
        require(
            type(response) is dict
            and len(response) == 1
            and type(next(iter(response))) is str
            and "verified" in response
            and response["verified"] is True
            and logical_bytes(response) <= l["verificationResponseBytes"]
        )
    return ident, s, e, midnight


def exact(c, e=0):
    text = str(c)
    if text in ("", "-0", "0"):
        return dict(category="exactNumber", coefficient="0", exponent="0")
    trimmed = text.rstrip("0")
    return dict(
        category="exactNumber",
        coefficient=trimmed,
        exponent=str(e + len(text) - len(trimmed)),
    )


def magnitude(x):
    return len(x["coefficient"].lstrip("-")) + int(x["exponent"])


def compare(a, b):
    def sign(n):
        return 0 if n["coefficient"] == "0" else -1 if n["coefficient"][0] == "-" else 1

    sa, sb = sign(a), sign(b)
    if sa != sb:
        return sa - sb
    if not sa:
        return 0
    left = (magnitude(a), a["coefficient"].lstrip("-"))
    right = (magnitude(b), b["coefficient"].lstrip("-"))
    return sa * ((left > right) - (left < right))


def parts(n):
    # Only bounded positive TAI positions reach this conversion.
    c = n["coefficient"]
    i = magnitude(n)
    return int(c[:i].ljust(i, "0") or "0"), ("0" * (-i) + c[max(i, 0) :]) or "0"


def combined(whole, fraction):
    return exact(str(whole) + fraction, -len(fraction))


def subtract(a, b, negate=False):
    e = min(int(a["exponent"]), int(b["exponent"]))

    def scaled(n):
        return integer_value(n["coefficient"]) * 10 ** (int(n["exponent"]) - e)

    v = scaled(a) + (-1 if not negate else 1) * scaled(b)
    # Avoid the interpreter's global decimal-to-text ceiling for raised precision.
    chunks = []
    m = abs(v)
    while m:
        m, r = divmod(m, 10**1000)
        chunks.append(str(r))
    return exact(
        ("-" if v < 0 else "")
        + "".join(
            s if i == 0 else s.zfill(1000) for i, s in enumerate(reversed(chunks))
        ),
        e,
    )


def history(*xs):
    return APPROX if any(x.get("history") == APPROX for x in xs) else NONE


def drive(generator):
    reply = None
    while True:
        try:
            callback, request = generator.send(reply)
        except StopIteration as stop:
            return stop.value
        try:
            reply = (True, callback(request))
        except Exception:
            reply = (False, None)


@dataclass(frozen=True)
class ElapsedResult:
    result: dict
    handle: object = None


class Run(w.Invocation):
    def __init__(self, ctx, l, options):
        super().__init__((dict(clock="directUTC", cache=None), l, options))
        self.settings = ctx
        self.ident, self.start, self.end, self.midnight = ctx["table"]
        self.work["mapping"] = 0
        self.cache = {}
        self.stage = "admission"
        self.key = "root"

    def need(self, test, reason="resource_limit"):
        check(test, reason, self.stage, self.key)

    def stop(self, phase, stage=None):
        try:
            super().stop(phase, stage)
        except Failure as err:
            fail(
                err.reason if err.reason != "callback_failure" else "provider_failure",
                "execution",
                "root",
            )

    def guard(self, n):
        c = n["coefficient"].lstrip("-")
        e = n["exponent"]
        self.need(
            len(c) <= self.lim["coefficientDigits"]
            and len(e.lstrip("-")) <= self.lim["exponentDigits"]
            and len(e.lstrip("-")) <= 10
            and abs(int(e)) <= self.lim["exponentMagnitude"]
            and -int(e) <= self.lim["fractionDigits"]
        )
        return n

    def amount(self, bundle):
        # Required numeric fields are checked before wrapper history and extras.
        n = bundle.get("number") if type(bundle) is dict else None
        self.need(type(n) is dict, "invalid_operand")
        finite = n.get("category") == "finiteNumber"
        keys = (
            {"category", "value"} if finite else {"category", "coefficient", "exponent"}
        )
        if n.get("category") == "exactRational":
            keys.add("denominator")
        number = {k: n[k] for k in keys if k in n}
        result = self.required_amount(dict(number=number, history=NONE))
        self.need(
            set(n) == keys
            and set(bundle) <= {"number", "history"}
            and (
                (finite and "history" not in bundle)
                or valid("numericHistory", bundle.get("history"))
            ),
            "invalid_operand",
        )
        return result

    def required_amount(self, b):
        n = b.get("number") if type(b) is dict else None
        bad = "invalid_operand"
        self.need(type(n) is dict, bad)
        rational = n.get("category") == "exactRational"
        if rational:
            den = n.get("denominator")
            self.need(type(den) is str and re.fullmatch("[1-9][0-9]*", den), bad)
            n = {**n, "category": "exactNumber"}
            del n["denominator"]
            b = dict(b, number=n)
        self.need(valid("duration", b), bad)
        finite = n["category"] == "finiteNumber"
        if finite:
            text = n["value"]
            base, _, exp = text.lower().partition("e")
            digits, _, frac = base.lstrip("+-").partition(".")
            coeff = (digits + frac).lstrip("0") or "0"
            self.need(
                len(text) <= self.lim["numericCharacters"]
                and len(frac) <= self.lim["fractionDigits"]
            )
        else:
            exp = n["exponent"]
            coeff = n["coefficient"]
            self.need(coeff == "0" and exp == "0" or not coeff.endswith("0"), bad)
            self.need(len(coeff) + len(exp) <= self.lim["numericCharacters"])
        raw = exp.lstrip("+-")
        self.need(len(raw) <= self.lim["exponentDigits"] and len(raw.lstrip("0")) <= 10)
        power = int(raw.lstrip("0") or "0") * (-1 if exp.startswith("-") else 1)
        self.need(abs(power) <= self.lim["exponentMagnitude"])
        if rational:
            self.guard(n)
            d = integer_value(den)
            self.need(d > 1 and math.gcd(d, 10 * integer_value(coeff)) == 1, bad)
            return None
        return self.guard(
            exact(("-" if base.startswith("-") else "") + coeff, power - len(frac))
            if finite
            else n
        )

    def forward(self, at, inserted=False, fraction=None):
        day = at - at % DAY
        self.need(self.start <= day < self.end, "authority_coverage_unavailable")
        idx = at % DAY // NS + int(inserted)
        if inserted and idx != 86400:
            return None
        sec = self.midnight(day) + idx
        if sec >= self.midnight(day + DAY):
            return None
        return combined(sec, fraction or str(at % NS).zfill(9))

    def inverse(self, n):
        self.mapping(1)
        self.need(
            compare(n, exact(self.midnight(self.start))) >= 0
            and compare(n, exact(self.midnight(self.end))) < 0,
            "authority_coverage_unavailable",
        )
        seconds, fraction = parts(n)
        self.need(
            self.midnight(self.start) <= seconds < self.midnight(self.end),
            "authority_coverage_unavailable",
        )
        lo, hi = self.start, self.end
        while hi - lo > DAY:
            mid = lo + (hi - lo) // DAY // 2 * DAY
            if self.midnight(mid) <= seconds:
                lo = mid
            else:
                hi = mid
        index = seconds - self.midnight(lo)
        return lo + min(index, 86399) * NS, index == 86400, fraction

    def mapping(self, n):
        self.need(self.work["mapping"] + n <= self.lim["mappingWork"])
        self.work["mapping"] += n

    def candidates(self, instants):
        self.stage = "mapping"
        self.need(
            all(coordinate(v) is not None for v in instants), "unrepresentable_result"
        )
        ordered = sorted(set(map(coordinate, instants)))
        self.need(self.work["mapping"] + len(ordered) <= self.lim["mappingWork"])
        out = {}
        for at in ordered:
            self.mapping(1)
            out[coordinate_text(at, True)] = self.forward(at)
        for t in out.values():
            if t:
                self.guard(t)
        return out

    def provider(self, kind, c, at):
        self.need(self.ctx["authority"] is not None, "authority_unavailable")
        self.need(w.covers(self.ctx["pin"], at), "authority_coverage_unavailable")
        response = drive(self.query(kind, c, at))
        status = response["status"]
        if status != "ok":
            fail(
                {
                    "zone_unavailable": "zone_unavailable",
                    "target_year_out_of_range": "unrepresentable_result",
                }.get(status, "authority_coverage_unavailable"),
                self.stage,
                self.key,
            )
        self.need(c["zone"] in self.ctx["authority"]["zones"], "zone_unavailable")
        return response

    def project(self, c, at):
        return self.provider("projection", c, at - at % NS)["projection"][
            "offsetSeconds"
        ]

    def position(self, c, n, at, inserted, fraction, offset):
        at -= at % NS
        local = coordinate_text(at + integer_value(offset) * NS)
        self.need(local is not None, "unrepresentable_result")
        return dict(
            tai=n,
            utc=coordinate_text(at, True),
            local=local,
            fraction=fraction,
            leap="inserted" if inserted else "ordinary",
            offsetSeconds=offset,
            zone=c["zone"],
            timezoneAuthority=self.ctx["pin"],
            mappingAuthority=self.ident,
        )

    admit_reply = staticmethod(admit)

    def verify(self, value):
        h = self.options.get("handles", {}).get(self.key)
        store = self.settings["trust"]
        registry = {
            "assessment.v1": w._ASSESSMENTS,
            "materialization.v1": w._MATERIALS,
        }.get(value["record"], _handles)
        state = w.registry_get(registry, h)
        if state and store.recognizes(state["producer"]) and state["record"] == value:
            self.used.append((state["producer"], self.key))
            return
        fn = self.settings["verify"]
        self.need(fn is not None, "untrusted_provenance")
        evidence = self.options.get("evidence", "")
        records = [dict(record=value, evidence=evidence)]
        if value["record"] == "materialization.v1":
            records.insert(
                0,
                dict(record=value["assessment"], kind="assessment", evidence=evidence),
            )
        elif value["record"] == "assessment.v1":
            records[0]["kind"] = "assessment"
        self.need(
            self.work["verification"] + len(records) <= self.lim["verificationWork"]
        )
        for request in records:
            self.stop("beforeQuery")
            size = bounded_bytes(
                request,
                min(
                    self.lim["verificationInputBytes"],
                    self.lim["verificationInputBytesTotal"] - self.verification_input,
                ),
                "trust",
                self.key,
            )
            self.verification_input += size
            self.need(
                size <= self.lim["verificationInputBytes"]
                and self.verification_input <= self.lim["verificationInputBytesTotal"]
            )
            self.work["verification"] += 1
            key = canonical(request)
            if key not in self.cache:
                self.work["verifierCallbacks"] += 1
                try:
                    r = fn(deepcopy(request))
                except Exception:
                    self.stop("afterQuery")
                    fail("verifier_failure", "trust", self.key)
                self.stop("afterQuery")
                r = self.admit_reply(
                    r,
                    self.lim,
                    "trust",
                    self.key,
                    "invalid_verifier_response",
                    min(
                        self.lim["verificationResponseBytes"],
                        self.lim["verificationResponseBytesTotal"]
                        - self.verification_response,
                    ),
                )
                if self.settings["cache"]:
                    self.cache[key] = r
            else:
                r = self.cache[key]
            self.verification_response += logical_bytes(r)
            self.need(
                self.verification_response <= self.lim["verificationResponseBytesTotal"]
            )
            self.need(
                type(r) is dict
                and list(r) == ["verified"]
                and type(r["verified"]) is bool,
                "invalid_verifier_response",
            )
            self.need(r["verified"], "untrusted_provenance")

    def ordered(self, name, x):
        # Traverse the fixed schema in declaration order. Each child's guards
        # run before any later field or the parent's extra-key check.
        bad = "invalid_operand"
        self.need(type(x) is dict, bad)
        definition = _SCHEMA["$defs"][name]
        for k, field in definition["properties"].items():
            if k not in x:
                self.need(k not in definition["required"], bad)
                continue
            v = x[k]
            if k in ("assessment", "claim"):
                self.ordered(k, v)
            elif (
                name == "instantRecord"
                and k in ("original", "current", "previousMapping", "previousTimezone")
                and v is not None
            ):
                self.ordered("position", v)
            elif k == "tai":
                self.ordered("exactNumber", v)
            elif k == "lastShift" and v is not None:
                self.need(self.amount(v) is not None, bad)
            else:
                self.need(validate(field, v, _SCHEMA), bad)
            if name == "claim" and k == "text":
                c = parse_claim(v if "&" in v else v + "&Etc/UTC")
                self.need(c is not None, bad)
                self.need(len(c["fraction"]) <= self.lim["fractionDigits"])
            if name == "position" and k == "fraction":
                self.need(v == "0" or len(v) <= self.lim["fractionDigits"])
        if name == "assessment":
            self.need(logical_bytes(x) <= self.lim["assessmentBytes"])
        if name == "exactNumber":
            self.need(
                len(x["coefficient"]) + len(x["exponent"])
                <= self.lim["numericCharacters"]
            )
            self.guard(x)
        self.need(set(x) <= definition["properties"].keys(), bad)

    def inspect(self, x, p):
        bad = "invalid_operand"
        self.need(type(x) is dict, bad)
        record = x.get("record")
        name = (
            "instantRecord"
            if record == "elapsedInstant.v1"
            else (
                "assessment"
                if record == "assessment.v1"
                else "materialization" if record == "materialization.v1" else "claim"
            )
        )
        self.ordered(name, x)
        self.need(valid("temporal", x), bad)
        kind = x.get("record")
        a = x.get("assessment", x)
        claim = a.get("claim", a)
        text = claim["text"]
        c = parse_claim(text if "&" in text else text + "&Etc/UTC")
        self.need(c is not None, bad)
        self.need(len(c["fraction"]) <= self.lim["fractionDigits"])
        eligible = "&" in text and not c["rejection"] and named_zone(c["zone"])
        if kind:
            self.need(logical_bytes(a) <= self.lim["assessmentBytes"])
            try:
                w.validate_assessment(a)
                if kind == "materialization.v1":
                    w.validate_materialization(x)
            except Failure:
                self.need(False, bad)
            # Derive agreement from complete candidate evidence before trusting the verdict.
            mapping = a["zoneMapping"]
            if mapping and mapping["cardinality"] != "unresolved":
                if (
                    c["anchor"] not in (None, "-00:00")
                    and mapping["omittedOutOfRange"] == "0"
                ):
                    match = any(
                        integer_value(v["offsetSeconds"]) == w.offset(c["anchor"])
                        for v in mapping["candidates"]
                    )
                    self.need(
                        a["offsetAgreement"]
                        == ("matching" if match else "nonmatching"),
                        bad,
                    )
                self.need(
                    a["authorityAssessment"]
                    == (
                        "contradicted"
                        if a["offsetAgreement"] == "nonmatching"
                        else "confirmed"
                    ),
                    bad,
                )
            if kind == "materialization.v1":
                policy = x["outputPolicy"]
                boundary = x["target"]["kind"] == "temporal" and policy["action"] in (
                    "nextValid",
                    "previousValid",
                )
                if boundary:
                    target = parse_claim(x["target"]["text"])
                    forward = policy["action"] == "nextValid"
                    self.need(
                        w.confirmed_gap(a)
                        and not a["selected"]
                        and target
                        and not target["rejection"]
                        and target["anchor"] not in (None, "Z", "-00:00")
                        and target["fraction"]
                        == ("0" if forward else "9") * int(policy["fractionScale"])
                        and (
                            target["position"] > c["position"]
                            if forward
                            else target["position"] < c["position"]
                        ),
                        bad,
                    )
                    self.need(len(target["fraction"]) <= self.lim["fractionDigits"])
                eligible = eligible and boundary
            eligible = eligible and a["profileStatus"] == "admitted"
        if kind == "elapsedInstant.v1":
            if a["offsetAgreement"] == "nonmatching":
                mode = x["resolution"]["conflictAuthority"]
                self.need(mode in ("reference", "temporal"), bad)
                if (
                    a["selected"]
                    or a["intrinsicDisposition"] == "disregardedByReference"
                ):
                    self.need(
                        mode
                        == (
                            "temporal"
                            if (a["selected"] or {}).get("origin") == "intrinsic"
                            else "reference"
                        ),
                        bad,
                    )
            adjusted = (
                (a["zoneMapping"] or {}).get("cardinality") == "zero"
                and x["resolution"]["gap"]["action"] in ("nextValid", "previousValid")
                and not (
                    a["offsetAgreement"] == "nonmatching"
                    and x["resolution"]["conflictAuthority"] == "temporal"
                )
            )
            self.need(x["gapAdjusted"] == adjusted, bad)
            for flag, prev in [
                ("timezoneReassessment", "previousTimezone"),
                ("utcMappingReassessment", "previousMapping"),
            ]:
                self.need(x[flag] == (x[prev] is not None), bad)
            for k in ["original", "previousTimezone", "previousMapping", "current"]:
                pos = x[k]
                if not pos:
                    continue
                t = pos["tai"]
                self.need(
                    t["coefficient"][0] not in "-0"
                    and not t["coefficient"].endswith("0"),
                    bad,
                )
                self.guard(t)
                self.need(
                    1 <= magnitude(t) <= 12 and parts(t)[1] == pos["fraction"], bad
                )
                self.need(
                    pos["leap"] != "inserted" or pos["utc"].endswith("23:59:59Z"), bad
                )
                at = coordinate(pos["utc"])
                self.need(
                    at is not None
                    and pos["zone"] == c["zone"]
                    and w.valid_pin(pos["timezoneAuthority"])
                    and coordinate_text(at + integer_value(pos["offsetSeconds"]) * NS)
                    == pos["local"],
                    bad,
                )
                self.need(
                    len(pos["fraction"].rstrip("0")) <= self.lim["fractionDigits"]
                )
                if pos["mappingAuthority"] == self.ident:
                    self.need(self.start <= at < self.end, bad)
                    self.need(
                        self.forward(at, pos["leap"] == "inserted", pos["fraction"])
                        == t,
                        bad,
                    )
            original = x["original"]
            self.need(
                original["leap"] == "ordinary"
                and original["timezoneAuthority"] == a["authority"],
                bad,
            )
            instant = (
                original["utc"][:-1]
                + ("" if original["fraction"] == "0" else "." + original["fraction"])
                + "Z"
            )
            if adjusted:
                gp = x["resolution"]["gap"]
                grid = 10 ** (9 - int(gp["fractionScale"]))
                wall = coordinate(original["local"])
                forward = gp["action"] == "nextValid"
                expected = 0 if forward else NS - grid
                self.need(
                    not a["selected"]
                    and len(original["fraction"]) <= 9
                    and int(original["fraction"].ljust(9, "0")) == expected,
                    bad,
                )
                self.need(
                    (
                        wall > c["position"]
                        if forward
                        else wall + expected < c["position"]
                    ),
                    bad,
                )
            else:
                intrinsic = (
                    a["offsetAgreement"] == "nonmatching"
                    and x["resolution"]["conflictAuthority"] == "temporal"
                )
                if a["selected"] or intrinsic:
                    self.need(
                        instant
                        == (
                            a["selected"]["instant"]
                            if a["selected"]
                            else a["intrinsicInstant"]
                        ),
                        bad,
                    )
                    if a["projection"]:
                        self.need(
                            a["projection"]["offsetSeconds"]
                            == original["offsetSeconds"],
                            bad,
                        )
                    if a["selected"] and a["selected"]["origin"] == "zoneCandidate":
                        self.need(
                            a["selected"]["offsetSeconds"] == original["offsetSeconds"],
                            bad,
                        )
                else:
                    self.need(
                        dict(instant=instant, offsetSeconds=original["offsetSeconds"])
                        in (a["zoneMapping"] or {}).get("candidates", []),
                        bad,
                    )
                    # Never apply current deletion rules to a historical mapping.
                    if original["mappingAuthority"] == self.ident:
                        live = []
                        for candidate in a["zoneMapping"]["candidates"]:
                            at = coordinate(candidate["instant"])
                            self.need(self.start <= at < self.end, bad)
                            if self.forward(at) is not None:
                                live.append(candidate)
                        mode = x["resolution"]["disambiguation"]
                        self.need(
                            live and (len(live) == 1 or mode in ("earlier", "later")),
                            bad,
                        )
                        self.need(
                            live[-1 if mode == "later" else 0]["instant"] == instant,
                            bad,
                        )
            if not x["timezoneReassessment"]:
                self.need(
                    x["original"]["timezoneAuthority"]
                    == x["current"]["timezoneAuthority"],
                    bad,
                )
            if not x["utcMappingReassessment"]:
                self.need(
                    x["original"]["mappingAuthority"]
                    == x["current"]["mappingAuthority"],
                    bad,
                )
            if x["lastShift"] is None:
                self.need(
                    x["original"]["tai"] == x["current"]["tai"]
                    and x["history"] == NONE,
                    bad,
                )
            if x["lastShift"] is not None:
                self.need(
                    self.amount(x["lastShift"]) is not None
                    and history(x, x["lastShift"]) == x["history"],
                    bad,
                )

        if p and (
            kind == "elapsedInstant.v1"
            or c["anchor"] == "Z"
            or "conflictAuthority" in p
            and c["anchor"] in (None, "-00:00")
        ):
            fail("invalid_policy", "policy", "policy")
        return c if eligible else None

    def establish(self, x, c, p):
        self.stage = "trust"
        provider = self.options.get("resolvers", {}).get(
            self.key, self.settings["authority"]
        )
        auth = w.authority_state(provider)
        pin = auth["pin"] if auth else None
        self.ctx.update(authority=auth, pin=pin)
        kind = x.get("record")
        if kind:
            self.verify(x)
        if kind == "elapsedInstant.v1":
            pos = x["current"]
            utc = pos["mappingAuthority"] != self.ident
            tz = pos["timezoneAuthority"] != pin
            if not utc and not tz:
                return x
            self.need(
                self.options.get("reassess") and auth, "assessment_context_mismatch"
            )
            updated = dict(x)
            if utc:
                self.stage = "mapping"
                at, leap, fraction = self.inverse(pos["tai"])
                updated.update(previousMapping=pos, utcMappingReassessment=True)
            else:
                at, leap, fraction = (
                    coordinate(pos["utc"]),
                    pos["leap"] == "inserted",
                    pos["fraction"],
                )
            if tz:
                updated.update(previousTimezone=pos, timezoneReassessment=True)
            self.stage = "projection"
            updated["current"] = self.position(
                c, pos["tai"], at, leap, fraction, self.project(c, at)
            )
            return updated
        z = c["anchor"] == "Z"
        mapped = None
        policy = {**BASE, **self.settings["policies"], **p}
        if z:
            policy = BASE.copy()
        if c["anchor"] in (None, "-00:00"):
            policy["conflictAuthority"] = "reject"
        material = kind == "materialization.v1"
        if kind:
            a = x["assessment"] if material else x
            raw = a["zoneMapping"] or {}
            reference = a["intrinsicDisposition"] == "disregardedByReference"
            if reference:
                policy["conflictAuthority"] = "reference"
            if (
                (a["selected"] or material)
                and p
                or "gap" in p
                and raw.get("cardinality") != "zero"
                or "disambiguation" in p
                and raw.get("cardinality") != "many"
                or "conflictAuthority" in p
                and (reference or a["offsetAgreement"] != "nonmatching")
            ):
                fail("invalid_policy", "policy", "policy")
            self.need(pin and a["authority"] == pin, "assessment_context_mismatch")
            if a["selected"]:
                policy = dict(
                    BASE, disambiguation=a["effectivePolicies"]["disambiguation"]
                )
                if c["anchor"] not in (None, "Z", "-00:00"):
                    policy["conflictAuthority"] = a["effectivePolicies"][
                        "conflictAuthority"
                    ]
            if material:
                policy["gap"] = x["outputPolicy"]
        else:
            if z:
                mapped = self.candidates([coordinate_text(c["position"], True)])
                self.stage = "selection"
                self.need(all(mapped.values()), "nonexistent_utc_coordinate")
            self.stage = "resolution"
            self.need(auth, "authority_unavailable")
            # The provider answers a missing zone with a charged query.
            self.ctx["authority"] = dict(auth, zones={c["zone"]})
            a = drive(
                self.resolve(
                    x,
                    dict(
                        conflictAuthority="preserve",
                        disambiguation="preserve",
                        gapPolicy="preserveClaim",
                    ),
                )
            )
            self.ctx["authority"] = auth
            if a["diagnostics"]:
                r = a["diagnostics"][0]["reason"]
                if r in (
                    "authority_outside_coverage",
                    "zone_unavailable",
                    "target_year_out_of_range",
                    "authority_unavailable",
                ):
                    self.need(
                        False,
                        dict(
                            authority_outside_coverage="authority_coverage_unavailable",
                            target_year_out_of_range="unrepresentable_result",
                        ).get(r, r),
                    )
            self.need(c["zone"] in auth["zones"], "zone_unavailable")
            self.need(logical_bytes(a) <= self.lim["assessmentBytes"])
        raw = a["zoneMapping"] or {}
        chosen = a["selected"]
        gap = False
        choices = raw.get("candidates", [])
        conflict = (
            a["offsetAgreement"] == "nonmatching"
            and a["intrinsicDisposition"] != "disregardedByReference"
            and not material
        )
        instants = (
            [chosen["instant"]]
            if chosen
            else [v["instant"] for v in choices]
            + ([a["intrinsicInstant"]] if conflict and a["intrinsicInstant"] else [])
        )
        if mapped is None:
            mapped = self.candidates(instants)
        self.stage = "selection"
        if not chosen and conflict:
            mode = policy["conflictAuthority"]
            self.need(mode != "reject", "offset_zone_conflict")
            self.need(mode != "preserve", "unresolved_instant")
            if mode == "temporal":
                chosen = dict(instant=a["intrinsicInstant"], origin="intrinsic")
        if not chosen and not choices:
            self.need(raw.get("cardinality") == "zero", "unresolved_instant")
            gp = policy["gap"]
            self.need(gp["action"] in ("nextValid", "previousValid"), "zone_gap")
            gap = True
            self.stage = "resolution"
            if material:
                target = parse_claim(x["target"]["text"])
                boundary = target["position"]
                self.need(
                    target["anchor"] not in (None, "-00:00"), "unresolved_instant"
                )
                off = w.offset(target["anchor"])
                choices = [
                    dict(
                        instant=coordinate_text(boundary - off * NS, True),
                        offsetSeconds=str(off),
                    )
                ]
            else:
                self.phase(2)
                bounds = self.provider("gapBounds", c, c["position"])
                boundary = (
                    coordinate(bounds["end"])
                    if gp["action"] == "nextValid"
                    else coordinate(bounds["start"])
                    - 10 ** (9 - int(gp["fractionScale"]))
                )
            self.need(
                boundary is not None and coordinate_text(boundary),
                "unrepresentable_result",
            )
            if not material:
                choices = self.provider("mapping", c, boundary)["mapping"]["candidates"]
            mapped = self.candidates([v["instant"] for v in choices])
            self.stage = "selection"
        if not chosen:
            live = [v for v in choices if mapped[v["instant"]]]
            self.need(live or not choices, "nonexistent_utc_coordinate")
            if gap:
                self.need(len(live) == 1, "ambiguous_gap_boundary")
            mode = policy["disambiguation"]
            self.need(
                live and (len(live) == 1 or mode in ("earlier", "later")),
                "unresolved_instant",
            )
            chosen = live[-1 if mode == "later" else 0]
        n = mapped.get(chosen["instant"])
        self.need(n, "nonexistent_utc_coordinate")
        at = coordinate(chosen["instant"])
        off = chosen.get("offsetSeconds")
        if chosen.get("origin") == "intrinsic":
            self.stage = "resolution"
            off = (
                a["projection"]["offsetSeconds"]
                if a["projection"]
                else self.project(c, at)
            )
        pos = self.position(c, n, at, False, parts(n)[1], off)
        return dict(
            record="elapsedInstant.v1",
            assessment=a,
            resolution=policy,
            original=pos,
            current=pos,
            previousTimezone=None,
            previousMapping=None,
            timezoneReassessment=False,
            utcMappingReassessment=False,
            gapAdjusted=gap,
            history=NONE,
            lastShift=None,
        )

    def evaluate(self, request, text):
        self.stop("entry")
        try:
            if text:
                request = civil._decode(request, self.lim["rawInputBytes"])
            civil._admit(request, self.lim)
            r = deepcopy(request)
        except civil._Exceeded:
            self.need(False)
        except (ValueError, TypeError, RecursionError):
            self.need(False, "invalid_request")
        self.stage = "shape"
        bad = "invalid_request"
        self.need(
            type(r) is dict and set(r) == {"binding", "operation", "input", "policy"},
            bad,
        )
        self.need(r["binding"] == BINDING, "unsupported_binding")
        op = r["operation"]
        self.need(op in ("shiftElapsed", "differenceElapsed"), "unsupported_operation")
        self.need(self.settings["available"], "unsupported_capability")
        shift = op == "shiftElapsed"
        keys = ["source", "duration"] if shift else ["left", "right"]
        inp, p = r["input"], r["policy"]
        self.need(type(inp) is dict and set(inp) == set(keys), bad)
        self.stage = self.key = "policy"
        self.need(
            validate(
                _SCHEMA["$defs"]["shiftRequest" if shift else "differenceRequest"][
                    "properties"
                ]["policy"],
                p,
                _SCHEMA,
            ),
            "invalid_policy",
        )
        profile = p.get("profile", self.settings["profile"])
        self.need(profile, "invalid_policy")
        self.need(profile == PROFILE, "unsupported_profile")
        parsed = {}
        for self.key in keys:
            self.stage = "operand"
            v = inp[self.key]
            parsed[self.key] = (
                self.amount(v)
                if self.key == "duration"
                else self.inspect(v, p.get(self.key, {}))
            )
        for self.key in keys:
            self.stage = "domain"
            self.need(parsed[self.key], "unsupported_domain")
        established = {}
        for self.key in keys:
            if self.key != "duration":
                established[self.key] = self.establish(
                    inp[self.key], parsed[self.key], p.get(self.key, {})
                )
        first = established[keys[0]]
        second = inp["duration"] if shift else established["right"]
        a = first["current"]["tai"]
        b = parsed["duration"] if shift else second["current"]["tai"]
        self.stage = "coverage"
        self.key = "result"
        self.mapping(1)
        lower, upper = exact(self.midnight(self.start)), exact(self.midnight(self.end))
        if shift:
            ok = (
                compare(b, subtract(lower, a)) >= 0
                and compare(b, subtract(upper, a)) < 0
            )
        else:
            ok = all(compare(t, lower) >= 0 and compare(t, upper) < 0 for t in (a, b))
        self.need(ok, "authority_coverage_unavailable")
        self.stage = "arithmetic"
        if b["coefficient"] == "0":
            n = a
        elif (
            a == b
            and not shift
            or shift
            and a["exponent"] == b["exponent"]
            and b["coefficient"] == "-" + a["coefficient"]
        ):
            n = exact(0)
        else:
            self.need(
                max(magnitude(a), magnitude(b))
                - min(int(a["exponent"]), int(b["exponent"]))
                + 1
                <= self.lim["workspaceDigits"]
            )
            n = self.guard(subtract(a, b, shift))
        meta = dict(profile=PROFILE, unit="SI-second", evaluation="exact-for-operands")
        if shift:
            self.stage = "mapping"
            at, leap, frac = self.inverse(n)
            self.stage = "projection"
            c = parsed["source"]
            pos = self.position(c, n, at, leap, frac, self.project(c, at))
            value = dict(
                first, current=pos, lastShift=second, history=history(first, second)
            )
        else:
            meta.update(established)
            value = dict(number=n, history=history(first, second))
        result = dict(
            outcome="value",
            operation=op,
            value=value,
            metadata=meta,
            work=self.counts(),
        )
        self.stage = "output"
        size = logical_bytes(result)
        self.need(
            size <= self.lim["resultBytes"]
            and (not text or size <= self.lim["rawOutputBytes"])
        )
        self.stop("beforePublish")
        for producer, key in self.used:
            check(
                self.settings["trust"].recognizes(producer),
                "untrusted_provenance",
                "trust",
                key,
            )
        handle = (
            w.seal(
                _handles,
                dict(record=deepcopy(value), producer=self.settings["producer"]),
            )
            if shift
            else None
        )
        return ElapsedResult(json.loads(json.dumps(result)), handle)


class Context:
    __slots__ = ("__weakref__",)
    execution = "sync"
    controls = ("cancelled", "deadline")

    def evaluate(self, request, *, text=False, resource_limits=None, **options):
        ctx = _contexts[self]
        require(
            set(options)
            <= {
                "resolvers",
                "handles",
                "reassess",
                "cancelled",
                "now",
                "deadline",
                "evidence",
            }
        )
        require(
            type(options.get("reassess", False)) is bool
            and type(options.get("evidence", "")) is str
        )
        for name in ("now", "cancelled"):
            if name in options:
                require(callable(options[name]))
        if "deadline" in options:
            require(
                type(options["deadline"]) in (int, float)
                and math.isfinite(options["deadline"])
            )
        for name in ("handles", "resolvers"):
            if name in options:
                require(
                    type(options[name]) is dict
                    and set(options[name]) <= {"source", "left", "right"}
                )
                options[name] = options[name].copy()
        for auth in options.get("resolvers", {}).values():
            require(compatible(auth))
        l = limits(
            ctx["limits"],
            {} if resource_limits is None else resource_limits,
            ctx["capacity"],
        )
        run = Run(ctx, l, options)
        try:
            return run.evaluate(request, text)
        except Failure as err:
            reason = dict(
                callback_failure="provider_failure",
                malformed_adapter_output="invalid_provider_response",
            ).get(err.reason, err.reason)
            stage, key = (
                (run.stage, run.key)
                if err.stage == "query"
                else (err.stage, err.location)
            )
            return ElapsedResult(
                dict(
                    outcome="diagnostic",
                    reason=reason,
                    stage=stage,
                    location=key,
                    work=run.counts(),
                )
            )

    def shift_elapsed(self, source, duration, *, policy=None, **options):
        return self.evaluate(
            dict(
                binding=BINDING,
                operation="shiftElapsed",
                input=dict(source=source, duration=duration),
                policy={} if policy is None else policy,
            ),
            **options,
        )

    def difference_elapsed(self, left, right, *, policy=None, **options):
        return self.evaluate(
            dict(
                binding=BINDING,
                operation="differenceElapsed",
                input=dict(left=left, right=right),
                policy={} if policy is None else policy,
            ),
            **options,
        )


def create_elapsed_context(
    *,
    mapping,
    pin=None,
    verify_mapping=None,
    authority=None,
    profile=None,
    policies=None,
    verify=None,
    trust_store=None,
    cache=False,
    available=True,
    configuration_limits=None,
    resource_limits=None,
    capacity=None,
):
    require(authority is None or compatible(authority))
    require(
        profile in (None, PROFILE)
        and (policies is None or valid("resolutionSettings", policies))
    )
    require(
        (verify is None or callable(verify))
        and type(cache) is bool
        and type(available) is bool
    )
    cap = limits(LIMITS, {} if capacity is None else capacity)
    l = limits(LIMITS, {} if resource_limits is None else resource_limits, cap)
    store = w.create_wtc_trust_store() if trust_store is None else trust_store
    require(type(store) is w.TrustStore)
    try:
        table = install(
            mapping,
            pin,
            verify_mapping,
            {} if configuration_limits is None else configuration_limits,
        )
    except Exception:
        raise TypeError("Invalid UTC mapping configuration") from None
    producer = w.Token()
    store.grant(producer)
    ctx = Context()
    _contexts[ctx] = dict(
        table=table,
        authority=authority,
        profile=profile,
        policies=deepcopy(policies or {}),
        verify=verify,
        cache=cache,
        limits=l,
        capacity=cap,
        producer=producer,
        trust=store,
        available=available,
    )
    return ctx


# Materialization shares elapsed handle identity, but never loads an authority table.
MATERIALIZATION_BINDING = "aeonic.operations.temporal.wtc-elapsed-materialization.v1"
MATERIALIZATION_PROFILE = "aeon.wtc.elapsed-materialization.v1"
MATERIALIZATION_CAPABILITY = "Aeonic.Operations.Temporal.WTC.ElapsedMaterialization"
MATERIALIZATION_LIMITS = MappingProxyType(
    load("materialization-resource-defaults")["operation"]
)
_MATERIAL_SCHEMA = load("materialization-contract.schema")
_material_contexts = WeakKeyDictionary()


def _spell_instant(pos, form, scale):
    def exact_only(ok):
        check(ok, "unrepresentable_result", "output", "result")

    clock, suffix = pos["utc"][:-1], "Z"
    if form == "local-wtc":
        clock = pos["local"]
        seconds = integer_value(pos["offsetSeconds"])
        exact_only(abs(seconds) <= 86340 and seconds % 60 == 0)
        h, m = divmod(abs(seconds) // 60, 60)
        suffix = ("-" if seconds < 0 else "+") + f"{h:02d}:{m:02d}"
    if pos["leap"] == "inserted":
        exact_only(clock.endswith(":59"))
        clock = clock[:-2] + "60"
    digits = "" if pos["fraction"] == "0" else pos["fraction"]
    width = len(digits) if scale == "minimal" else int(scale)
    exact_only(len(digits) <= width <= 9)
    return (
        clock
        + ("." + digits.ljust(width, "0") if width else "")
        + suffix
        + "&"
        + pos["zone"]
    )


class _MaterializationRun(Run):
    @staticmethod
    def admit_reply(value, limits, stage, location, bad, byte_limit):
        # Traverse the entire reply before interpreting it. Only the closed
        # Boolean verdict may reach the compact JSON encoder.
        try:
            civil._admit(value, dict(limits, logicalRequestBytes=byte_limit))
        except civil._Exceeded:
            fail("resource_limit", stage, location)
        except (ValueError, TypeError):
            fail(bad, stage, location)
        if (
            type(value) is not dict
            or list(value) != ["verified"]
            or type(value["verified"]) is not bool
        ):
            fail(bad, stage, location)
        return dict(verified=value["verified"])

    # The first pass runs after schema validation, before numeric budgets.
    def ordered(self, name, x):
        if not self.checking:
            super().ordered(name, x)

    def guard(self, n):
        if not self.checking:
            return super().guard(n)
        # Coordinate magnitude is bounded by its integer part and the
        # admitted coefficient length. Avoid converting unbounded integers.
        self.need(len(n["exponent"].lstrip("-")) <= 10, "invalid_operand")
        return n

    def amount(self, bundle):
        if not self.checking:
            return super().amount(bundle)
        n = bundle["number"]
        if n["category"] != "finiteNumber":
            self.need(
                (
                    n["exponent"] == "0"
                    if n["coefficient"] == "0"
                    else not n["coefficient"].endswith("0")
                ),
                "invalid_operand",
            )
        return n

    def stop(self, phase, stage=None):
        try:
            w.Invocation.stop(self, phase, stage)
        except Failure as err:
            if err.reason == "callback_failure":
                raise TypeError("Invalid materialization stop control") from None
            fail(err.reason, "execution", "root")

    def evaluate(self, request, text):
        self.stop("entry")
        try:
            if text:
                request = civil._decode(request, self.lim["rawInputBytes"])
            civil._admit(request, self.lim)
            r = request  # Snapshot only the bounded, schema-validated record below.
        except civil._Exceeded:
            self.need(False)
        except (ValueError, TypeError, RecursionError):
            self.need(False, "invalid_request")
        self.stage = "shape"
        bad = "invalid_request"
        self.need(
            type(r) is dict
            and set(r) == {"binding", "operation", "input", "policy"}
            and all(type(r[k]) is str and r[k] for k in ("binding", "operation")),
            bad,
        )
        self.need(r["binding"] == MATERIALIZATION_BINDING, "unsupported_binding")
        self.need(r["operation"] == "materializeElapsed", "unsupported_operation")
        self.need(self.settings["available"], "unsupported_capability")
        self.need(type(r["input"]) is dict and set(r["input"]) == {"instant"}, bad)

        self.stage = self.key = "policy"
        p = r["policy"]
        self.need(type(p) is dict, "invalid_policy")
        profile = p.get("profile", self.settings["profile"])
        self.need(type(profile) is str and profile, "invalid_policy")
        self.need(profile == MATERIALIZATION_PROFILE, "unsupported_profile")
        self.need(
            validate(
                _MATERIAL_SCHEMA["$defs"]["request"]["properties"]["policy"],
                p,
                _MATERIAL_SCHEMA,
            ),
            "invalid_policy",
        )
        form, scale = p["form"], p["fractionScale"]

        self.stage, self.key = "operand", "instant"
        x = r["input"]["instant"]
        self.need(valid("instantRecord", x), "invalid_operand")
        x = deepcopy(x)
        bad = "invalid_operand"
        positions = [
            x[k]
            for k in ("original", "previousMapping", "previousTimezone", "current")
            if x[k]
        ]
        for prior, key in (
            (x["previousMapping"], "mappingAuthority"),
            (x["previousTimezone"], "timezoneAuthority"),
        ):
            if prior:
                self.need(prior[key] != x["current"][key], bad)
            else:
                self.need(all(pos[key] == x["current"][key] for pos in positions), bad)
        lim = self.lim
        size = lim["logicalRequestBytes"]
        self.lim = dict(lim, assessmentBytes=size, fractionDigits=size)
        self.checking = True
        self.need(self.inspect(x, {}), bad)
        claim = parse_claim(x["assessment"]["claim"]["text"])
        # Check the original lookup even if a gap or conflict selected
        # another reading. A Z claim already specifies a UTC clock.
        assessment = x["assessment"]
        self.need(w.covers(assessment["authority"], claim["position"]), bad)
        resolution = x["resolution"]
        if claim["anchor"] == "Z":
            self.need(
                resolution["gap"] == BASE["gap"]
                and resolution["conflictAuthority"] == BASE["conflictAuthority"]
                and resolution["disambiguation"]
                in (
                    BASE["disambiguation"],
                    x["assessment"]["effectivePolicies"]["disambiguation"],
                ),
                bad,
            )
        if not claim["anchor"] or claim["anchor"] == "-00:00":
            self.need(resolution["conflictAuthority"] == BASE["conflictAuthority"], bad)

        # M(D) gives one offset per UTC day. Only compare retained
        # coordinates, without looking up any actual leap events.
        # A mapped origin uses its local wall reading. Intrinsic choices,
        # reassessments and shift projections use the UTC base second.
        mapped_origin = (
            claim["anchor"] != "Z"
            and (assessment["selected"] or {}).get("origin") != "intrinsic"
            and not (
                assessment["offsetAgreement"] == "nonmatching"
                and resolution["conflictAuthority"] == "temporal"
            )
        )
        facts = []
        for index, pos in enumerate(positions):
            at = coordinate(pos["utc"])
            seconds = (at - _EPOCH) // NS
            day = seconds // 86400
            delta = parts(pos["tai"])[0] - int(pos["leap"] == "inserted") - seconds
            can_be_origin = index != len(positions) - 1 or not (
                x["lastShift"]
                or x["utcMappingReassessment"]
                or x["timezoneReassessment"]
            )
            query = (
                coordinate(pos["local"])
                if mapped_origin and can_be_origin and pos == x["original"]
                else at
            )
            self.need(
                w.covers(pos["timezoneAuthority"], query)
                and at >= coordinate("1972-01-01T00:00:00")
                and -2147483648 <= delta <= 2147483647
                and day * 86400 + delta > 0,
                bad,
            )
            if pos["leap"] == "inserted":
                self.need(delta < 2147483647, bad)
            if not x["lastShift"]:
                self.need(pos["tai"] == x["original"]["tai"], bad)
            facts.append((pos, day, delta))

        def correction_after(pos):
            # Insertion requires +1. Ordinary 23:59:59 excludes -1.
            return (
                2
                if pos["leap"] == "inserted"
                else int(pos["utc"].endswith("23:59:59Z"))
            )

        for pos, day, delta in facts:
            for other, following, later in facts:
                if (
                    day <= following
                    and pos["mappingAuthority"] == other["mappingAuthority"]
                ):
                    span = following - day
                    correction = correction_after(pos) if span else 0
                    self.need(correction - span <= later - delta <= span, bad)
                if (
                    pos["utc"] == other["utc"]
                    and pos["timezoneAuthority"] == other["timezoneAuthority"]
                ):
                    self.need(pos["offsetSeconds"] == other["offsetSeconds"], bad)
        # The later replacement must consume a projection, even if its
        # input looks identical to the original local mapping.
        pm, pt, current = x["previousMapping"], x["previousTimezone"], x["current"]
        if pm or pt:
            joint = pm == pt
            zone = current["timezoneAuthority"]
            mapping = current["mappingAuthority"]
            # A timezone-only replacement preserves the UTC coordinate.
            timezone_last = (
                pt
                and pt["mappingAuthority"] == mapping
                and (not pm or w.covers(pt["timezoneAuthority"], coordinate(pt["utc"])))
                and w.covers(zone, coordinate(pt["utc"]))
            )

            # Bound UTC midnights using the maximum one-second daily
            # change from each retained offset under the new mapping.
            def possible_projection():
                second = parts(pm["tai"])[0]
                coverage = zone["coverage"]
                start = (w.date_point(coverage["from"]) - _EPOCH) // DAY
                end = (w.date_point(coverage["untilExclusive"]) - _EPOCH) // DAY
                return all(
                    start * 86400
                    + delta
                    - abs(start - day)
                    + (correction_after(pos) if start > day else 0)
                    <= second
                    < end * 86400 + delta + abs(end - day)
                    for pos, day, delta in facts
                    if pos["mappingAuthority"] == mapping
                )

            mapping_last = (
                pm
                and (joint or pm["timezoneAuthority"] == zone)
                and (
                    not pt
                    or joint
                    or w.covers(pm["timezoneAuthority"], coordinate(pm["utc"]))
                )
                and possible_projection()
            )
            self.need(timezone_last or mapping_last, bad)
        self.checking = False
        self.lim = lim
        self.ordered("instantRecord", x)
        self.stage = "trust"
        store = self.settings["trust"]
        handles = self.options.get("handles", {})
        producer = self.settings["producer"]
        handle = None
        if "instant" in handles:
            handle = handles["instant"]
            state = w.registry_get(_handles, handle)
            self.need(
                state and store.recognizes(state["producer"]) and state["record"] == x,
                "untrusted_provenance",
            )
            producer = state["producer"]
        else:
            self.verify(x)
        current = x["current"]
        pair = {k: current[k] for k in ("mappingAuthority", "timezoneAuthority")}
        self.need(pair in self.settings["allow"], "assessment_context_mismatch")

        self.stage, self.key = "output", "result"
        literal = dict(datatype="wtc", text=_spell_instant(current, form, scale))
        self.need(len(literal["text"]) <= self.lim["literalCharacters"])
        result = dict(
            outcome="value",
            operation="materializeElapsed",
            value=dict(literal=literal, instant=x),
            metadata=dict(
                profile=profile,
                form=form,
                fractionScale=scale,
                evaluation="exact-for-operands",
            ),
            work=self.counts(),
        )
        cap = self.lim["resultBytes"]
        bounded_bytes(
            result,
            min(cap, self.lim["rawOutputBytes"]) if text else cap,
            "output",
            "result",
        )
        self.stop("beforePublish")
        check(store.recognizes(producer), "untrusted_provenance", "trust", "instant")
        if handle is None:
            handle = w.seal(_handles, dict(record=deepcopy(x), producer=producer))
        return ElapsedResult(result, handle)


class ElapsedMaterializationContext:
    __slots__ = ("__weakref__",)
    execution = "sync"
    controls = ("cancelled", "deadline")

    def evaluate(self, request, *, text=False, resource_limits=None, **options):
        ctx = _material_contexts[self]
        require(
            type(text) is bool
            and set(options) <= {"handles", "evidence", "cancelled", "now", "deadline"}
        )
        handles = options.get("handles", {})
        require(type(handles) is dict and set(handles) <= {"instant"})
        options["handles"] = handles.copy()
        require(type(options.get("evidence", "")) is str)
        for k in ("cancelled", "now"):
            if k in options:
                require(callable(options[k]))
        if "deadline" in options:
            n = options["deadline"]
            require(type(n) in (int, float) and -math.inf < n < math.inf)
        lim = limits(
            ctx["limits"],
            {} if resource_limits is None else resource_limits,
            ctx["capacity"],
        )
        run = _MaterializationRun(ctx, lim, options)
        try:
            return run.evaluate(request, text)
        except Failure as err:
            return ElapsedResult(
                dict(
                    outcome="diagnostic",
                    reason=err.reason,
                    stage=err.stage,
                    location=err.location,
                    work=run.counts(),
                )
            )

    def materialize_elapsed(self, instant, *, policy=None, **options):
        return self.evaluate(
            dict(
                binding=MATERIALIZATION_BINDING,
                operation="materializeElapsed",
                input=dict(instant=instant),
                policy={} if policy is None else policy,
            ),
            **options,
        )


def create_elapsed_materialization_context(
    *,
    allow,
    profile=None,
    verify=None,
    trust_store=None,
    available=True,
    capacity=None,
    resource_limits=None,
):
    require(profile is None or type(profile) is str and profile)
    require((verify is None or callable(verify)) and type(available) is bool)
    store = w.create_wtc_trust_store() if trust_store is None else trust_store
    require(type(store) is w.TrustStore and type(allow) is list)
    try:
        civil._admit(allow, MATERIALIZATION_LIMITS)
    except (ValueError, TypeError, civil._Exceeded):
        raise TypeError("Invalid materialization allowlist") from None
    require(
        all(
            validate(_MATERIAL_SCHEMA["$defs"]["authorityPair"], pair, _MATERIAL_SCHEMA)
            and w.valid_pin(pair["timezoneAuthority"])
            for pair in allow
        )
    )
    cap = limits(MATERIALIZATION_LIMITS, {} if capacity is None else capacity)
    base = limits(
        MATERIALIZATION_LIMITS, {} if resource_limits is None else resource_limits, cap
    )
    producer = w.Token()
    store.grant(producer)
    ctx = ElapsedMaterializationContext()
    _material_contexts[ctx] = dict(
        allow=deepcopy(allow),
        profile=profile,
        verify=verify,
        trust=store,
        available=available,
        producer=producer,
        limits=base,
        capacity=cap,
        cache=False,
        table=(None,) * 4,
    )
    return ctx
