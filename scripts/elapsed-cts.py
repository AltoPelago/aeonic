"""Elapsed STDIO binding for snapshot 0.1 and next. Synthetic controls belong to the harness only."""

import sys, json, hashlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "implementations/python"))
import wtc_elapsed as e
import wtc_authority as z


def verifier(mode):
    def verify(req):
        if mode == "throw":
            raise RuntimeError
        if mode == "malformed":
            return {}
        return dict(
            verified=mode in ("accept", "verified")
            or mode == "rejectProof"
            and req.get("kind") == "assessment"
        )

    return verify if mode else None


def authority(pin, zones, mode):
    if mode == "unavailable":
        return None
    body = {k: v for k, v in pin.items() if k != "sha256"}
    data = dict(body, zones=zones)
    assert hashlib.sha256(e.canonical(data)).hexdigest() == pin["sha256"]
    raw = e.canonical(
        dict(data, profile="aeon.wtc.zone-resolution.v1", kind="synthetic")
    )
    table = z.create_wtc_transition_authority(
        artifact=raw, expected_digest=hashlib.sha256(raw).hexdigest()
    )

    def query(r):
        if mode == "throw":
            raise RuntimeError
        if mode == "malformed":
            return {}
        return z.authority_state(table)["query"](r)

    return z.register_wtc_authority(
        pin=pin,
        zones=list(zones),
        identity=pin["sha256"],
        verify=lambda p: p == pin,
        query=query,
    )


def run(envelope):
    policy = envelope["policy"]
    out = []
    errors = []
    store = z.create_wtc_trust_store()
    for f in envelope["fixture"]["steps"]:
        mapping = f.get("configuration", f.get("mapping", policy["mapping"]))
        p = mapping["payload"]
        raw = e.canonical(mapping)
        pin = dict(
            authority=p["authority"],
            release=p["release"],
            sha256=f.get("pin", hashlib.sha256(e.canonical(p)).hexdigest()),
        )
        limits = f["limits"] if "limits" in f else {}
        if "configuration" in f:
            try:
                mode = f.get("trust")
                e.create_elapsed_context(
                    mapping=raw,
                    pin=None if mode else pin,
                    verify_mapping=None if mode == "unavailable" else verifier(mode),
                    configuration_limits=limits,
                )
                ok = True
            except TypeError:
                ok = False
            out.append(dict(configured=ok))
            code = None if ok else "host_configuration_error"
        else:
            authorities = {
                x["release"]: authority(x, policy["zones"], f.get("provider"))
                for x in policy["authorities"]
            }
            ctx = e.create_elapsed_context(
                mapping=raw,
                pin=pin,
                trust_store=store,
                authority=authorities["1"],
                profile=f.get("profile"),
                verify=verifier(f.get("verify")),
                cache=f.get("cache", False),
                capacity={k: max(v, limits.get(k, 0)) for k, v in e.LIMITS.items()},
            )
            req = f.get("raw", f.get("request"))
            handles = {}
            for key, mode in f.get("reuse", {}).items():
                req["input"][key] = json.loads(json.dumps(response.result["value"]))
                if mode == "handle":
                    handles[key] = response.handle

            def stop(phase):
                return (
                    f.get("stopAtEntry")
                    if phase == "entry"
                    else (
                        f.get("stopAtPublication") if phase == "beforePublish" else None
                    )
                )

            response = ctx.evaluate(
                req,
                text="raw" in f,
                resource_limits=limits,
                handles=handles,
                evidence="cts",
                reassess=f.get("reassess", False),
                resolvers={
                    k: authorities[v] for k, v in f.get("resolvers", {}).items()
                },
                cancelled=lambda phase: stop(phase) in ("cancel", "both"),
                now=lambda phase: int(stop(phase) in ("deadline", "both")),
                deadline=1,
            )
            out.append(dict(result=response.result, handle=response.handle is not None))
            code = response.result.get("reason")
        if code:
            errors.append(dict(code=code, path=None, phase=None, span=None))
    return dict(result=out, ok=not errors, errors=errors, warnings=[])


if __name__ == "__main__":
    print(json.dumps(run(json.load(sys.stdin))))
