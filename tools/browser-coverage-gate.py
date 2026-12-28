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


def main(paths):
    if not paths:
        print("browser coverage gate: no report named, so nothing was measured")
        return 1

    limits, limit_problems = read_limits()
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
