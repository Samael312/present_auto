import json
from pathlib import Path

import pytest
from docx import Document

from engine.temario_docx import HEADERS, build_docx

FIX = Path(__file__).parent / "fixtures" / "temario_min.json"


def test_build_docx(tmp_path):
    t = json.loads(FIX.read_text(encoding="utf-8"))
    out = build_docx(t, tmp_path / "T.docx")
    assert out.is_file()
    d = Document(str(out))
    assert d.paragraphs[0].text == t["title"]
    assert d.paragraphs[1].text == t["subtitle"]
    assert len(d.tables) == 2
    assert [c.text for c in d.tables[0].rows[0].cells] == HEADERS == [
        "Unidad", "Contenido Gramatical", "Vocabulario Integrado"]
    first = d.tables[0].rows[1].cells
    assert first[0].text.startswith("Unidad 1")
    assert "Rutina diaria" in first[0].text
    assert first[1].text == "Present simple (I work)."
    assert len(d.tables[0].rows) == 3 and len(d.tables[1].rows) == 2
    assert [p.text for p in d.paragraphs if p.text.startswith("Módulo")] == [
        "Módulo 1: Rutinas", "Módulo 2: Ciudad"]


def test_build_docx_sin_intro(tmp_path):
    t = json.loads(FIX.read_text(encoding="utf-8"))
    t["intro"] = ""
    d = Document(str(build_docx(t, tmp_path / "x" / "T.docx")))
    assert len(d.tables) == 2


def _put(root):
    t = json.loads(FIX.read_text(encoding="utf-8"))
    (root / "decks" / f"{t['name']}.temario.json").write_text(json.dumps(t, ensure_ascii=False), encoding="utf-8")
    return t["name"]


def test_cli_export_temario(tmp_root, capsys):
    from engine import cli
    name = _put(tmp_root)
    assert cli.main(["export-temario", name]) == 0
    f = tmp_root / "media" / "output" / "Temarios" / name / f"{name}.docx"
    assert f.is_file() and f"OK: {f}" in capsys.readouterr().out


def test_cli_export_temario_invalido(tmp_root, capsys):
    from engine import cli
    name = _put(tmp_root)
    p = tmp_root / "decks" / f"{name}.temario.json"
    t = json.loads(p.read_text(encoding="utf-8"))
    t["level"] = "Z9"
    p.write_text(json.dumps(t), encoding="utf-8")
    assert cli.main(["export-temario", name]) == 1
    assert "FALLO en el paso: validar" in capsys.readouterr().out
    assert not (tmp_root / "media" / "output" / "Temarios").exists()


def test_cli_export_temario_pdf_sin_word(tmp_root, capsys, monkeypatch):
    from engine import cli, office
    name = _put(tmp_root)
    monkeypatch.setattr(office, "word_available", lambda: False)
    assert cli.main(["export-temario", name, "--pdf"]) == 1
    out = capsys.readouterr().out
    assert "Necesito Word para el PDF; el Word (.docx) sí está listo." in out
    assert (tmp_root / "media" / "output" / "Temarios" / name / f"{name}.docx").is_file()


class _FakeDoc:
    def __init__(self, tmp_holder):
        self.h = tmp_holder

    def ExportAsFixedFormat(self, path, fmt):
        Path(path).write_bytes(b"x")
        raise RuntimeError("falla simulada")

    def Close(self, *a):
        pass


class _FakeDocs:
    Count = 0

    def __init__(self, opened):
        self.opened = opened

    def Open(self, path, **kw):
        self.opened.update(kw)
        return _FakeDoc(None)


class _FakeApp:
    Visible = False

    def __init__(self, opened):
        self.Documents = _FakeDocs(opened)

    def Quit(self):
        pass


def test_export_docx_pdf_falla_sin_tmp(tmp_path, monkeypatch):
    import win32com.client

    from engine import office
    from engine.errors import OfficeError
    opened: dict = {}
    monkeypatch.setattr(office, "word_available", lambda: True)
    monkeypatch.setattr(win32com.client, "Dispatch", lambda prog: _FakeApp(opened))
    docx = build_docx(json.loads(FIX.read_text(encoding="utf-8")), tmp_path / "T.docx")
    pdf = tmp_path / "T.pdf"
    stale = tmp_path / "T.tmp.pdf"
    stale.write_bytes(b"viejo")
    with pytest.raises(OfficeError):
        office.export_docx_pdf(docx, pdf)
    assert not stale.exists() and not pdf.exists()
    assert opened.get("AddToRecentFiles") is False
