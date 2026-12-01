"""Reconocer un esquema de curso (tabla de unidades, bloques "Unidad N" o lista) → clases."""
import json
import zipfile

import pytest

from engine import cli
from engine.errors import EngineError
from engine.outline import parse_outline

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'


def _p(text, bold=False, br_after=None):
    rpr = "<w:rPr><w:b/></w:rPr>" if bold else ""
    extra = f"<w:br/><w:t>{br_after}</w:t>" if br_after else ""
    return f'<w:p><w:r>{rpr}<w:t xml:space="preserve">{text}</w:t>{extra}</w:r></w:p>'


def _tc(*paras):
    return "<w:tc>" + "".join(paras) + "</w:tc>"


def _tr(*cells):
    return "<w:tr>" + "".join(cells) + "</w:tr>"


def _docx(path, body):
    path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("word/document.xml", f"<w:document {W}><w:body>{body}</w:body></w:document>")
    return path


def _temario(path):
    titulo = "<w:tbl>" + _tr(_tc(_p("PROGRAMA DE INGLÉS A1", bold=True), _p("Temario Integrado"))) + "</w:tbl>"
    cab = _tr(_tc(_p("Unidad")), _tc(_p("Contenido Gramatical")), _tc(_p("Vocabulario Integrado")))
    m1 = "<w:tbl>" + cab + _tr(
        _tc(_p("Unidad 1", bold=True, br_after="Alfabeto, Saludos y Cortesía")),
        _tc(_p("Abecedario y fórmulas de cortesía.")),
        _tc(_p("Saludos (Hello, Goodbye)."))) + _tr(
        _tc(_p("Unidad 2", bold=True, br_after="Identidad y Datos Personales")),
        _tc(_p("Verbo To Be (Oraciones afirmativas).")),
        _tc(_p("Países, nacionalidades."))) + "</w:tbl>"
    m3 = "<w:tbl>" + cab + _tr(
        _tc(_p("Unidad 10", bold=True, br_after="El Hogar y Posesión")),
        _tc(_p("Verbo To Have / Have got (Oraciones afirmativas).")),
        _tc(_p("Partes de la casa (living room, kitchen)."))) + "</w:tbl>"
    body = (titulo + _p("Este documento presenta la distribución curricular.")
            + _p("Módulo 1: Fundamentos y Presentaciones", bold=True) + m1
            + _p("Módulo 3: Vida Cotidiana y Hogar", bold=True) + m3)
    return _docx(path, body)


def test_docx_table_of_units(tmp_root):
    out = parse_outline(_temario(tmp_root / "media" / "input" / "Temario.docx"))
    assert out["level"] == "A1"
    assert out["title"].startswith("PROGRAMA DE INGLÉS A1")
    assert [i["class"] for i in out["items"]] == [1, 2, 10]
    u10 = out["items"][2]
    assert u10["topic"] == "El Hogar y Posesión"
    assert u10["module"] == "Unidad 10"
    assert u10["group"] == "Módulo 3: Vida Cotidiana y Hogar"
    assert "Contenido Gramatical: Verbo To Have / Have got (Oraciones afirmativas)." in u10["notes"]
    assert "Vocabulario Integrado: Partes de la casa (living room, kitchen)." in u10["notes"]
    assert out["items"][0]["group"] == "Módulo 1: Fundamentos y Presentaciones"
    assert out["items"][0]["topic"] == "Alfabeto, Saludos y Cortesía"


def test_unit_blocks_text(tmp_root):
    f = tmp_root / "media" / "input" / "esquema.md"
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text("Curso B1\n\nUnidad 10\nEl Hogar y Posesión\n\nVerbo To Have.\nPartes de la casa (kitchen).\n\n"
                 "Unidad 11: Rutinas\nDo y Does.\n", encoding="utf-8")
    out = parse_outline(f)
    assert out["level"] == "B1"
    assert [(i["class"], i["topic"], i["module"]) for i in out["items"]] == [
        (10, "El Hogar y Posesión", "Unidad 10"), (11, "Rutinas", "Unidad 11")]
    assert out["items"][0]["notes"] == "Verbo To Have. Partes de la casa (kitchen)."


def test_simple_list(tmp_root):
    f = tmp_root / "media" / "input" / "lista.txt"
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text("- Saludos y presentaciones\n- Verbo To Be\n- Números del 1 al 100\n", encoding="utf-8")
    out = parse_outline(f)
    assert [(i["class"], i["topic"]) for i in out["items"]] == [(1, "Saludos y presentaciones"), (2, "Verbo To Be"), (3, "Números del 1 al 100")]
    assert out["level"] is None


def test_nothing_found(tmp_root):
    f = tmp_root / "media" / "input" / "nada.md"
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text("Un párrafo largo sin estructura de curso que no dice nada útil.\n", encoding="utf-8")
    with pytest.raises(EngineError, match="no reconozco"):
        parse_outline(f)


def test_cli_outline_prints_json(tmp_root, capsys):
    f = _temario(tmp_root / "media" / "input" / "Temario.docx")
    assert cli.main(["outline", str(f)]) == 0
    out = json.loads(capsys.readouterr().out)
    assert len(out["items"]) == 3


def test_docx_br_inside_cell_keeps_words_apart(tmp_root):
    from engine.extract import _docx_lines
    lines = _docx_lines(_temario(tmp_root / "media" / "input" / "T.docx"))
    assert any("Unidad 10 — El Hogar y Posesión" in l for l in lines)
