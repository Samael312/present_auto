import json
import os
from pathlib import Path

import pytest

from engine import build, cli, office
from engine.errors import OfficeUnavailable

FIX = Path(__file__).parent / "fixtures"


def put(root: Path, fixture="deck_min.json", mutate=None) -> str:
    deck = json.loads((FIX / fixture).read_text(encoding="utf-8"))
    if mutate:
        mutate(deck)
    (root / "decks" / f"{deck['name']}.deck.json").write_text(
        json.dumps(deck, ensure_ascii=False), encoding="utf-8")
    return deck["name"]


def test_cli_validate_ok_and_fail(tmp_root, capsys):
    name = put(tmp_root)
    assert cli.main(["validate", name]) == 0
    assert "OK" in capsys.readouterr().out

    def bad(d):
        d["slides"][0]["layout"] = "text"
    put(tmp_root, mutate=bad)
    assert cli.main(["validate", name]) == 1
    out = capsys.readouterr().out
    assert "slides[0]" in out
    assert "FALLO en el paso: validar" in out
    assert "Traceback" not in out


def test_cli_missing_deck(tmp_root, capsys):
    assert cli.main(["validate", "NOPE"]) == 1
    out = capsys.readouterr().out
    assert "No existe el plan" in out and "FALLO en el paso: validar" in out


def test_cli_build(tmp_root, capsys, monkeypatch):
    name = put(tmp_root)
    monkeypatch.setattr(cli, "resolve_deck_images", lambda *a, **k: {})
    assert cli.main(["build", name]) == 0
    assert (tmp_root / "media" / "output" / name / f"{name}.pptx").is_file()
    assert "== construir ==" in capsys.readouterr().out


def test_cli_no_powerpoint(tmp_root, capsys, monkeypatch):
    name = put(tmp_root)
    monkeypatch.setattr(cli, "resolve_deck_images", lambda *a, **k: {})
    monkeypatch.setattr(office, "powerpoint_available", lambda: False)
    assert cli.main(["preview", name]) == 1
    out = capsys.readouterr().out
    assert (tmp_root / "media" / "output" / name / f"{name}.pptx").is_file()
    assert "PowerPoint no está disponible" in out
    assert "FALLO en el paso: preview" in out
    assert cli.main(["export", name]) == 1
    assert "FALLO en el paso: exportar" in capsys.readouterr().out


def test_cli_extract_error(tmp_root, capsys):
    assert cli.main(["extract", str(tmp_root / "nada.pdf")]) == 1
    out = capsys.readouterr().out
    assert "no existe el archivo" in out and "FALLO en el paso: extraer" in out


def test_locked_output(tmp_root, cfg, monkeypatch):
    name = put(tmp_root)
    first = build.build_deck(name, config=cfg, images={})
    before = first.read_bytes()

    def boom(*a, **k):
        raise PermissionError(13, "en uso")
    monkeypatch.setattr(os, "replace", boom)
    with pytest.raises(build.OfficeError, match=f"cierra {name}.pptx en PowerPoint"):
        build.build_deck(name, config=cfg, images={})
    assert first.read_bytes() == before
    assert not (first.parent / f"{name}.tmp.pptx").exists()


def test_locked_pdf(tmp_root, cfg, monkeypatch):
    pptx = tmp_root / "a.pptx"
    pptx.write_bytes(b"x")
    pdf = tmp_root / "a.pdf"
    pdf.write_bytes(b"old")

    class Pres:
        class Slides:
            Count = 1
        def SaveAs(self, p, fmt):
            Path(p).write_bytes(b"new")
        def Close(self):
            pass

    from contextlib import contextmanager

    @contextmanager
    def fake(_):
        yield Pres()
    monkeypatch.setattr(office, "_presentation", fake)

    def boom(*a, **k):
        raise PermissionError(13, "en uso")
    monkeypatch.setattr(os, "replace", boom)
    with pytest.raises(office.OfficeError, match="cierra a.pdf en PowerPoint"):
        office.export_pdf(pptx, pdf)
    assert pdf.read_bytes() == b"old"
    assert not (tmp_root / "a.tmp.pdf").exists()


def test_verify_reports_fonts(tmp_root, capsys, monkeypatch):
    monkeypatch.setattr(cli, "_installed_font_files", lambda: set())
    monkeypatch.setattr(cli.paths, "FONTS_DIR", Path(__file__).resolve().parents[2] / "assets" / "fonts")
    rc = cli.main(["verify"])
    out = capsys.readouterr().out
    assert rc == 1
    assert "clic derecho" in out and "Poppins-ExtraBold.ttf" in out


def test_export_page_mismatch_keeps_old_pdf(tmp_root, capsys, monkeypatch):
    from contextlib import contextmanager
    name = put(tmp_root)
    monkeypatch.setattr(cli, "resolve_deck_images", lambda *a, **k: {})
    out = tmp_root / "media" / "output" / name
    out.mkdir(parents=True, exist_ok=True)
    (out / f"{name}.pdf").write_bytes(b"old")

    class Pres:
        class Slides:
            Count = 3

        def SaveAs(self, p, fmt):
            Path(p).write_bytes(b"new")

    @contextmanager
    def fake(_):
        yield Pres()
    monkeypatch.setattr(office, "_presentation", fake)
    monkeypatch.setattr(cli, "_pdf_pages", lambda p: 99)
    assert cli.main(["export", name]) == 1
    text = capsys.readouterr().out
    assert "el PDF tiene 99 páginas" in text and "FALLO en el paso: exportar" in text
    assert (out / f"{name}.pdf").read_bytes() == b"old"
    assert not (out / f"{name}.tmp.pdf").exists()


def test_warnings_printed_once(tmp_root, capsys, monkeypatch):
    from engine.images import ImageResult
    deck_name = put(tmp_root)
    res = {(0, -1): ImageResult(None, None, None, "sin imagen X")}
    monkeypatch.setattr(cli, "resolve_deck_images", lambda *a, **k: res)
    cli.main(["build", deck_name])
    cap = capsys.readouterr()
    assert (cap.out + cap.err).count("sin imagen X") == 1


def test_console_output_is_utf8(tmp_root, monkeypatch):
    """En Windows con tubería la consola sale en cp1252 → mojibake; main fuerza UTF-8."""
    import io
    import sys
    buf = io.BytesIO()
    out = io.TextIOWrapper(buf, encoding="cp1252", newline="\n")
    monkeypatch.setattr(sys, "stdout", out)
    monkeypatch.setattr(sys, "stderr", io.TextIOWrapper(io.BytesIO(), encoding="cp1252"))
    assert cli.main(["validate", "NOPE"]) == 1
    assert sys.stdout.encoding.lower().replace("-", "") == "utf8"
    sys.stdout.flush()
    text = buf.getvalue().decode("utf-8")
    assert "plan de presentación" in text and "FALLO en el paso: validar" in text
