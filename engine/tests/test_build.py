import json
import os
from pathlib import Path

import pytest
from pptx import Presentation

from engine import build
from engine.build import build_deck
from engine.errors import BuildError

FIX = Path(__file__).parent / "fixtures"


def load_fix(name: str) -> dict:
    return json.loads((FIX / name).read_text(encoding="utf-8"))


def write_deck(root: Path, deck: dict) -> str:
    (root / "decks" / f"{deck['name']}.deck.json").write_text(
        json.dumps(deck, ensure_ascii=False), encoding="utf-8"
    )
    return deck["name"]


def all_texts(slide) -> str:
    out: list[str] = []

    def walk(shapes):
        for sh in shapes:
            if sh.shape_type == 6:  # GROUP
                walk(sh.shapes)
            elif sh.has_text_frame:
                out.append(sh.text_frame.text)
            elif getattr(sh, "has_table", False) and sh.has_table:
                out.extend(c.text_frame.text for r in sh.table.rows for c in r.cells)

    walk(slide.shapes)
    return "\n".join(out)


def test_build_min(tmp_root, cfg):
    name = write_deck(tmp_root, load_fix("deck_min.json"))
    out = build_deck(name, config=cfg, images={})
    assert out == tmp_root / "media" / "output" / name / f"{name}.pptx"
    assert out.is_file()
    assert not (out.parent / f"{name}.tmp.pptx").exists()
    prs = Presentation(str(out))
    assert len(prs.slides) == 3
    assert prs.slide_width == 12192000
    assert prs.slide_height == 6858000


def test_build_without_images_arg(tmp_root, cfg):
    name = write_deck(tmp_root, load_fix("deck_min.json"))
    assert build_deck(name, config=cfg).is_file()


def test_cover_fields(tmp_root, cfg):
    name = write_deck(tmp_root, load_fix("deck_min.json"))
    prs = Presentation(str(build_deck(name, config=cfg, images={})))
    text = all_texts(prs.slides[0])
    for s in ("Past simple", "Clase 3", "A2", "Maria Farias"):
        assert s in text
    assert "Módulo" not in text


def test_cover_module_and_teacher_from_meta(tmp_root, cfg):
    deck = load_fix("deck_min.json")
    deck["meta"].update({"module": "Módulo 1", "teacher": "Ana López"})
    name = write_deck(tmp_root, deck)
    text = all_texts(Presentation(str(build_deck(name, config=cfg, images={}))).slides[0])
    assert "Módulo 1" in text
    assert "Ana López" in text
    assert "Maria Farias" not in text


def test_validation_errors_raise_build_error(tmp_root, cfg):
    deck = load_fix("deck_min.json")
    deck["slides"] = deck["slides"][1:]  # sin cover
    name = write_deck(tmp_root, deck)
    with pytest.raises(BuildError) as e:
        build_deck(name, config=cfg, images={})
    assert "slides[0]: la primera diapositiva debe ser cover" in str(e.value)
    assert not (tmp_root / "media" / "output" / name / f"{name}.pptx").exists()


def test_unimplemented_layout(tmp_root, cfg, monkeypatch):
    monkeypatch.delitem(build.REGISTRY, "exercise")
    name = write_deck(tmp_root, load_fix("deck_full.json"))
    with pytest.raises(BuildError, match="layout 'exercise' aún no implementado"):
        build_deck(name, config=cfg, images={})


def overflow_deck() -> dict:
    deck = load_fix("deck_min.json")
    deck["name"] = "X"
    deck["slides"][1]["bullets"] = [" ".join(["walked"] * 400)]
    return deck


def test_overflow_error(tmp_root, cfg, monkeypatch):
    # el validador limita las viñetas a 20 palabras: se salta para probar el build
    monkeypatch.setattr(build, "validate_deck", lambda *a, **k: [])
    name = write_deck(tmp_root, overflow_deck())
    with pytest.raises(BuildError) as e:
        build_deck(name, config=cfg, images={})
    msg = str(e.value)
    assert "parte la diapositiva" in msg
    assert "diapositiva 2" in msg
    assert "'bullets'" in msg


def test_build_keeps_previous_on_error(tmp_root, cfg, monkeypatch):
    monkeypatch.setattr(build, "validate_deck", lambda *a, **k: [])
    name = write_deck(tmp_root, overflow_deck())
    out = tmp_root / "media" / "output" / name
    out.mkdir(parents=True)
    prev = out / f"{name}.pptx"
    prev.write_bytes(b"previous build")
    os.utime(prev, (1_000_000_000, 1_000_000_000))
    with pytest.raises(BuildError):
        build_deck(name, config=cfg, images={})
    assert prev.read_bytes() == b"previous build"
    assert prev.stat().st_mtime == 1_000_000_000
    assert not (out / f"{name}.tmp.pptx").exists()
