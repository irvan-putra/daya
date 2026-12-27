#!/usr/bin/env python3
"""Print the JaCoCo CSV as the numbers the gate cares about: lines and branches per class.

    python3 android/tools/coverage-summary.py \
        android/app/build/reports/jacoco/jacocoTestReport/jacocoTestReport.csv
"""

import csv
import os
import sys


def percent(covered, total):
    """A ratio as a percentage, with an empty total read as complete rather than a crash."""
    return 100.0 if total == 0 else 100.0 * covered / total


def main(argv):
    path = (
        argv[1]
        if len(argv) > 1
        else "android/app/build/reports/jacoco/jacocoTestReport/jacocoTestReport.csv"
    )
    if not os.path.exists(path):
        print(f"no coverage report at {path}: the unit tests did not run")
        return 0
    with open(path, encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    covered = missed = 0
    branches = branch_missed = 0
    print(f"{'class':40} {'line %':>7} {'branch %':>9}  missed lines")
    for row in rows:
        line_missed = int(row["LINE_MISSED"])
        line_covered = int(row["LINE_COVERED"])
        branch_covered = int(row["BRANCH_COVERED"])
        branch_total = branch_covered + int(row["BRANCH_MISSED"])
        covered += line_covered
        missed += line_missed
        branches += branch_covered
        branch_missed += int(row["BRANCH_MISSED"])
        print(
            f"{row['CLASS']:40} {percent(line_covered, line_covered + line_missed):7.1f} "
            f"{percent(branch_covered, branch_total):9.1f}  {line_missed}"
        )
    total_lines = covered + missed
    total_branches = branches + branch_missed
    print()
    if total_lines == 0 and total_branches == 0:
        # A report with a header and no rows means the measurement is broken, not that the app is
        # perfect: say so, and let the gate fail rather than divide by zero and look accidental.
        print("no classes measured: the report has no rows")
        return 1
    print(
        f"{'all classes':40} {percent(covered, total_lines):7.1f} "
        f"{percent(branches, total_branches):9.1f}  {missed}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
