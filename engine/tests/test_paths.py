import re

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
