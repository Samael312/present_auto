import copy
import json
from pathlib import Path

import pytest

from engine import schema
from engine.errors import DeckError

FIX = Path(__file__).parent / "fixtures"


def load_fix(name: str) -> dict:
    return json.loads((FIX / name).read_text(encoding="utf-8"))


def validate(deck, cfg, root=FIX, **kw):
    return schema.validate_deck(deck, cfg, root=root, **kw)


@pytest.fixture
def full():
    return load_fix("deck_full.json")


def slide(deck, layout, kind=None):
    for s in deck["slides"]:
        if s["layout"] == layout and (kind is None or s.get("kind") == kind):
            return s
    raise KeyError(layout)


def test_valid_fixtures(cfg):
    assert validate(load_fix("deck_min.json"), cfg) == []
    assert validate(load_fix("deck_full.json"), cfg) == []


def test_full_covers_all_layouts_and_kinds(full):
    assert {s["layout"] for s in full["slides"]} == set(schema.LAYOUT_RULES)
    kinds = {s["kind"] for s in full["slides"] if s["layout"] == "exercise"}
    assert kinds == set(schema.EXERCISE_KINDS)


def test_first_last(cfg):
    d = load_fix("deck_min.json")
    d["slides"].pop(0)
    assert "slides[0]: la primera diapositiva debe ser cover" in validate(d, cfg)
    d = load_fix("deck_min.json")
    d["slides"].pop()
    errs = validate(d, cfg)
    assert "slides[1]: la última diapositiva debe ser closing" in errs


def test_max_slides(cfg):
    d = load_fix("deck_min.json")
    mid = d["slides"][1]
    d["slides"][1:1] = [copy.deepcopy(mid) for _ in range(18)]
    assert len(d["slides"]) == 21
    errs = validate(d, cfg)
    assert any("20" in e for e in errs)


def test_unknown_layout(cfg):
    d = load_fix("deck_min.json")
    d["slides"][1] = {"layout": "banana"}
    errs = validate(d, cfg)
    assert any(e.startswith("slides[1].layout:") and "banana" in e for e in errs)


def test_missing_field(cfg, full):
    idx = full["slides"].index(slide(full, "exercise", "gap"))
    del full["slides"][idx]["items"][1]["a"]
    assert f"slides[{idx}].items[1].a: falta la respuesta" in validate(full, cfg)
    s = slide(full, "grammar")
    del s["rule"]
    assert any("rule" in e for e in validate(full, cfg))


def test_limits(cfg, full):
    s = slide(full, "vocab")
    s["items"] = [{"word": f"w{i}"} for i in range(7)]
    errs = validate(full, cfg)
    assert any("vocab" in e and "6" in e for e in errs)


def test_bullet_words(cfg):
    d = load_fix("deck_min.json")
    d["slides"][1]["bullets"] = [" ".join(["word"] * 21)]
    assert any("bullets[0]" in e and "20" in e for e in validate(d, cfg))


def test_answers_refs(cfg, full):
    slide(full, "answers")["refs"].append("nope")
    assert any("nope" in e for e in validate(full, cfg))


def test_exercise_not_in_answers(cfg, full):
    slide(full, "answers")["refs"].remove("ex1")
    assert any("ex1" in e and "answers" in e for e in validate(full, cfg))


def test_speak_not_required_in_answers(cfg, full):
    assert "ex7" not in slide(full, "answers")["refs"]
    assert validate(full, cfg) == []


def test_images(cfg, full):
    s = slide(full, "vocab")
    s["items"] = [{"word": f"w{i}", "image": {"prompt": "x"}} for i in range(6)]
    # 6 (vocab) + text + cover = 8 (límite); una más lo supera
    slide(full, "text")["image"] = {"prompt": "a"}
    full["slides"][0]["image"] = {"prompt": "b"}
    assert validate(full, cfg) == []
    slide(full, "section")["image"] = {"prompt": "c"}
    errs = validate(full, cfg)
    assert any("imágenes" in e and "8" in e for e in errs)


def test_image_file_missing(cfg, full):
    slide(full, "text")["image"] = {"file": "no/existe.png"}
    errs = validate(full, cfg)
    assert any("no/existe.png" in e for e in errs)


def test_image_file_exists(cfg, full, tmp_path):
    (tmp_path / "a.png").write_bytes(b"x")
    slide(full, "text")["image"] = {"file": "a.png"}
    assert validate(full, cfg, root=tmp_path) == []


def test_level_language(cfg, full):
    full["meta"]["level"] = "C1"
    assert any(e.startswith("language:") for e in validate(full, cfg))
    full["meta"]["level"] = "Z9"
    assert any(e.startswith("meta.level:") for e in validate(full, cfg))


def test_key_terms(cfg, full):
    errs = validate(full, cfg, source_terms=["break the ice"])
    assert "keyTerms: falta 'break the ice' del original" in errs
    full["keyTerms"].append("break the ice")
    errs = validate(full, cfg, source_terms=["break the ice"])
    assert any("break the ice" in e and "ninguna diapositiva" in e for e in errs)


def test_key_terms_normalization(cfg, full):
    slide(full, "text")["bullets"].append("Don’t BREAK the ice.")
    full["keyTerms"].append("don't break THE ice")
    assert validate(full, cfg, source_terms=["Don't break the ice"]) == []


def test_slide_text(full):
    t = schema.slide_text(slide(full, "vocab"))
    assert "yesterday" in t and "ayer" in t


def test_morph_only_cover_section(cfg, full):
    slide(full, "text")["transition"] = "morph"
    assert any("morph" in e for e in validate(full, cfg))


def test_load_deck(tmp_root):
    (tmp_root / "decks" / "X.deck.json").write_text('{"name": "X"}', encoding="utf-8")
    assert schema.load_deck("X") == {"name": "X"}
    with pytest.raises(DeckError, match="No existe"):
        schema.load_deck("NOPE")


def test_invalid_json(tmp_root):
    (tmp_root / "decks" / "BAD.deck.json").write_text('{"a": 1,}', encoding="utf-8")
    with pytest.raises(DeckError) as ei:
        schema.load_deck("BAD")
    assert "línea" in str(ei.value) and "columna" in str(ei.value)


def test_credits_after_closing_is_error(cfg, full):
    full["slides"].append(full["slides"].pop(-2))  # credits tras closing
    assert slide(full, "credits") is full["slides"][-1]
    assert any("closing" in e for e in validate(full, cfg))


def test_malformed_types_do_not_crash(cfg, full):
    full["slides"][1]["layout"] = ["x"]
    full["slides"][2]["layout"] = {"a": 1}
    errs = validate(full, cfg)
    assert any(e.startswith("slides[1].layout:") for e in errs)
    assert any(e.startswith("slides[2].layout:") for e in errs)


def test_malformed_refs_and_kind_do_not_crash(cfg, full):
    slide(full, "answers")["refs"].extend([["x"], {"a": 1}])
    slide(full, "exercise", "gap")["kind"] = ["gap"]
    errs = validate(full, cfg)
    assert any("refs[" in e for e in errs)
    assert any(".kind:" in e for e in errs)


# ---- source.kind (fase 2)
def _with_source(source):
    d = load_fix("deck_min.json")
    d["source"] = source
    return d


def test_source_kind_script_ok(cfg):
    assert validate(_with_source({"file": "media/input/g.md", "kind": "script"}), cfg) == []


def test_source_kind_course_ok(cfg, tmp_path):
    (tmp_path / "decks").mkdir()
    (tmp_path / "decks" / "C.course.json").write_text("{}", encoding="utf-8")
    d = _with_source({"file": "decks/C.course.json", "kind": "course"})
    assert validate(d, cfg, root=tmp_path) == []


def test_source_kind_course_missing(cfg, tmp_path):
    d = _with_source({"file": "decks/X.course.json", "kind": "course"})
    assert "source.file: no existe el curso 'decks/X.course.json'" in validate(d, cfg, root=tmp_path)


def test_source_kind_unknown(cfg):
    errs = validate(_with_source({"file": "a.docx", "kind": "docx"}), cfg)
    assert "source.kind: debe ser uno de: pptx, pdf, script, course" in errs


def test_source_file_missing(cfg):
    assert "source.file: falta la ruta" in validate(_with_source({"kind": "script"}), cfg)


def test_source_null_ok(cfg):
    assert validate(_with_source(None), cfg) == []


def test_source_kind_course_needs_course_file(cfg, tmp_path):
    (tmp_path / "media" / "input").mkdir(parents=True)
    (tmp_path / "media" / "input" / "x.md").write_text("x", encoding="utf-8")
    d = _with_source({"file": "media/input/x.md", "kind": "course"})
    assert "source.file: un curso debe ser decks/<curso>.course.json" in validate(d, cfg, root=tmp_path)
