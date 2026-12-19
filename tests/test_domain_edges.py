"""The branches a recipe can take that a happy path never reaches.

Each domain's validator reports every problem with a path, and each
generator refuses to write output its own self-check rejects. These are
those refusals, driven directly so the checks are exercised rather than
trusted.
"""

import copy
import io
import os
import sys
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from dayalib.domains import tindak_view, web, webxdc  # noqa: E402
from tests.test_tindak_view import VALID as TINDAK_VALID  # noqa: E402
from tests.test_web import VALID as WEB_VALID  # noqa: E402
from tests.test_webxdc import VALID as WEBXDC_VALID  # noqa: E402


def errors_for(recipe):
    _model, errors = web.validate(recipe)
    return errors


def with_section(section):
    recipe = copy.deepcopy(WEB_VALID)
    recipe["sections"] = [section]
    return recipe


def test_the_theme_has_to_be_an_object():
    recipe = copy.deepcopy(WEB_VALID)
    recipe["theme"] = "teal"
    assert any(e.startswith("theme:") for e in errors_for(recipe))


def test_a_section_has_to_be_an_object():
    assert any(e.startswith("sections[0]:") for e in errors_for(with_section("nope")))


def test_an_unknown_section_type_is_named_with_the_known_ones():
    errors = errors_for(with_section({"type": "quantum"}))
    assert any(e.startswith("sections[0].type:") for e in errors)


def test_a_text_section_needs_its_body():
    errors = errors_for(with_section({"type": "text", "heading": "Intro", "body": ""}))
    assert any(e.startswith("sections[0].body:") for e in errors)


def test_a_list_needs_between_one_and_fifty_items():
    assert any(
        e.startswith("sections[0].items:")
        for e in errors_for(with_section({"type": "list", "items": []}))
    )
    assert any(
        e.startswith("sections[0].items:")
        for e in errors_for(
            with_section({"type": "list", "items": ["x"] * (web.MAX_LIST_ITEMS + 1)})
        )
    )


def test_a_list_item_that_is_not_text_is_refused():
    errors = errors_for(with_section({"type": "list", "items": [7]}))
    assert any(e.startswith("sections[0].items[0]:") for e in errors)


def test_a_quiz_choice_that_is_not_text_is_refused():
    errors = errors_for(
        with_section(
            {
                "type": "quiz",
                "question": "Pick one",
                "choices": ["a", 7],
                "answer": 0,
            }
        )
    )
    assert any(e.startswith("sections[0].choices[1]:") for e in errors)


def test_a_todo_list_refuses_more_starter_items_than_it_can_seed():
    errors = errors_for(
        with_section(
            {
                "type": "todo",
                "storage_key": "edges",
                "items": ["x"] * (web.MAX_TODO_SEED_ITEMS + 1),
            }
        )
    )
    assert any(e.startswith("sections[0].items:") for e in errors)


def test_a_drawing_needs_its_heading():
    section = {
        "type": "drawing",
        "heading": "",
        "text": "hi",
        "viewbox": [0, 0, 100, 100],
        "strokes": [],
    }
    _model, errors = web.validate(with_section(section))
    assert errors


def test_a_viewbox_must_be_a_positive_box_within_the_limit():
    def viewbox(box):
        return errors_for(
            with_section(
                {
                    "type": "drawing",
                    "heading": "Sketch",
                    "text": "hi",
                    "viewbox": box,
                    "strokes": [],
                }
            )
        )

    assert any("positive" in e for e in viewbox([0, 0, 0, 100]))
    # A coordinate over the handwriting limit is caught as a coordinate.
    assert any("finite number" in e for e in viewbox([0, 0, 10001, 10]))


def test_the_page_self_check_names_each_way_a_page_can_be_wrong():
    model, errors = web.validate(WEB_VALID)
    assert not errors
    page = web.generate(model)
    bad_pages = [
        page.replace("<!DOCTYPE html>", ""),
        page.rstrip().removesuffix("</html>"),
        page.replace("<script>", "<script><script>", 1),
        page.replace("<section", "<div", 1),
    ]
    for bad in bad_pages:
        with pytest.raises(ValueError):
            web.self_check(bad, model)
    missing_content = copy.deepcopy(model)
    missing_content["title"] = "A title that is not on the page"
    with pytest.raises(ValueError):
        web.self_check(page, missing_content)


def test_the_xdc_self_check_refuses_a_bad_zip():
    model, errors = webxdc.validate(copy.deepcopy(WEBXDC_VALID))
    assert not errors
    with pytest.raises(ValueError):
        webxdc.self_check(b"not a zip at all", model)


def test_the_xdc_self_check_refuses_the_wrong_entries():
    model, errors = webxdc.validate(copy.deepcopy(WEBXDC_VALID))
    assert not errors
    payload = webxdc.generate(model)
    with zipfile.ZipFile(io.BytesIO(payload)) as zf:
        index = zf.read("index.html")

    extra = io.BytesIO()
    with zipfile.ZipFile(extra, "w") as zf:
        zf.writestr("index.html", index)
        zf.writestr("extra.txt", "x")
    with pytest.raises(ValueError, match="zip entries mismatch"):
        webxdc.self_check(extra.getvalue(), model)

    short_manifest = io.BytesIO()
    with zipfile.ZipFile(short_manifest, "w") as zf:
        zf.writestr("index.html", index)
        zf.writestr("manifest.toml", 'name = "x"')
    with pytest.raises(ValueError, match="manifest missing"):
        webxdc.self_check(short_manifest.getvalue(), model)


def test_the_xdc_self_check_refuses_a_page_that_fails_the_inner_check():
    model, errors = webxdc.validate(copy.deepcopy(WEBXDC_VALID))
    assert not errors
    payload = webxdc.generate(model)
    with zipfile.ZipFile(io.BytesIO(payload)) as zf:
        manifest = zf.read("manifest.toml").decode("utf-8")
    broken = io.BytesIO()
    with zipfile.ZipFile(broken, "w") as zf:
        zf.writestr("index.html", "<html>no doctype</html>")
        zf.writestr("manifest.toml", manifest)
    with pytest.raises(ValueError, match="inner page"):
        webxdc.self_check(broken.getvalue(), model)


def test_the_xdc_manifest_must_carry_the_source_url_when_it_is_given():
    recipe = copy.deepcopy(WEBXDC_VALID)
    model, errors = webxdc.validate(recipe)
    assert not errors
    model["app"]["source_code_url"] = "https://example.invalid/source"
    payload = webxdc.generate(model)
    with zipfile.ZipFile(io.BytesIO(payload)) as zf:
        index = zf.read("index.html")
        manifest = zf.read("manifest.toml").decode("utf-8")
    stripped = io.BytesIO()
    with zipfile.ZipFile(stripped, "w") as zf:
        zf.writestr("index.html", index)
        zf.writestr(
            "manifest.toml", manifest.replace(model["app"]["source_code_url"], "")
        )
    with pytest.raises(ValueError, match="source_code_url"):
        webxdc.self_check(stripped.getvalue(), model)


def test_a_view_theme_has_to_be_an_object():
    recipe = copy.deepcopy(TINDAK_VALID)
    recipe["theme"] = "teal"
    _model, errors = tindak_view.validate(recipe)
    assert any(e.startswith("theme:") for e in errors)


def test_the_view_self_check_names_each_way_a_view_can_be_wrong():
    model, errors = tindak_view.validate(copy.deepcopy(TINDAK_VALID))
    assert not errors
    page = tindak_view.generate(model)
    tindak_view.self_check(page, model)
    for bad in (
        page.replace("<!DOCTYPE html>", ""),
        page.rstrip().removesuffix("</html>"),
        page.replace("<script", "<div", 1),
        page.replace("localStorage", "localStorage", 1) + "localStorage",
    ):
        with pytest.raises(ValueError):
            tindak_view.self_check(bad, model)
    with_description = copy.deepcopy(model)
    with_description["description"] = "A line that is not on the page"
    with pytest.raises(ValueError, match="description"):
        tindak_view.self_check(page, with_description)


def test_a_list_heading_that_is_not_text_fails_the_section():
    errors = errors_for(with_section({"type": "list", "heading": "", "items": ["x"]}))
    assert any(e.startswith("sections[0].heading:") for e in errors)


def test_a_todo_heading_that_is_not_text_fails_the_section():
    errors = errors_for(
        with_section({"type": "todo", "storage_key": "edges", "heading": ""})
    )
    assert any(e.startswith("sections[0].heading:") for e in errors)


def test_every_domain_can_describe_its_schema():
    assert webxdc.schema()["domain"] == "webxdc"
    assert tindak_view.schema()["domain"] == "tindak-view"


def test_the_view_self_check_notices_a_missing_title():
    model, errors = tindak_view.validate(copy.deepcopy(TINDAK_VALID))
    assert not errors
    page = tindak_view.generate(model)
    stripped = page.replace(f'src="{tindak_view.CONTROLLER_SRC}"', "", 1)
    with pytest.raises(ValueError, match="missing expected content"):
        tindak_view.self_check(stripped, model)


def test_a_recipe_that_is_not_utf8_is_refused(tmp_path):
    from dayalib.recipe import RecipeError, load_recipe

    path = tmp_path / "latin1.json"
    path.write_bytes(b'{"domain": "web", "title": "caf\xe9"}')
    with pytest.raises(RecipeError, match="must be UTF-8"):
        load_recipe(str(path))
