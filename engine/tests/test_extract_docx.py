"""Extracción de guiones/esquemas Word (.docx) a content.json."""
import zipfile

import pytest

from engine.errors import EngineError
from engine.extract import extract

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'


def _p(text, style=None, ilvl=None, bold=False):
    ppr = ""
    if style or ilvl is not None:
        ppr = "<w:pPr>"
        if style:
            ppr += f'<w:pStyle w:val="{style}"/>'
        if ilvl is not None:
            ppr += f'<w:numPr><w:ilvl w:val="{ilvl}"/><w:numId w:val="1"/></w:numPr>'
        ppr += "</w:pPr>"
    rpr = "<w:rPr><w:b/></w:rPr>" if bold else ""
    return f"<w:p>{ppr}<w:r>{rpr}<w:t xml:space=\"preserve\">{text}</w:t></w:r></w:p>"


def _docx(path, body):
    path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("word/document.xml", f"<w:document {W}><w:body>{body}</w:body></w:document>")
    return path


def test_docx_headings_lists_bold_tables(tmp_root):
    tabla = ("<w:tbl>"
             "<w:tr><w:tc>" + _p("English") + "</w:tc><w:tc>" + _p("Español") + "</w:tc></w:tr>"
             "<w:tr><w:tc>" + _p("fridge") + "</w:tc><w:tc>" + _p("nevera") + "</w:tc></w:tr>"
             "</w:tbl>")
    body = (_p("Unidad 10", style="Title")
            + _p("Have got", style="Heading1")
            + _p("Usamos have got para posesión.")
            + "<w:p><w:r><w:t>Palabra: </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>kitchen</w:t></w:r></w:p>"
            + _p("I have got a sofa.", ilvl=0)
            + _p("She has got a bed.", ilvl=1)
            + _p("Vocabulario", style="Ttulo2")
            + tabla)
    src = _docx(tmp_root / "media" / "input" / "guion.docx", body)
    data = extract(src)
    assert data["kind"] == "script"
    textos = [[(t["text"], t["level"]) for t in p["texts"]] for p in data["pages"]]
    assert textos[0] == [("Unidad 10", 0)]
    assert textos[1] == [("Have got", 0), ("Usamos have got para posesión.", 1), ("Palabra: kitchen", 1),
                         ("I have got a sofa.", 2), ("She has got a bed.", 3)]
    assert textos[2] == [("Vocabulario", 0)]
    assert data["pages"][2]["tables"] == [[["English", "Español"], ["fridge", "nevera"]]]
    assert "kitchen" in data["keyTerms"]
    assert "fridge" in data["keyTerms"]


def test_docx_corrupto(tmp_root):
    src = tmp_root / "media" / "input" / "malo.docx"
    src.parent.mkdir(parents=True, exist_ok=True)
    src.write_bytes(b"no es un zip")
    with pytest.raises(EngineError, match="Word"):
        extract(src)


def test_docx_vacio(tmp_root):
    src = _docx(tmp_root / "media" / "input" / "vacio.docx", "")
    with pytest.raises(EngineError, match="vacío"):
        extract(src)
