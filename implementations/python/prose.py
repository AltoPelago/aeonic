"""Validate established prose without modifying its representation."""


def established_prose(value):
    if type(value) is not str or "\r" in value or value.startswith("\n") or value.endswith("\n"):
        return False
    if not value:
        return True
    if any(0xD800 <= ord(ch) <= 0xDFFF for ch in value):
        return False
    common = value[0] in " \t"
    for line in value.split("\n"):
        if line and not line.strip(" \t"):
            return False
        if line and line[0] != value[0]:
            common = False
    return not common
