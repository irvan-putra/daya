#!/usr/bin/env python3
"""The gate's own rules, tested against a limits file written for the case.

A limits file is the one place a gap can be written down instead of closed, so the gate has to
refuse the shapes that would let it become a dumping ground: an entry without its proof, an entry
that no longer names a gap, and a report that has gaps and no limits at all.
"""
import json
import pathlib
import subprocess
import sys
import tempfile

HERE = pathlib.Path(__file__).resolve().parent
GATE = HERE / "browser-coverage-gate.py"

PROOF = {
    "file": "/compose-engines.js",
    "startOffset": 10,
    "endOffset": 20,
    "text": "|| \"app\"",
    "pass": "compose",
    "enclosingCount": 24,
    "enclosing": "slug, 1-40",
    "assertion": "the storage key comes out app-todo",
    "proof": "app can only come from this operand",
}

checks = 0


def report_with_gaps(path):
    path.write_text(
        json.dumps(
            {
                "files": [
                    {
                        "file": "/compose-engines.js",
                        "covered": 0,
                        "total": 1,
                        "ranges": [{"startOffset": 10, "endOffset": 20, "count": 0}],
                        "gaps": [{"startOffset": 10, "endOffset": 20, "why": "the branch itself never ran"}],
                    }
                ]
            }
        )
    )


def run(limits, report, cwd):
    if limits is None:
        (pathlib.Path(cwd) / "coverage-limits.json").unlink(missing_ok=True)
    else:
        (pathlib.Path(cwd) / "coverage-limits.json").write_text(json.dumps({"ranges": limits}))
    done = subprocess.run(
        [sys.executable, str(GATE), str(report)], cwd=cwd, capture_output=True, text=True
    )
    return done.returncode, done.stdout


def check(name, fn):
    global checks
    fn()
    checks += 1
    print(f"PASS {name}")


def a_gap_with_a_proved_limit_is_printed_not_counted():
    with tempfile.TemporaryDirectory() as tmp:
        report = pathlib.Path(tmp) / "coverage.json"
        report_with_gaps(report)
        code, out = run([PROOF], report, tmp)
        assert code == 0, out
        assert "LIMIT 10-20" in out, out
        assert "the assertion that proves it ran is" in out, out
        assert "1 range(s) V8 cannot credit" in out, out


def an_entry_without_its_proof_is_refused():
    with tempfile.TemporaryDirectory() as tmp:
        report = pathlib.Path(tmp) / "coverage.json"
        report_with_gaps(report)
        bare = {k: v for k, v in PROOF.items() if k != "proof"}
        code, out = run([bare], report, tmp)
        assert code != 0, out
        assert "does not carry proof" in out, out


def an_entry_whose_range_reports_a_count_is_stale_and_fails():
    with tempfile.TemporaryDirectory() as tmp:
        report = pathlib.Path(tmp) / "coverage.json"
        report.write_text(
            json.dumps(
                {
                    "files": [
                        {
                            "file": "/compose-engines.js",
                            "covered": 1,
                            "total": 1,
                            "ranges": [{"startOffset": 10, "endOffset": 20, "count": 3}],
                            "gaps": [],
                        }
                    ]
                }
            )
        )
        code, out = run([PROOF], report, tmp)
        assert code != 0, out
        assert "no longer names a gap" in out, out


def a_gap_with_no_limit_entry_still_fails():
    with tempfile.TemporaryDirectory() as tmp:
        report = pathlib.Path(tmp) / "coverage.json"
        report_with_gaps(report)
        code, out = run(None, report, tmp)
        assert code != 0, out
        assert "GAP at 10-20" in out, out


check("a gap with a proved limit is printed and not counted", a_gap_with_a_proved_limit_is_printed_not_counted)
check("an entry without its proof is refused", an_entry_without_its_proof_is_refused)
check("an entry whose range reports a count is stale and fails", an_entry_whose_range_reports_a_count_is_stale_and_fails)
check("a gap with no limit entry still fails", a_gap_with_no_limit_entry_still_fails)

print(f"browser-coverage-gate: {checks} checks passed")
