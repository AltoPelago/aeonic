"""Trusted synthetic controls for frozen and working materialization programs."""

import json, runpy, sys
from pathlib import Path

helpers = runpy.run_path(str(Path(__file__).with_name("elapsed-cts.py")))
import wtc_elapsed as e
import wtc_authority as w


def verifier(mode):
    if mode == "unavailable":
        return None
    if mode == "extra":
        return lambda _: dict(verified=True, extra=True)
    return helpers["verifier"](mode)


def run(envelope):
    policy = envelope["policy"]
    store = w.create_wtc_trust_store()
    steps = []
    errors = []
    for f in envelope["fixture"]["steps"]:
        req = f.get("request", {})
        shift = (
            req.get("operation") == "shiftElapsed" and req.get("binding") == e.BINDING
        )

        def stop(phase):
            return (
                f.get("stopAtEntry")
                if phase == "entry"
                else f.get("stopAtPublication") if phase == "beforePublish" else None
            )

        options = dict(
            evidence=f.get("evidence", policy["evidence"]),
            resource_limits=f["limits"],
            deadline=1,
            now=lambda phase: int(stop(phase) in ("both", "deadline")),
            cancelled=lambda phase: stop(phase) in ("both", "cancel"),
        )
        index = f.get("fromStep", f.get("handleOnly"))
        if index is not None:
            prev = steps[index]
            key = "source" if shift else "instant"
            if "fromStep" in f:
                value = prev.result["value"]
                req["input"][key] = value.get("instant", value)
            options["handles"] = {key: prev.handle}
        if shift:
            mapping = policy["mapping"]
            payload = mapping["payload"]
            ctx = e.create_elapsed_context(
                trust_store=store,
                mapping=e.canonical(mapping),
                pin=dict(
                    authority=payload["authority"],
                    release=payload["release"],
                    sha256=mapping["sha256"],
                ),
                authority=helpers["authority"](
                    policy["authorities"][0], policy["zones"], None
                ),
                resource_limits=policy["elapsedDefaults"]["operation"],
            )
        else:
            ctx = e.create_elapsed_materialization_context(
                trust_store=store,
                allow=f.get("allow", policy["allow"]),
                profile=f.get("profile"),
                verify=verifier(f.get("verify")),
                available=not f.get("disabled"),
                resource_limits=policy["defaults"]["operation"],
            )
        out = ctx.evaluate(f.get("raw", req), text="raw" in f, **options)
        steps.append(out)
        if "reason" in out.result:
            errors.append(
                dict(code=out.result["reason"], path=None, span=None, phase=None)
            )
    return dict(
        ok=not errors,
        errors=errors,
        warnings=[],
        result=[dict(result=x.result, handle=x.handle is not None) for x in steps],
    )


if __name__ == "__main__":
    print(json.dumps(run(json.load(sys.stdin))))
