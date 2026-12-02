import re
import json

import pytest

from engine import paths
from engine.errors import EngineError


def test_safe_name():
    assert paths.safe_name("English Idioms.pdf") == "English_Idioms"
    assert paths.safe_name("Clase 3: Pasado ñandú") == "Clase_3_Pasado_nandu"
    assert re.fullmatch(r"[A-Za-z0-9_-]{1,120}", paths.safe_name("a" * 300 + " ñ!"))
    with pytest.raises(EngineError):
        paths.safe_name("")


def test_path_helpers_do_not_create(tmp_root):
    assert paths.deck_path("x") == tmp_root / "decks" / "x.deck.json"
    out = paths.output_dir("x")
    assert out == tmp_root / "media" / "output" / "x"
    assert paths.work_dir("x") == tmp_root / "media" / "work" / "x"
    assert not out.exists()
    assert paths.ensure_dir(out) == out
    assert out.is_dir()


def test_constants():
    assert paths.IMAGE_CACHE.parts[-3:] == ("media", "cache", "images")
    assert paths.FONTS_DIR.parts[-2:] == ("assets", "fonts")


@pytest.mark.parametrize("s,expected", [
    ("Past simple vs. present perfect", "Past_simple_vs_present_perfect"),
    ("Unit 2.1 Food", "Unit_2_1_Food"),
    ("A.B", "A_B"),
    ("plantilla.potx", "plantilla"),
    ("guion.md", "guion"),
    ("notas.txt", "notas"),
])
def test_safe_name_only_strips_file_extensions(s, expected):
    assert paths.safe_name(s) == expected


def test_windows_name():
    assert paths.windows_name('Módulo 3: Vida "Cotidiana"') == "Módulo 3 - Vida Cotidiana"
    assert paths.windows_name("El Hogar / Posesión?.") == "El Hogar - Posesión"
    assert paths.windows_name("CON") == "_CON"


def _course(root, name, items, mtime):
    import os
    p = root / "decks" / f"{name}.course.json"
    p.write_text(json.dumps({"version": 1, "name": name, "items": items}), encoding="utf-8")
    os.utime(p, (mtime, mtime))


def test_output_dir_of_course_class(tmp_root):
    _course(tmp_root, "Viejo", [{"deck": "U1", "group": "Otro"}], 1000)
    _course(tmp_root, "Curso", [{"deck": "U1", "group": "Módulo 1: Base"}, {"deck": "U2"}], 2000)
    out = tmp_root / "media" / "output"
    assert paths.output_dir("U1") == out / "Curso" / "Módulo 1 - Base" / "U1"  # gana el curso más reciente
    assert paths.output_dir("U2") == out / "Curso" / "Sin módulo" / "U2"
    assert paths.output_dir("Suelto") == out / "Suelto"
