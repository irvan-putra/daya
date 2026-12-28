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


def main(paths):
    if not paths:
        print("browser coverage gate: no report named, so nothing was measured")
        return 1

    failures = 0
    total_files = 0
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
            if gaps:
                failures += len(gaps)
            elif entry["covered"] != entry["total"]:
                failures += entry["total"] - entry["covered"]

    if failures:
        print(f"browser coverage gate: {failures} gap(s); every range has to be covered")
        return 1
    print(f"browser coverage gate: {total_files} files, every range covered")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
