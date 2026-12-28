#!/usr/bin/env python3
"""Fail unless a browser run covered every range it reported.

The figure per file is the thing to read: V8 records coverage only for the functions a page
entered, so a total is not comparable across changes. What is comparable is a file against itself:
if the page enters a function and leaves one of its ranges at zero, that is a gap, and this gate
refuses it. No exclusions, no threshold below the whole report, and a missing report is a failure
rather than "not measured yet".

The count is of ranges, not of files: a file short by nine ranges is nine gaps. Counting files says a
file is short without saying by how much, and it makes this number mean something different here
from the same number in the repositories that count ranges.

    python3 tools/browser-coverage-gate.py coverage-browser.json [more reports...]

A report names its files as `file` (the page's own paths) or `url` (what the browser asked for);
either is read, because the flows that collect from playwright write the URL and the ones that
drive Chrome over CDP write the path.
"""
import json
import pathlib
import re
import sys


def name_of(entry):
    return entry.get("file") or entry.get("url") or "(unnamed)"


LIMITS = pathlib.Path("coverage-limits.json")
REQUIRED = ("file", "startOffset", "endOffset", "text", "pass", "enclosingCount", "enclosing", "assertion", "proof")


def read_limits(path=LIMITS):
    """The ranges V8 cannot credit, each with the proof it carries.

    A limits file is only worth having if it cannot become a place to put whatever is inconvenient:
    every entry has to carry the same shape, including the assertion that proves the code ran, and
    the gate refuses a file that does not say that for itself.
    """
    if not path.exists():
        return [], []
    data = json.loads(path.read_text())
    entries = data.get("ranges")
    if not isinstance(entries, list):
        return [], [f"{path}: 'ranges' is not a list"]
    problems = []
    for index, entry in enumerate(entries):
        missing = [key for key in REQUIRED if key not in entry]
        if missing:
            problems.append(
                f"{path}: entry {index + 1} does not carry {', '.join(missing)}; a limit without its "
                f"proof is a place to hide a gap, so it is refused"
            )
            continue
        for key in ("file", "text", "pass", "enclosing", "assertion", "proof"):
            if not isinstance(entry[key], str) or not entry[key].strip():
                problems.append(f"{path}: entry {index + 1} has an empty {key}")
        if not isinstance(entry["enclosingCount"], int):
            problems.append(f"{path}: entry {index + 1} has a non-integer enclosingCount")
    return entries, problems


INLINE_SCRIPT = re.compile(r"<script(?:\s[^>]*)?>([\s\S]*?)</script>")


def page_script(text):
    """The page's own inline script: the last block that names no src.

    A built page carries the page's script and the driver's, and coverage offsets are relative to
    the script they came from, so an entry that credits a range in a built page has to say which
    file to read and this reads the same block the browser compiled.
    """
    blocks = [
        match.group(1)
        for match in INLINE_SCRIPT.finditer(text)
        if "src=" not in match.group(0).split(">", 1)[0]
    ]
    return blocks[-1] if blocks else None


def check_shapes(entries, root=pathlib.Path(".")):
    """Re-check every credited range against the code it was proven on.

    A limit is a claim about code that cannot report its own count, and the claim has a lifetime:
    when the code moves, splits, or loses the callback the proof names, the entry goes on crediting
    a range that is no longer there. A credited range nothing re-checks becomes an exception, so an
    entry that credits a range in a built page has to name where the code lives and what the proof
    needs to still find - the text at the credited offsets, and the callback body with the text only
    that callback sets.
    """
    problems = []
    for index, entry in enumerate(entries):
        shape = entry.get("shape")
        if shape is None:
            if name_of(entry).endswith("/harness.html"):
                problems.append(
                    f"{LIMITS}: entry {index + 1} credits a range in a built page and carries no shape, "
                    f"so nothing re-checks it against the page's own script"
                )
            continue
        if not isinstance(shape, dict):
            problems.append(f"{LIMITS}: entry {index + 1} has a shape that is not an object")
            continue
        missing = [key for key in ("source", "sourceText", "callbackRange", "callbackText") if key not in shape]
        if missing:
            problems.append(f"{LIMITS}: entry {index + 1} shape does not carry {', '.join(missing)}")
            continue
        source = root / str(shape["source"])
        if not source.exists():
            problems.append(f"{LIMITS}: entry {index + 1} names {shape['source']}, which is not there")
            continue
        script = page_script(source.read_text())
        if script is None:
            problems.append(f"{LIMITS}: entry {index + 1} names {shape['source']}, which has no inline script")
            continue
        credited = script[entry["startOffset"]:entry["endOffset"]]
        if credited != shape["sourceText"]:
            problems.append(
                f"{LIMITS}: entry {index + 1} credits {entry['startOffset']}-{entry['endOffset']} for "
                f"{shape['sourceText']!r}, and that range now holds {credited!r}; the code moved, so the "
                f"range it credited is gone"
            )
            continue
        span = shape["callbackRange"]
        if not (isinstance(span, list) and len(span) == 2 and all(isinstance(n, int) for n in span)):
            problems.append(f"{LIMITS}: entry {index + 1} shape has a callbackRange that is not two offsets")
            continue
        callback = script[span[0]:span[1]]
        if shape["callbackText"] not in callback:
            problems.append(
                f"{LIMITS}: entry {index + 1} credits a range whose proof needs {shape['callbackText']!r} "
                f"inside the callback at {span[0]}-{span[1]}, and it is not there; the callback the proof "
                f"named changed or went"
            )
    return problems


def main(paths):
    if not paths:
        print("browser coverage gate: no report named, so nothing was measured")
        return 1

    limits, limit_problems = read_limits()
    limit_problems = limit_problems + check_shapes(limits)
    for problem in limit_problems:
        print(f"browser coverage gate: {problem}")
    failures = len(limit_problems)
    total_files = 0
    used = set()
    # Keyed by file and offsets: an entry matches a gap exactly or it does not match at all, so a
    # shifted file makes the entry stale rather than silently crediting a range it no longer names.
    by_range = {(e["file"], e["startOffset"], e["endOffset"]): e for e in limits}
    for raw in paths:
        path = pathlib.Path(raw)
        if not path.exists():
            print(f"browser coverage gate: {path} is missing; the run that writes it did not")
            failures += 1
            continue
        report = json.loads(path.read_text())
        files = report.get("files") or []
        if not files:
            print(f"browser coverage gate: {path} names no files, so it measured nothing")
            failures += 1
            continue
        total_files += len(files)
        print(f"{path}:")
        for entry in files:
            print(f"  {name_of(entry)} {entry['covered']}/{entry['total']}")
            # The reason a range was refused, printed with the range: a figure without it says a
            # branch is missing and not whether a pass never reached the code or reached it and
            # left the branch untaken, and those two want different work.
            gaps = entry.get("gaps") or []
            for gap in gaps:
                print(
                    f"    GAP at {gap['startOffset']}-{gap['endOffset']}: "
                    f"{gap.get('why') or 'the merge recorded no reason'}"
                )
            # Counted per range, not per file. The number then means the same thing here as in the
            # repositories whose gate already counts this way: how many ranges are uncovered. A
            # per-file count says a file is short and not by how much, which is the coarser question.
            counted = 0
            for gap in gaps:
                key = (name_of(entry), gap["startOffset"], gap["endOffset"])
                limit = by_range.get(key)
                if limit is not None:
                    used.add(key)
                    print(
                        f"    LIMIT {gap['startOffset']}-{gap['endOffset']} {limit['text']}: V8 reports this "
                        f"range at zero although it runs. {limit['pass']} measured it; {limit['enclosing']} "
                        f"read {limit['enclosingCount']}; the assertion that proves it ran is \"{limit['assertion']}\""
                    )
                    continue
                counted += 1
            if counted:
                failures += counted
            elif not gaps and entry["covered"] != entry["total"]:
                failures += entry["total"] - entry["covered"]

    # An entry whose range reports a count now is stale: the list shrinks on its own, and the run
    # that made it shrink says so instead of carrying a limit that no longer limits anything.
    for entry in limits:
        key = (entry["file"], entry["startOffset"], entry["endOffset"])
        if key not in used:
            print(
                f"browser coverage gate: the limit at {entry['file']} {entry['startOffset']}-{entry['endOffset']} "
                f"no longer names a gap; the range reports a count now, so remove the entry"
            )
            failures += 1
    if limits:
        print(f"browser coverage gate: {len(limits)} range(s) V8 cannot credit, each with its proof above")
    if failures:
        print(f"browser coverage gate: {failures} gap(s); every range has to be covered")
        return 1
    print(f"browser coverage gate: {total_files} files, every range covered")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
