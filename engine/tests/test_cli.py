import json
import os
from pathlib import Path

import pytest

from engine import build, cli, office, paths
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


# ---- cursos (fase 2)
def put_course(root: Path, mutate=None) -> None:
    c = {
        "version": 1, "name": "C", "source": None,
        "meta": {"level": "A1"},
        "items": [
            {"class": 1, "topic": "To have", "notes": "", "deck": "C_01"},
            {"class": 2, "topic": "La casa", "notes": "", "deck": "C_02"},
        ],
    }
    if mutate:
        mutate(c)
    (root / "decks" / "C.course.json").write_text(json.dumps(c, ensure_ascii=False), encoding="utf-8")


def test_cli_validate_course_ok(tmp_root, capsys):
    put_course(tmp_root)
    assert cli.main(["validate-course", "C"]) == 0
    out = capsys.readouterr().out
    assert "== validar curso ==" in out and "OK" in out


def test_cli_validate_course_errors(tmp_root, capsys):
    put_course(tmp_root, lambda c: c["items"][1].update(deck="C_01"))
    assert cli.main(["validate-course", "C"]) == 1
    out = capsys.readouterr().out
    assert "- items[1].deck: repetido" in out
    assert "FALLO en el paso: validar curso" in out


def test_cli_course_table(tmp_root, capsys):
    put_course(tmp_root)
    (tmp_root / "decks" / "C_01.deck.json").write_text("{}", encoding="utf-8")
    assert cli.main(["course", "C"]) == 0
    out = capsys.readouterr().out
    assert "== curso ==" in out
    line1 = next(l for l in out.splitlines() if "C_01" in l and "Siguiente" not in l)
    assert "1" in line1 and "To have" in line1 and "plan" in line1
    line2 = next(l for l in out.splitlines() if "C_02" in l)
    assert "La casa" in line2 and "pendiente" in line2
    assert "Siguiente: clase 1 (C_01, plan)" in out


def test_cli_course_done(tmp_root, capsys):
    put_course(tmp_root)
    for d in ("C_01", "C_02"):
        (tmp_root / "decks" / f"{d}.deck.json").write_text("{}", encoding="utf-8")
        out_dir = paths.output_dir(d)
        out_dir.mkdir(parents=True)
        (out_dir / f"{d}.pdf").write_text("x", encoding="utf-8")
    assert cli.main(["course", "C"]) == 0
    assert "Curso terminado" in capsys.readouterr().out


def test_cli_course_accepts_filename(tmp_root, capsys):
    put_course(tmp_root)
    assert cli.main(["course", "decks/C.course.json"]) == 0


def test_cli_course_missing(tmp_root, capsys):
    assert cli.main(["course", "X"]) == 1
    assert "no existe el curso decks/X.course.json" in capsys.readouterr().out


def _stale_content(root: Path, name: str) -> None:
    w = root / "media" / "work" / name
    w.mkdir(parents=True, exist_ok=True)
    (w / "content.json").write_text(json.dumps({"keyTerms": ["zzz nowhere"]}), encoding="utf-8")


def test_cli_validate_ignores_stale_content_without_source(tmp_root, capsys):
    name = put(tmp_root)  # deck_min: source null
    _stale_content(tmp_root, name)
    assert cli.main(["validate", name]) == 0


def test_cli_validate_uses_content_for_script(tmp_root, capsys):
    name = put(tmp_root, mutate=lambda d: d.update(source={"file": "media/input/g.md", "kind": "script"}))
    _stale_content(tmp_root, name)
    assert cli.main(["validate", name]) == 1
    assert "zzz nowhere" in capsys.readouterr().out


def test_cli_progress_file(tmp_root, capsys):
    name = put(tmp_root)
    assert cli.main(["images", name]) == 0
    prog = json.loads((tmp_root / "media" / "work" / name / "progress.json").read_text(encoding="utf-8"))
    assert prog["cmd"] == "images"
    assert prog["paso"] == "fin" and prog["ok"] is True
    assert "t" in prog

    def bad(d):
        d["slides"][0]["layout"] = "text"
    put(tmp_root, mutate=bad)
    assert cli.main(["images", name]) == 1
    prog = json.loads((tmp_root / "media" / "work" / name / "progress.json").read_text(encoding="utf-8"))
    assert prog["paso"] == "fin" and prog["ok"] is False


def _sobras(root: Path):
    w = root / "media" / "work" / "Viejo"
    w.mkdir(parents=True)
    (w / "a.txt").write_text("x", encoding="utf-8")
    (root / "decks" / "Huerfano.log").write_text("log", encoding="utf-8")
    return w


def test_limpiar_sin_si_no_toca(tmp_root, capsys, monkeypatch):
    from engine import papelera
    w = _sobras(tmp_root)
    llamadas = []
    monkeypatch.setattr(papelera, "mover", lambda rutas, **kw: llamadas.append(list(rutas)))
    assert cli.main(["limpiar"]) == 0
    out = capsys.readouterr().out
    assert "== limpiar ==" in out
    assert "media/work/Viejo" in out
    assert "Total:" in out
    assert "Sin --si no he tocado nada." in out
    assert llamadas == []
    assert (w / "a.txt").exists() and (tmp_root / "decks" / "Huerfano.log").exists()


def test_limpiar_si_manda_a_papelera_en_orden(tmp_root, capsys, monkeypatch):
    from engine import papelera
    w = _sobras(tmp_root)
    llamadas = []
    monkeypatch.setattr(papelera, "mover", lambda rutas, **kw: llamadas.append(list(rutas)))
    assert cli.main(["limpiar", "--si"]) == 0
    assert llamadas == [[w, tmp_root / "decks" / "Huerfano.log"]]
    assert "Enviado a la papelera." in capsys.readouterr().out


def test_limpiar_si_nada_no_llama_mover(tmp_root, capsys, monkeypatch):
    from engine import papelera
    monkeypatch.setattr(papelera, "mover", lambda *a, **k: pytest.fail("no debe llamarse"))
    assert cli.main(["limpiar", "--si"]) == 0
    out = capsys.readouterr().out
    assert "Total: 0.0 MB" in out and "No hay nada que limpiar." in out


def test_limpiar_si_fallo_de_papelera(tmp_root, capsys, monkeypatch):
    from engine import papelera
    from engine.errors import EngineError
    _sobras(tmp_root)

    def malo(rutas, **kw):
        raise EngineError("no pude")
    monkeypatch.setattr(papelera, "mover", malo)
    assert cli.main(["limpiar", "--si"]) == 1
    out = capsys.readouterr().out
    assert "no pude" in out and "FALLO en el paso: limpiar" in out
