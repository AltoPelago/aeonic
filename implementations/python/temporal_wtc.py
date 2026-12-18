"""Draft WTC resolution over explicitly supplied timezone data (Python 3.9+)."""
from bisect import bisect_left, bisect_right
from copy import deepcopy
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta, timezone, tzinfo
from io import BytesIO
import re
from struct import unpack_from
from typing import Callable, Optional, Union
from zoneinfo import ZoneInfo

PROFILE = "aeon.wtc.zone-resolution.v1"
CLAIM = re.compile(
    r"([0-9]{4}-[0-9]{2}-[0-9]{2})T([0-9]{2})(?::([0-9]{2}))?"
    r"(?::([0-9]{2})(?:\.([0-9]+))?)?(Z|[+-][0-9]{2}:[0-9]{2})?(?:&([^\s&]+))?"
)
REDUCED_DATE = re.compile(r"([0-9]{4}-(?:[0-9]{2})?)T")
HOUR_TICK_COLON = re.compile(r"^([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}):(?=Z|[+-][0-9]{2}:[0-9]{2}|&|$)")
CONTEXT = re.compile(r"[A-Za-z0-9_+.-]+(?:/[A-Za-z0-9_+.-]+)*")
NON_ZONE_CONTEXTS = frozenset(("local", "UTC", "TAI", "UT1", "TT", "GPS"))
GEO_COMPONENT = r"[+-]?[0-9]+(?:\.[0-9]+)?"
GEOGRAPHIC = re.compile(rf"{GEO_COMPONENT}/{GEO_COMPONENT}(?:/{GEO_COMPONENT})?")
CONFLICTS = frozenset(("reject", "temporal", "reference", "preserve"))
OVERLAPS = frozenset(("reject", "earlier", "later", "preserve"))
GAPS = frozenset(("reject", "null", "previousValid", "nextValid", "preserveClaim"))
EXPORTS = frozenset(("preserve", "drop-offset", "drop-zone", "drop-provenance", "resolved-wtc"))
EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)
SECOND = timedelta(seconds=1)


@dataclass(frozen=True)
class AuthorityPin:
    id: str
    release: str
    sha256: str

    def as_dict(self):
        return {"id": self.id, "release": self.release, "sha256": self.sha256}


@dataclass(frozen=True)
class Zone:
    rules: tzinfo
    alias_target: Optional[str] = None
    evidence_from: Optional[datetime] = None
    evidence_until: Optional[datetime] = None

    transition_epochs: tuple[int, ...] = ()

    @classmethod
    def from_tzif(cls, data, key=None, alias_target=None):
        rules = ZoneInfo.from_file(BytesIO(data), key=key)
        header, width = 0, 4
        if data[4:5] != b"\x00":
            utc, standard, leap, transitions, types, chars = unpack_from(">6I", data, 20)
            header = 44 + 5 * transitions + 6 * types + chars + 8 * leap + standard + utc
            width = 8
        count, = unpack_from(">I", data, header + 32)
        code = "q" if width == 8 else "i"
        epochs = unpack_from(f">{count}{code}", data, header + 44)
        return cls(rules, alias_target, transition_epochs=epochs)

    def has_evidence(self, reading, *, fraction="", for_civil=False):
        def nanos(stamp):
            delta = stamp - EPOCH
            return (delta // SECOND) * 1_000_000_000 + delta.microseconds * 1000

        coordinate = nanos(reading.replace(tzinfo=timezone.utc)) + int(fraction.ljust(9, "0"))
        margin = 86_400_000_000_000 if for_civil else 0
        return ((self.evidence_from is None or coordinate - margin >= nanos(self.evidence_from))
                and (self.evidence_until is None or coordinate + margin < nanos(self.evidence_until)))


@dataclass(frozen=True)
class Authority:
    pin: AuthorityPin
    from_date: date
    until_exclusive: Optional[date]
    lookup: Callable[[str], Optional[Zone]]

    def covers(self, reading):
        return self.from_date <= reading.date() and (
            self.until_exclusive is None or reading.date() < self.until_exclusive)

    def coverage(self):
        return {"from": self.from_date.isoformat(),
                "untilExclusive": self.until_exclusive.isoformat() if self.until_exclusive else None}


@dataclass(frozen=True)
class Policies:
    conflict: str = "reject"
    overlap: str = "preserve"
    gap: str = "preserveClaim"
    clock: str = "directUTC"
    target_digits: Optional[int] = None


@dataclass(frozen=True)
class Claim:
    source: str
    civil: datetime
    fraction: str
    anchor: Optional[str]
    zone: str
    leap: bool = False

    def intrinsic(self):
        if self.anchor in (None, "-00:00"):
            return None
        offset = 0 if self.anchor == "Z" else offset_seconds(self.anchor)
        return self.civil.replace(tzinfo=timezone.utc) - timedelta(seconds=offset)


@dataclass(frozen=True)
class Gap:
    transition: datetime
    zone: Zone
    previous_civil: Optional[datetime] = None
    next_civil: Optional[datetime] = None


@dataclass(frozen=True)
class Resolution:
    _outcome: dict
    _claim: Optional[Claim] = None
    _pin: Optional[AuthorityPin] = None
    _gap: Optional[Gap] = None
    _overlap: str = "preserve"

    def as_dict(self):
        return deepcopy(self._outcome)


def offset_seconds(text):
    hour, minute = int(text[1:3]), int(text[4:6])
    if hour > 23 or minute > 59:
        raise ValueError("malformed_wtc")
    return (-1 if text.startswith("-") else 1) * (hour * 3600 + minute * 60)


def validate_reduced_fields(source, leap_allowed):
    reduced_date = REDUCED_DATE.match(source)
    probe = source
    if reduced_date:
        prefix = reduced_date[1]
        probe = prefix + ("01-01" if len(prefix) == 5 else "-01") + source[len(prefix):]
    match = CLAIM.fullmatch(HOUR_TICK_COLON.sub(r"\1", probe, count=1))
    if match is None:
        return
    day, hour, minute, second, fraction, anchor, name = match.groups()
    if not reduced_date and minute is not None and second is not None:
        return
    # Validate supplied fields in the same grammar. These placeholders are
    # diagnostic-only and never become an authored or derived coordinate.
    completed = f"{day}T{hour}:{minute or '00'}:{second or '00'}"
    if fraction:
        completed += "." + fraction
    completed += anchor or ""
    if name:
        completed += "&" + name
    parse_claim(completed, leap_allowed=leap_allowed)
    raise ValueError("incomplete_civil_fields")


def parse_claim(source, *, leap_allowed=False, distinguish_reduced_fields=False):
    match = CLAIM.fullmatch(source) if isinstance(source, str) else None
    if (distinguish_reduced_fields and isinstance(source, str)
            and (match is None or match[3] is None or match[4] is None)):
        validate_reduced_fields(source, leap_allowed)
    if not match:
        raise ValueError("malformed_wtc")
    day, hour, minute, second, fraction, anchor, name = match.groups()
    if name is None:
        if not leap_allowed:
            raise ValueError("malformed_wtc")
    elif not CONTEXT.fullmatch(name) or (name.lower() == "local" and name != "local"):
        raise ValueError("malformed_wtc")
    if minute is None or second is None:
        raise ValueError("incomplete_civil_fields")
    second = int(second)
    if second > 60:
        raise ValueError("malformed_wtc")
    if second == 60 and not leap_allowed:
        raise ValueError("unsupported_second")
    fraction = fraction or ""
    if len(fraction) > 9:
        raise ValueError("unsupported_fraction_precision")
    if anchor not in (None, "Z"):
        offset_seconds(anchor)
    try:
        civil = datetime.fromisoformat(day).replace(hour=int(hour), minute=int(minute), second=min(second, 59))
    except ValueError:
        raise ValueError("malformed_wtc") from None
    return Claim(source, civil, fraction, anchor, name or "", second == 60)


def is_named_zone_context(context):
    """Classify a parsed context before any authority lookup."""
    return bool(context) and (context not in NON_ZONE_CONTEXTS
                              and not context.startswith("+/")
                              and GEOGRAPHIC.fullmatch(context) is None)


def offset_text(delta):
    seconds = delta // SECOND
    hours, residual = divmod(abs(seconds), 3600)
    minutes, tail = divmod(residual, 60)
    sign = "-" if seconds < 0 else "+"
    suffix = f":{tail:02d}" if tail else ""
    return f"{sign}{hours:02d}:{minutes:02d}{suffix}"


def civil_text(value, fraction):
    suffix = "." + fraction if fraction else ""
    return value.replace(tzinfo=None).isoformat(timespec="seconds") + suffix


def instant_text(value, fraction):
    return civil_text(value.astimezone(timezone.utc), fraction) + "Z"


def candidate(instant, fraction, offset):
    return {"instant": instant_text(instant, fraction), "offset": offset_text(offset)}


def projection(instant, claim, zone):
    local = instant.astimezone(zone.rules)
    return {"local": civil_text(local, claim.fraction), "offset": offset_text(local.utcoffset()),
            "zone": claim.zone}


def projection_fields(instant, claim, zone):
    try:
        return {"projection": projection(instant, claim, zone)}
    except OverflowError:
        # A target civil reading can exceed datetime's bounds even when the
        # selected UTC coordinate and the authority are valid.
        return {"projection": None, "diagnostic": "target_year_out_of_range", "diagnosticScope": "projection"}


def gap_coordinates(local, zone):
    # Intervals on the same civil axis can overlap after adjacent transitions.
    # At a proved gap, the closest interval end and start bound the hole.
    center = (local - EPOCH) // SECOND
    lower = bisect_left(zone.transition_epochs, center - 86400)
    upper = bisect_right(zone.transition_epochs, center + 86400)
    previous = following = None
    for epoch in zone.transition_epochs[lower:upper]:
        try:
            instant = EPOCH + timedelta(seconds=epoch)
            end = instant - SECOND
            end = end.astimezone(zone.rules).replace(tzinfo=timezone.utc)
            start = instant.astimezone(zone.rules).replace(tzinfo=timezone.utc)
        except OverflowError:
            continue
        if end < local and (previous is None or end > previous):
            previous = end
        if start > local and (following is None or start < following):
            following = start
    return previous, following


def map_civil(claim, zone):
    """Two fold interpretations, checked by round-tripping their UTC instants."""
    offsets = [claim.civil.replace(tzinfo=zone.rules, fold=fold).utcoffset() for fold in (0, 1)]
    options = set()
    found = []
    local = claim.civil.replace(tzinfo=timezone.utc)
    for offset in sorted(set(offsets), reverse=True):
        try:
            instant = local - offset
        except OverflowError:
            # Fold offsets are equal for an ordinary reading and descend
            # across an overlap. An upward change instead brackets a gap.
            if offsets[0] >= offsets[1]:
                found.append((offset, None))
            continue
        options.add(instant)
        try:
            reading = instant.astimezone(zone.rules)
        except OverflowError:
            continue
        if reading.replace(tzinfo=None) == claim.civil:
            found.append((offset, instant))
    if found or len(options) != 2:
        return found, None

    before, after = sorted(options)
    try:
        old_offset = before.astimezone(zone.rules).utcoffset()
        new_offset = after.astimezone(zone.rules).utcoffset()
    except OverflowError:
        return found, None
    if old_offset >= new_offset:
        return found, None
    while after - before > SECOND:
        middle = before + ((after - before) // SECOND // 2) * SECOND
        if middle.astimezone(zone.rules).utcoffset() == old_offset:
            before = middle
        else:
            after = middle
    previous, following = gap_coordinates(local, zone)
    # Providers without an explicit index still support ordinary isolated
    # ZoneInfo gaps. If the bracket observes another offset, do not guess.
    try:
        pre = (after - SECOND).astimezone(zone.rules)
        post = after.astimezone(zone.rules)
    except OverflowError:
        return found, Gap(after, zone, previous, following)
    if pre.utcoffset() == old_offset and post.utcoffset() == new_offset:
        previous = previous or pre.replace(tzinfo=timezone.utc)
        following = following or post.replace(tzinfo=timezone.utc)
    return found, Gap(after, zone, previous, following)


def rejected(source, diagnostic):
    return Resolution(dict(claim=source, profile=PROFILE, profileStatus="rejected", authorityAssessment="unresolved",
                           zoneMapping=None, offsetAgreement=None, disposition="rejected", selected=None,
                           diagnostic=diagnostic))


def observe_gp(source):
    """Observe the preservation default without selecting a named-zone operation."""
    claim = parse_claim(source)
    agreement = "unknown" if claim.anchor == "-00:00" else "absent" if claim.anchor is None else None
    return dict(claim=source, profile="aeon.gp.temporal.v1", profileStatus="admitted",
                authorityAssessment="unresolved", zoneMapping={"cardinality": "unresolved", "candidates": []},
                offsetAgreement=agreement, disposition="unresolved", selected=None)


def resolve_wtc(source, authority=None, policies=Policies()):
    if policies.conflict not in CONFLICTS or policies.overlap not in OVERLAPS or policies.gap not in GAPS:
        return rejected(source, "unsupported_policy")
    try:
        claim = parse_claim(source)
        if claim.anchor == "Z" and policies.clock != "directUTC":
            return rejected(source, "unsupported_clock_realization")
        try:
            intrinsic = claim.intrinsic()
        except OverflowError:
            intrinsic = None
        return assess(claim, intrinsic, authority, policies)
    except ValueError as error:
        return rejected(source, str(error))


def assess(claim, intrinsic, authority, policies):
    is_utc = claim.anchor == "Z"
    agreement = {"Z": "notApplicable", None: "absent", "-00:00": "unknown"}.get(claim.anchor)
    report = dict(claim=claim.source, profile=PROFILE, profileStatus="admitted", authorityAssessment="unresolved",
                  zoneMapping=None if is_utc else {"cardinality": "unresolved", "candidates": []},
                  offsetAgreement=agreement, disposition="unresolved", selected=None, projection=None, diagnostic=None,
                  intrinsicInstant=None if intrinsic is None else instant_text(intrinsic, claim.fraction))

    has_offset = claim.anchor not in (None, "Z", "-00:00")
    overflow = has_offset and intrinsic is None
    if overflow:
        report.update(disposition="rejected", diagnostic="target_year_out_of_range")

    def unresolved(diagnostic):
        return Resolution(report if overflow else dict(report, diagnostic=diagnostic), claim)

    if not is_named_zone_context(claim.zone):
        return unresolved("context_not_named_zone")
    if authority is None:
        return unresolved("authority_unavailable")
    if not authority.covers(intrinsic if is_utc else claim.civil):
        return unresolved("authority_outside_coverage")
    zone = authority.lookup(claim.zone)
    if zone is None:
        return unresolved("zone_unavailable")
    if not zone.has_evidence(intrinsic if is_utc else claim.civil, fraction=claim.fraction, for_civil=not is_utc):
        return unresolved("authority_outside_coverage")
    report.update(authority=authority.pin.as_dict(), authorityAssessment="confirmed", authoredZone=claim.zone,
                  authorityCoverage=authority.coverage())
    if zone.alias_target is not None:
        report["canonicalZone"] = zone.alias_target

    if is_utc:
        report.update(disposition="selected", selected=dict(candidate(intrinsic, claim.fraction, timedelta(0)), origin="intrinsic"),
                      **projection_fields(intrinsic, claim, zone))
        return Resolution(report, claim, authority.pin)

    matches, gap = map_civil(claim, zone)
    count = len(matches)
    if count == 0 and gap is None:
        report.update(authorityAssessment="unresolved")
        return unresolved("authority_outside_coverage")
    candidates = [candidate(instant, claim.fraction, offset) for offset, instant in matches if instant is not None]
    omitted = count - len(candidates)
    report["zoneMapping"] = {"cardinality": "zero" if count == 0 else "one" if count == 1 else "many",
                             "candidates": candidates}
    if omitted:
        report["zoneMapping"]["omittedOutOfRange"] = omitted
        report["diagnostic"] = "target_year_out_of_range"
    if has_offset:
        numeric_offset = timedelta(seconds=offset_seconds(claim.anchor))
        match = next((pair for pair in matches if pair[0] == numeric_offset), None)
        report["offsetAgreement"] = "matching" if match else "nonmatching"
        if overflow:
            if not match:
                report["authorityAssessment"] = "contradicted"
            return Resolution(report, claim, authority.pin)
        if match:
            selected = dict(candidate(match[1], claim.fraction, match[0]), origin="zoneCandidate")
            return Resolution(dict(report, disposition="selected", selected=selected), claim, authority.pin)
        decision = policies.conflict
        report.update(authorityAssessment="contradicted", effectiveConflictAuthority=decision)
        if decision == "reject":
            return Resolution(dict(report, disposition="rejected", diagnostic=report["diagnostic"] or "offset_zone_conflict"), claim, authority.pin, gap)
        if decision == "preserve":
            return Resolution(dict(report, disposition="preserved"), claim, authority.pin, gap)
        if decision == "temporal":
            report.update(disposition="selected",
                          selected=dict(candidate(intrinsic, claim.fraction, numeric_offset), origin="intrinsic"))
            if authority.covers(intrinsic):
                if zone.has_evidence(intrinsic, fraction=claim.fraction):
                    report.update(projection_fields(intrinsic, claim, zone))
                else:
                    report.update(diagnostic="authority_outside_coverage", diagnosticScope="projection")
            return Resolution(report, claim, authority.pin, gap)
        report["intrinsicDisposition"] = "disregardedByReference"

    if gap is not None:
        report["effectiveGapPolicy"] = policies.gap
        prior = Resolution(report, claim, authority.pin, gap, policies.overlap)
        if policies.gap in ("previousValid", "nextValid") and policies.target_digits is None:
            return replace(prior, _outcome=dict(report, disposition="rejected", diagnostic="target_precision_required"))
        result = materialize_gap(prior, policies.gap, policies.target_digits, authority)
        return replace(prior, _outcome=dict(report, **result))

    if count > 1:
        report["effectiveDisambiguation"] = policies.overlap
        if policies.overlap in ("reject", "preserve"):
            return Resolution(dict(report, disposition="rejected" if policies.overlap == "reject" else "preserved"),
                              claim, authority.pin)
    offset, selected_instant = matches[-1] if policies.overlap == "later" else matches[0]
    if selected_instant is None:
        return Resolution(dict(report, disposition="rejected", diagnostic="target_year_out_of_range"),
                          claim, authority.pin)
    chosen = dict(candidate(selected_instant, claim.fraction, offset), origin="zoneCandidate")
    if intrinsic is not None:
        return Resolution(dict(report, disposition="transformed", selected=chosen,
                               transformation="replaceIntrinsicInstant"), claim, authority.pin)
    return Resolution(dict(report, disposition="selected", selected=chosen), claim, authority.pin)


def assess_leap_fixture(source, fixture):
    """Stage a leap-aware source assessment using the bounded fixture authority."""
    claim = parse_claim(source, leap_allowed=True)
    intrinsic = claim.intrinsic()
    if not claim.leap or intrinsic is None:
        raise ValueError("Expected a fully anchored leap claim")
    boundary = (intrinsic + SECOND - EPOCH) // SECOND
    confirmed = str(boundary) in fixture["positiveTransitionEpochSeconds"]
    day = intrinsic.date().isoformat()
    covered = fixture["effectiveInterval"]["from"] <= day <= fixture["coverageThrough"]
    return dict(claim=source, authority=fixture["id"] + "@" + fixture["version"],
                authorityAssessment="confirmed" if confirmed else "contradicted" if covered else "unresolved",
                zoneMapping={"cardinality": "one" if confirmed else "zero" if covered else "unresolved",
                             "candidates": [{"instant": instant_text(intrinsic + SECOND, claim.fraction),
                                             "coordinate": "utcLeap"}] if confirmed else []})


def materialize_gap(prior: Union[Resolution, dict], policy, digits, authority):
    report = prior._outcome if isinstance(prior, Resolution) else prior
    source = report["claim"]
    def refuse(diagnostic):
        return dict(claim=source, disposition="rejected", diagnostic=diagnostic, value=None)

    if policy not in GAPS:
        return refuse("unsupported_policy")
    if (not isinstance(prior, Resolution) or prior._gap is None or
            (report["authorityAssessment"] != "confirmed" and report.get("intrinsicDisposition") != "disregardedByReference")):
        return refuse("confirmed_zone_gap_required")
    if authority is None or prior._pin != authority.pin:
        return refuse("authority_mismatch")

    if report["authorityCoverage"] != authority.coverage():
        return refuse("assessment_context_mismatch")
    bound = dict(claim=source, authority=prior._pin.as_dict(), effectiveGapPolicy=policy,
                 authorityCoverage=report["authorityCoverage"].copy())
    if report.get("intrinsicDisposition") == "disregardedByReference":
        bound.update(effectiveConflictAuthority=report["effectiveConflictAuthority"],
                     intrinsicDisposition=report["intrinsicDisposition"],
                     intrinsicInstant=report["intrinsicInstant"])
    if policy == "preserveClaim":
        return dict(bound, disposition="preserved", value=source)
    if policy == "null":
        return dict(bound, disposition="null", diagnostic="zone_gap", nullDatatype="datetime")
    if policy == "reject":
        return dict(bound, disposition="rejected", diagnostic="zone_gap")
    def refuse_bound(diagnostic):
        return dict(bound, **refuse(diagnostic))

    if type(digits) is not int or not 0 <= digits <= 9:
        return refuse_bound("unsupported_fraction_precision")
    earlier = policy == "previousValid"
    coordinate = prior._gap.previous_civil if earlier else prior._gap.next_civil
    if coordinate is None:
        return refuse_bound("authority_outside_coverage")
    civil = coordinate.replace(tzinfo=None)
    fraction = ("9" if earlier else "0") * digits
    if not prior._gap.zone.has_evidence(civil, fraction=fraction, for_civil=True):
        return refuse_bound("authority_outside_coverage")
    boundary = Claim(source, civil, fraction, None, prior._claim.zone)
    matches, _ = map_civil(boundary, prior._gap.zone)
    if len(matches) > 1 and prior._overlap in ("preserve", "reject"):
        return refuse_bound("ambiguous_gap_boundary")
    if not matches:
        return refuse_bound("authority_outside_coverage")
    boundary_offset, boundary_instant = matches[-1] if prior._overlap == "later" else matches[0]
    if boundary_instant is None:
        return refuse_bound("target_year_out_of_range")
    offset = offset_text(boundary_offset)
    if len(offset) != 6:
        return refuse_bound("target_offset_precision_loss")
    if len(matches) > 1:
        bound["effectiveDisambiguation"] = prior._overlap
    value = civil_text(civil, fraction) + offset + "&" + prior._claim.zone
    return dict(bound, disposition="transformed", value=value, effectivePolicy=policy,
                losses=["civilCoordinate"], resultAuthority=prior._pin.release, targetFractionDigits=digits)


def export_wtc(resolution, target, *, allow_lossy=False, maximum_digits=None):
    report, claim = resolution._outcome, resolution._claim
    source = report["claim"]
    def refuse(diagnostic):
        return dict(claim=source, disposition="rejected", diagnostic=diagnostic, value=None)

    if target not in EXPORTS:
        return refuse("unsupported_policy")
    if claim is None or resolution._pin is None:
        return refuse("unresolved_export")
    if maximum_digits is not None and (type(maximum_digits) is not int or not 0 <= maximum_digits <= 9):
        return refuse("unsupported_fraction_precision")

    value = source
    losses = []
    if target == "drop-offset" and claim.anchor is not None:
        text, _, zone = source.partition("&")
        value = text[:-len(claim.anchor)] + "&" + zone
        losses = ["authoredOffset"]
    elif target == "drop-zone":
        value = source.partition("&")[0]
        losses = ["authoredZone"]
    elif target == "drop-provenance":
        losses = ["authorityProvenance"]
    if losses and not allow_lossy:
        return refuse("loss_not_authorized")
    if target == "resolved-wtc":
        if resolution._gap is not None and report["disposition"] == "transformed" and report.get("value"):
            value = report["value"]
            losses = list(report["losses"])
        else:
            selected = report["selected"]
            projected = report["projection"]
            needs_projection = claim.anchor == "Z" or report.get("effectiveConflictAuthority") == "temporal"
            if selected is None or (needs_projection and projected is None):
                diagnostic = report.get("diagnostic") if report.get("diagnosticScope") == "projection" else None
                return refuse(diagnostic or "unresolved_export")
            offset = projected["offset"] if projected else selected["offset"]
            if len(offset) != 6:
                return refuse("target_offset_precision_loss")
            local = projected["local"] if projected else civil_text(claim.civil, claim.fraction)
            value = local + offset + "&" + claim.zone

    fraction_match = re.search(r"\.([0-9]+)(?=Z|[+-][0-9]{2}:[0-9]{2}|&|$)", value.partition("&")[0])
    digits = len(fraction_match[1]) if fraction_match else 0
    if maximum_digits is not None and digits > maximum_digits:
        return refuse("target_precision_loss")

    original_pin = resolution._pin.as_dict()
    outbound = {"value": value}
    if target != "drop-provenance":
        outbound["authority"] = original_pin.copy()
    changed = value != source or bool(losses)
    return dict(claim=source, disposition="transformed" if changed else "preserved", value=value, losses=losses,
                reportedExact=not changed, outbound=outbound, envelope={"authoredClaim": source, "authority": original_pin})
