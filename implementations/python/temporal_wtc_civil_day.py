"""Experimental named-zone Gregorian calendar-day shifting for WTC claims."""

from temporal_civil_datetime import (
    TEMPORAL_CIVIL_DATETIME_LIMITS,
    TEMPORAL_CIVIL_DATETIME_PROFILE,
    evaluate_civil_datetime,
)
from temporal_wtc import is_named_zone_context, parse_claim


def shift_wtc_civil_day(claim, count):
    """Return a separate WTC claim after a civil-day shift without resolving it."""
    original = None

    def reject(diagnostic):
        return dict(outcome="diagnostic", diagnostic=diagnostic, claim=original, derivedClaim=None)

    if (type(claim) is not dict or len(claim) != 2
            or any(type(key) is not str for key in claim) or claim.keys() != {"datatype", "text"}
            or type(claim["datatype"]) is not str or claim["datatype"] != "wtc"
            or type(claim["text"]) is not str):
        return reject("invalid_operand")
    original = claim.copy()
    source = original["text"]
    if len(source) > TEMPORAL_CIVIL_DATETIME_LIMITS["maxRequestBytes"]:
        return reject("resource_limit")
    if type(count) is not str:
        return reject("invalid_policy")
    try:
        parsed = parse_claim(source, distinguish_reduced_fields=True)
    except ValueError as error:
        return reject(str(error))
    if parsed.anchor == "Z":
        return reject("unsupported_temporal_anchor")
    if not is_named_zone_context(parsed.zone):
        return reject("unsupported_temporal_context")

    reading = source.split("&", 1)[0]
    civil = reading[:-len(parsed.anchor)] if parsed.anchor else reading
    shifted = evaluate_civil_datetime({"operation": "shift", "input": {
        "context": {"profile": TEMPORAL_CIVIL_DATETIME_PROFILE},
        "value": {"temporal": {"category": "civilDateTime", "value": civil}},
        "policy": {"unit": "day", "count": count},
    }})
    if shifted["outcome"] != "value":
        reason = shifted["reason"]
        return reject("target_year_out_of_range" if reason == "unrepresentable_result" else reason)

    if count == "0":
        derived = source
        offset_disposition = "preserved"
    else:
        point, = shifted["value"]["temporal"]["pieces"]
        date = point["at"][:10]
        # The civil engine normalizes coordinates. Preserve the source clock's
        # exact spelling, including a fractional zero or trailing zeroes.
        clock = civil[10:]
        if parsed.anchor == "-00:00":
            offset = "-00:00"
            offset_disposition = "unknownPreserved"
        else:
            offset = ""
            offset_disposition = "knownOffsetOmitted" if parsed.anchor else "absent"
        derived = f"{date}{clock}{offset}&{parsed.zone}"
    return dict(outcome="derived", operation="shiftCivilDay", count=count, claim=original,
                derivedClaim={"datatype": "wtc", "text": derived}, offsetDisposition=offset_disposition)
