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


PAGE_SCRIPT = (
    '\n(function () {\n'
    '  if (!("LanguageModel" in window)) return;\n'
    '  LanguageModel.availability().then(function (state) {\n'
    '    show("Available on this device.");\n'
    '  }).catch(function () {\n'
    '    show("Availability check failed; route disabled.");\n'
    '  });\n'
    '})();\n'
)


def a_credited_range_in_a_page(tmp, page_script=PAGE_SCRIPT):
    """A page whose inline script is the given text, and an entry that credits its call wrapper."""
    page = pathlib.Path(tmp) / "page.html"
    page.write_text("<html><body><script>" + page_script + "</script></body></html>")
    start = page_script.index("LanguageModel.availability().then(")
    end = start + len("LanguageModel.availability().then(")
    entry = dict(PROOF)
    entry.update(
        {
            "file": "compose:/harness.html",
            "startOffset": start,
            "endOffset": end,
            "text": "LanguageModel.availability().then(",
            "shape": {
                "source": "page.html",
                "sourceText": page_script[start:end],
                "callbackRange": [end, page_script.index("}).catch(")],
                "callbackText": "Available on this device.",
            },
        }
    )
    report = pathlib.Path(tmp) / "coverage.json"
    report.write_text(
        json.dumps(
            {
                "files": [
                    {
                        "file": "compose:/harness.html",
                        "covered": 0,
                        "total": 1,
                        "ranges": [{"startOffset": start, "endOffset": end, "count": 0}],
                        "gaps": [{"startOffset": start, "endOffset": end, "why": "no pass entered this part of the range"}],
                    }
                ]
            }
        )
    )
    return entry, report


def a_credited_range_that_still_matches_its_shape_is_printed_not_counted():
    with tempfile.TemporaryDirectory() as tmp:
        entry, report = a_credited_range_in_a_page(tmp)
        code, out = run([entry], report, tmp)
        assert code == 0, out
        assert "LIMIT" in out, out
        assert "1 range(s) V8 cannot credit" in out, out


def a_credited_range_whose_text_moved_is_refused():
    with tempfile.TemporaryDirectory() as tmp:
        entry, report = a_credited_range_in_a_page(tmp)
        # The page gains a line above the call: same entry, same offsets, different code.
        moved = PAGE_SCRIPT.replace('\n(function () {\n', '\n// a comment\n(function () {\n', 1)
        a_credited_range_in_a_page(tmp, moved)
        code, out = run([entry], report, tmp)
        assert code != 0, out
        assert "the code moved, so the range it credited is gone" in out, out


def a_credited_range_whose_callback_lost_its_text_is_refused():
    with tempfile.TemporaryDirectory() as tmp:
        entry, report = a_credited_range_in_a_page(tmp)
        # The callback keeps its shape but stops setting the status the proof cites.
        gutted = PAGE_SCRIPT.replace('show("Available on this device.");', 'show(state);', 1)
        a_credited_range_in_a_page(tmp, gutted)
        code, out = run([entry], report, tmp)
        assert code != 0, out
        assert "the callback the proof named changed or went" in out, out


def a_credited_range_in_a_built_page_without_a_shape_is_refused():
    with tempfile.TemporaryDirectory() as tmp:
        entry, report = a_credited_range_in_a_page(tmp)
        del entry["shape"]
        code, out = run([entry], report, tmp)
        assert code != 0, out
        assert "carries no shape" in out, out


check("a gap with a proved limit is printed and not counted", a_gap_with_a_proved_limit_is_printed_not_counted)
check("an entry without its proof is refused", an_entry_without_its_proof_is_refused)
check("an entry whose range reports a count is stale and fails", an_entry_whose_range_reports_a_count_is_stale_and_fails)
check("a gap with no limit entry still fails", a_gap_with_no_limit_entry_still_fails)
check(
    "a credited range that still matches its shape is printed, not counted",
    a_credited_range_that_still_matches_its_shape_is_printed_not_counted,
)
check("a credited range whose text moved is refused", a_credited_range_whose_text_moved_is_refused)
check(
    "a credited range whose callback lost its text is refused",
    a_credited_range_whose_callback_lost_its_text_is_refused,
)
check(
    "a credited range in a built page without a shape is refused",
    a_credited_range_in_a_built_page_without_a_shape_is_refused,
)

print(f"browser-coverage-gate: {checks} checks passed")
