"""The command line, called in process.

`tests/test_cli.py` runs `./daya` as a subprocess, which proves the script
works end to end but leaves `dayalib/cli.py` unmeasured. These call `main()`
directly, so every command and every refusal is counted.
"""

import json
import os
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from dayalib import cli  # noqa: E402
from dayalib.domains import DOMAINS  # noqa: E402

FOCUS = os.path.join(ROOT, "examples", "focus-timer.json")


def write_recipe(tmp_path, name, data):
    path = tmp_path / name
    path.write_text(json.dumps(data), encoding="utf-8")
    return str(path)


def test_build_writes_the_output_and_reports_the_digest(tmp_path, capsys):
    out = tmp_path / "app.html"
    assert cli.main(["build", FOCUS, "-o", str(out)]) == 0
    assert out.is_file()
    printed = capsys.readouterr().out
    assert "built" in printed and "sha256" in printed


def test_a_recipe_with_no_domain_is_refused(tmp_path, capsys):
    recipe = write_recipe(tmp_path, "r.json", {"title": "x"})
    assert cli.main(["build", recipe, "-o", str(tmp_path / "a.html")]) == 2
    assert 'missing "domain" field' in capsys.readouterr().err


def test_an_unknown_domain_lists_the_known_ones(tmp_path, capsys):
    recipe = write_recipe(tmp_path, "r.json", {"domain": "quantum"})
    assert cli.main(["build", recipe, "-o", str(tmp_path / "a.html")]) == 2
    err = capsys.readouterr().err
    assert "unknown domain 'quantum'" in err and "web" in err


def test_a_missing_recipe_file_is_a_clean_error(tmp_path, capsys):
    missing = str(tmp_path / "nope.json")
    assert cli.main(["validate", missing]) == 2
    assert "cannot read" in capsys.readouterr().err


def test_invalid_recipe_errors_are_listed_and_not_written(tmp_path, capsys):
    recipe = write_recipe(
        tmp_path, "r.json", {"domain": "web", "title": "x" * 200, "sections": []}
    )
    out = tmp_path / "a.html"
    assert cli.main(["build", recipe, "-o", str(out)]) == 2
    err = capsys.readouterr().err
    assert err.startswith(f"error: {recipe}:")
    assert not out.exists()


def test_a_self_check_failure_is_an_internal_error(tmp_path, capsys, monkeypatch):
    class Broken:
        DESCRIPTION = "broken"

        @staticmethod
        def validate(data):
            return {}, []

        @staticmethod
        def generate(model):
            return "generated"

        @staticmethod
        def self_check(output, model):
            raise ValueError("template mismatch")

    monkeypatch.setitem(DOMAINS, "web", Broken)
    recipe = write_recipe(tmp_path, "r.json", {"domain": "web"})
    assert cli.main(["build", recipe, "-o", str(tmp_path / "a.html")]) == 1
    assert "internal error: template mismatch" in capsys.readouterr().err


def test_validate_accepts_a_good_recipe(capsys):
    assert cli.main(["validate", FOCUS]) == 0
    assert "valid web recipe" in capsys.readouterr().out


def test_validate_refuses_a_bad_recipe(tmp_path, capsys):
    recipe = write_recipe(
        tmp_path, "r.json", {"domain": "web", "title": "", "sections": []}
    )
    assert cli.main(["validate", recipe]) == 2
    assert capsys.readouterr().err.startswith(f"error: {recipe}:")


def test_describe_prints_a_recipe(capsys):
    assert cli.main(["describe", 'a 25 minute timer for focus, called "Focus"']) == 0
    printed = capsys.readouterr().out
    assert json.loads(printed)["title"] == "Focus"


def test_describe_writes_a_file_when_asked(tmp_path, capsys):
    out = tmp_path / "recipe.json"
    assert cli.main(["describe", "pomodoro", "called", '"Timer"', "-o", str(out)]) == 0
    assert json.loads(out.read_text(encoding="utf-8"))["title"] == "Timer"
    assert "validate with: daya validate" in capsys.readouterr().out


def test_describe_notes_go_to_stderr(capsys):
    assert cli.main(["describe", "a counter for push ups"]) == 0
    captured = capsys.readouterr()
    assert "note: no name found" in captured.err
    assert "note:" not in captured.out


def test_a_description_it_cannot_parse_is_refused(capsys):
    assert cli.main(["describe", "quantum blockchain synergy"]) == 2
    assert "no recognizable sections" in capsys.readouterr().err


def test_domains_lists_what_is_available(capsys):
    assert cli.main(["domains"]) == 0
    printed = capsys.readouterr().out
    assert "web:" in printed


def test_schema_prints_the_domain_schema(capsys):
    assert cli.main(["schema", "web"]) == 0
    assert json.loads(capsys.readouterr().out)["domain"] == "web"


def test_schema_for_an_unknown_domain_is_refused(capsys):
    assert cli.main(["schema", "quantum"]) == 2
    assert "unknown domain 'quantum'" in capsys.readouterr().err


def test_version_and_a_missing_command_are_argparse_business(capsys):
    with pytest.raises(SystemExit) as version:
        cli.main(["--version"])
    assert version.value.code == 0
    assert "daya " in capsys.readouterr().out
    with pytest.raises(SystemExit) as missing:
        cli.main([])
    assert missing.value.code == 2
