import copy
import json
from pathlib import Path

import pytest

from engine import cli, paths, temario
from engine.errors import EngineError

FIX = Path(__file__).parent / "fixtures" / "temario_min.json"
NAME = "Temario_Ingles_A2"


def base_t() -> dict:
    return json.loads(FIX.read_text(encoding="utf-8"))


def put(root, name, level, **extra):
    t = {**base_t(), "name": name, "level": level, **extra}
    (root / "decks" / f"{name}.temario.json").write_text(json.dumps(t, ensure_ascii=False), encoding="utf-8")
    return t


def check(root, mutate=None):
    t = copy.deepcopy(base_t())
    if mutate:
        mutate(t)
    return temario.validate_temario(t, name=NAME, root=root)


def test_valid(tmp_root):
    assert check(tmp_root) == []
    t = base_t()
    assert [(m["id"], u["id"]) for m, u in temario.units(t)] == [("m1", "u1"), ("m1", "u2"), ("m2", "u3")]


def test_valid_optional_fields(tmp_root):
    def m(t):
        t["idsUsados"] = ["m3", "u9"]
        t["brief"] = {"texto": "x"}
        del t["variant"]
        t["modules"][1]["units"] = []
        t["updated"] = "2026-12-07T10:00:00+00:00"
    assert check(tmp_root, m) == []


def test_base_rules(tmp_root):
    put(tmp_root, "Temario_Ingles_A1", "A1")
    put(tmp_root, "Otro_A1", "A1")
    put(tmp_root, "Temario_Ingles_A2b", "A2")
    assert check(tmp_root, lambda t: t.update(base=["Temario_Ingles_A1"])) == []
    assert check(tmp_root, lambda t: t.update(base=["Temario_Ingles_A2b"])) == [
        "base[0]: debe ser de un nivel menor que A2"]
    assert check(tmp_root, lambda t: t.update(base=["Temario_Ingles_A1", "Otro_A1"])) == [
        "base[1]: ya hay otro temario base de nivel A1 (base[0])"]
    assert check(tmp_root, lambda t: t.update(base=["Nada"])) == ["base[0]: no existe el temario 'Nada'"]


def test_top_level_errors(tmp_root):
    def m(t):
        t.update(version=2, name="X", level="Z9", variant="v" * 41, title="", intro=3, updated="ayer", brief=[],
                 idsUsados=["x1"])
    out = "\n".join(check(tmp_root, m))
    for k in ("version:", "name:", "level:", "variant:", "title:", "intro:", "updated:", "brief:", "idsUsados:"):
        assert k in out


def test_version_true_rejected(tmp_root):
    assert check(tmp_root, lambda t: t.update(version=True)) == ["version: debe ser 1"]


def test_unit_errors(tmp_root):
    def m(t):
        t["modules"][0]["units"][1]["number"] = 5
    assert check(tmp_root, m) == ["modules[0].units[1].number: debe ser 2"]

    def ids(t):
        t["modules"][1]["id"] = "m1"
        t["modules"][1]["units"][0]["id"] = "u1"
    out = check(tmp_root, ids)
    assert "modules[1].id: repetido" in out and "modules[1].units[0].id: repetido" in out

    def bad(t):
        u = t["modules"][0]["units"][0]
        u.update(id="x", title="t" * 121, grammar="g" * 1501, vocabulary=3)
        t["modules"][0]["title"] = " "
    out = "\n".join(check(tmp_root, bad))
    for k in ("units[0].id", "units[0].title", "units[0].grammar", "units[0].vocabulary", "modules[0].title"):
        assert k in out


def test_unit_limits(tmp_root):
    def many(t):
        t["modules"] = [{"id": "m1", "title": "M", "units": [
            {"id": f"u{i}", "number": i, "title": "T", "grammar": "", "vocabulary": ""} for i in range(1, 42)]}]
    assert check(tmp_root, many) == ["modules: el temario debe tener entre 1 y 40 unidades (tiene 41)"]
    assert check(tmp_root, lambda t: t.update(modules=[])) == ["modules: debe tener al menos un módulo"]
    assert check(tmp_root, lambda t: [m.update(units=[]) for m in t["modules"]])[0].startswith("modules:")


def test_load_and_cli(tmp_root, capsys):
    with pytest.raises(EngineError):
        temario.load_temario("Nada")
    put(tmp_root, NAME, "A2")
    assert temario.load_temario(NAME)["name"] == NAME
    assert cli.main(["validate-temario", NAME]) == 0
    assert "OK" in capsys.readouterr().out
    put(tmp_root, NAME, "A2", version=3)
    assert cli.main(["validate-temario", f"decks/{NAME}.temario.json"]) == 1
    assert "version: debe ser 1" in capsys.readouterr().out


def test_paths(tmp_root):
    assert paths.temario_path("T") == tmp_root / "decks" / "T.temario.json"
    assert paths.revision_path("T") == tmp_root / "decks" / "T.revision.json"
    assert paths.temario_output_dir("T") == tmp_root / "media" / "output" / "Temarios" / "T"


FIX_MD = Path(__file__).parent / "fixtures" / "temario_a1.md"
WORD = paths.ROOT / "media" / "input" / "Temario_Ingles_A1_Integrado.docx"


def test_import_md(tmp_root):
    t = temario.import_temario(FIX_MD, "T_A1", None)
    assert t["title"] == "PROGRAMA DE INGLÉS A1" and t["subtitle"] == "Temario Integrado"
    assert t["intro"].startswith("Este documento") and t["level"] == "A1" and t["base"] == []
    assert [m["id"] for m in t["modules"]] == ["m1", "m2"]
    assert [len(m["units"]) for m in t["modules"]] == [2, 1]
    u = t["modules"][0]["units"][0]
    assert (u["id"], u["number"], u["title"]) == ("u1", 1, "Alfabeto y Saludos")
    assert u["grammar"] == "Abecedario y cortesía." and u["vocabulary"] == "Hello, Goodbye."
    assert temario.validate_temario(t, name="T_A1", root=tmp_root) == []


def test_import_level_and_plain_list(tmp_root, tmp_path):
    f = tmp_path / "lista.txt"
    f.write_text("Mi programa\n- Saludos\n- Familia\n", encoding="utf-8")
    with pytest.raises(EngineError, match="No sé el nivel"):
        temario.import_temario(f, "T", None)
    t = temario.import_temario(f, "T", "B1")
    assert t["subtitle"] == "Nivel B1"
    assert len(t["modules"]) == 1 and t["modules"][0]["title"] == "Módulo 1"
    assert t["modules"][0]["units"][1]["grammar"] == "" and t["modules"][0]["units"][1]["vocabulary"] == ""
    assert temario.validate_temario(t, name="T", root=tmp_root) == []


def test_import_cli(tmp_root, capsys):
    assert cli.main(["import-temario", str(FIX_MD), "--name", "T_A1"]) == 0
    out = capsys.readouterr().out.strip().splitlines()
    assert out[-2].startswith("OK:")
    assert json.loads(out[-1]) == {"name": "T_A1", "level": "A1", "modules": 2, "units": 3}
    assert paths.temario_path("T_A1").is_file()
    assert cli.main(["import-temario", str(FIX_MD), "--name", "T_A1"]) == 1
    assert "Ya existe el temario T_A1" in capsys.readouterr().out


@pytest.mark.skipif(not WORD.is_file(), reason="no está el Word real")
def test_import_real_word(tmp_root):
    t = temario.import_temario(WORD, "Real", None)
    assert len(t["modules"]) == 6 and len(temario.units(t)) == 21
    assert t["modules"][0]["units"][0]["title"] == "Alfabeto, Saludos y Cortesía"
    assert temario.validate_temario(t, name="Real", root=tmp_root) == []
