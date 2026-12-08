import json
import re
import time

import pytest

from engine import limpiar, papelera
from engine.errors import EngineError
from engine.images import _key


def _rel(tmp_root, g):
    return sorted(p.relative_to(tmp_root).as_posix() for p in g["rutas"])


def _por_grupo(tmp_root, grupos):
    return {g["grupo"]: _rel(tmp_root, g) for g in grupos}


def test_imagen_usada_se_queda_y_la_otra_se_va(tmp_root, cfg):
    c = cfg.images
    k = _key("openai", c.model, c.style, "a cat")
    (tmp_root / "decks" / "X.deck.json").write_text(
        json.dumps({"slides": [{"image": {"prompt": "a cat"}}]}), encoding="utf-8")
    cache = tmp_root / "media" / "cache" / "images"
    for n in (f"{k}.png", f"{k}.json", "viejo.png", "viejo.json", "suelto.png", ".gitkeep"):
        (cache / n).write_bytes(b"xx")
    grupos, avisos = limpiar.candidatos(tmp_root, cfg)
    assert _por_grupo(tmp_root, grupos) == {limpiar.G_CACHE: [
        "media/cache/images/suelto.png", "media/cache/images/viejo.json", "media/cache/images/viejo.png"]}
    assert grupos[0]["bytes"] == 6 and avisos == []


def test_deck_roto_no_toca_la_cache(tmp_root, cfg):
    (tmp_root / "decks" / "X.deck.json").write_text("{", encoding="utf-8")
    (tmp_root / "media" / "cache" / "images" / "viejo.png").write_bytes(b"x")
    grupos, avisos = limpiar.candidatos(tmp_root, cfg)
    assert not any(g["grupo"].startswith("imágenes") for g in grupos)
    assert any("X.deck.json" in a and "no toco la caché" in a for a in avisos)


def test_copias_input_misma_extension(tmp_root, cfg):
    i = tmp_root / "media" / "input"
    i.mkdir(parents=True)
    (i / "a.docx").write_bytes(b"1")
    (i / "a_2.docx").write_bytes(b"1")
    (i / "a.md").write_bytes(b"2")
    (i / "a.txt").write_bytes(b"2")
    (i / ".gitkeep").write_bytes(b"")
    grupos, _ = limpiar.candidatos(tmp_root, cfg)
    assert _por_grupo(tmp_root, grupos) == {limpiar.G_COPIAS: ["media/input/a_2.docx"]}


def test_copias_solo_docx_pdf_md_txt(tmp_root, cfg):
    i = tmp_root / "media" / "input"
    i.mkdir(parents=True)
    for n in ("p.pptx", "p_2.pptx", "f.png", "f_2.png", "b.pdf", "b_2.pdf"):
        (i / n).write_bytes(b"z" + n[0].encode())
    grupos, _ = limpiar.candidatos(tmp_root, cfg)
    assert _por_grupo(tmp_root, grupos) == {limpiar.G_COPIAS: ["media/input/b_2.pdf"]}


def test_copias_nunca_quita_la_que_usa_un_estado(tmp_root, cfg):
    i = tmp_root / "media" / "input"
    i.mkdir(parents=True)
    for n in ("t.docx", "t_2.docx", "t_3.docx", "plan.pdf", "plan_x.pdf"):
        (i / n).write_bytes(b"A" if n.startswith("t") else b"B")
    d = tmp_root / "decks"
    _estado(d, "D1", "listo", archivo="media/input/t_2.docx")
    _estado(d, "D2", "listo", plantilla=str(i / "plan_x.pdf"))
    for n in ("D1", "D2"):
        (d / f"{n}.deck.json").write_text(json.dumps({"slides": []}), encoding="utf-8")
    grupos, _ = limpiar.candidatos(tmp_root, cfg)
    assert _por_grupo(tmp_root, grupos) == {limpiar.G_COPIAS: [
        "media/input/plan.pdf", "media/input/t.docx", "media/input/t_3.docx"]}


def test_copia_que_no_se_puede_leer_se_salta_con_aviso(tmp_root, cfg, monkeypatch):
    i = tmp_root / "media" / "input"
    i.mkdir(parents=True)
    for n in ("a.docx", "a_2.docx", "b.docx"):
        (i / n).write_bytes(b"1")
    real = open

    def abrir(f, *a, **k):
        if str(f).endswith("a.docx") and "rb" in a:
            raise PermissionError("bloqueado")
        return real(f, *a, **k)
    monkeypatch.setattr("builtins.open", abrir)
    grupos, avisos = limpiar.candidatos(tmp_root, cfg)
    assert _por_grupo(tmp_root, grupos) == {limpiar.G_COPIAS: ["media/input/a_2.docx"]}  # a.docx ni se compara
    assert avisos == ["No pude leer media/input/a.docx (¿está abierto?): no lo comparo."]


def _estado(d, n, fase, **entrada):
    (d / f"{n}.estado.json").write_text(json.dumps({"fase": fase, "entrada": entrada}), encoding="utf-8")


def test_estado_de_curso_no_es_huerfano(tmp_root, cfg):
    d = tmp_root / "decks"
    (d / "C.course.json").write_text("{}", encoding="utf-8")
    (d / "C.estado.json").write_text("{}", encoding="utf-8")
    (d / "V.deck.json").write_text(json.dumps({"slides": []}), encoding="utf-8")
    (d / "V.log").write_text("x", encoding="utf-8")
    _estado(d, "Z", "listo")
    (d / "Z.log").write_text("x", encoding="utf-8")
    grupos, _ = limpiar.candidatos(tmp_root, cfg)
    assert _por_grupo(tmp_root, grupos) == {limpiar.G_ESTADO: ["decks/Z.estado.json", "decks/Z.log"]}


def test_estado_sin_plan_todavia_no_es_huerfano(tmp_root, cfg):
    d = tmp_root / "decks"
    _estado(d, "Curso", "estructura")  # curso aún sin course.json
    (d / "Curso.log").write_text("x", encoding="utf-8")
    for fase in ("nueva", "en_cola", "estructurando", "planificando", "error", "necesita_accion", "interrumpido"):
        _estado(d, f"D_{fase}", fase)
    _estado(d, "Hecho", "listo")
    (d / "Roto.estado.json").write_text("{", encoding="utf-8")
    (d / "Suelto.log").write_text("x", encoding="utf-8")
    grupos, _ = limpiar.candidatos(tmp_root, cfg)
    assert _por_grupo(tmp_root, grupos) == {limpiar.G_ESTADO: [
        "decks/Hecho.estado.json", "decks/Roto.estado.json", "decks/Suelto.log"]}


def test_work_de_presentacion_en_marcha_no_se_toca(tmp_root, cfg):
    w = tmp_root / "media" / "work"
    d = tmp_root / "decks"
    for n, fase in (("Plan", "planificando"), ("Rev", "revision"), ("Listo", "listo"),
                    ("Err", "error"), ("Int", "interrumpido")):
        (w / n).mkdir()
        _estado(d, n, fase)
        (d / f"{n}.deck.json").write_text(json.dumps({"slides": []}), encoding="utf-8")
    (w / "Suelta").mkdir()
    grupos, avisos = limpiar.candidatos(tmp_root, cfg)
    assert _por_grupo(tmp_root, grupos) == {limpiar.G_WORK: [
        "media/work/Err", "media/work/Int", "media/work/Listo", "media/work/Suelta"]}
    assert "Hay una presentación en marcha o recién terminada (Plan): no toco su carpeta temporal." in avisos
    assert any("(Rev)" in a for a in avisos)
    assert not any("Cierra la web" in a for a in avisos)


def test_work_en_marcha_no_se_toca(tmp_root, cfg):
    w = tmp_root / "media" / "work"
    (w / "vivo").mkdir()
    (w / "vivo" / "progress.json").write_text(json.dumps({"t": time.time()}), encoding="utf-8")
    (w / "viejo").mkdir()
    (w / "viejo" / "progress.json").write_text(json.dumps({"t": time.time() - 3600}), encoding="utf-8")
    (w / "viejo" / "a.png").write_bytes(b"abc")
    grupos, avisos = limpiar.candidatos(tmp_root, cfg)
    assert _por_grupo(tmp_root, grupos) == {limpiar.G_WORK: ["media/work/viejo"]}
    assert grupos[0]["bytes"] > 3
    assert avisos == ["Hay una presentación en marcha o recién terminada (vivo): no toco su carpeta temporal."]


def test_gitkeep_nunca(tmp_root, cfg):
    (tmp_root / "media" / "work" / ".gitkeep").write_bytes(b"")
    (tmp_root / "media" / "cache" / "images" / ".gitkeep").write_bytes(b"")
    assert limpiar.candidatos(tmp_root, cfg) == ([], [])


def test_mover_falla_con_mensaje(tmp_path):
    f = tmp_path / "a.pptx"
    f.write_bytes(b"x")
    with pytest.raises(EngineError, match="Cierra «a.pptx»"):
        papelera.mover([f], correr=lambda a, i: (1, f"FALLO\t{f}\tbeing used"))


def test_mover_script_ascii_una_linea_y_sin_existentes(tmp_path):
    f = tmp_path / "ñandú 'x'.txt"
    f.write_bytes(b"x")
    vistos = []
    papelera.mover([f, tmp_path / "no_existe"], correr=lambda a, i: vistos.append((a, i)) or (0, ""))
    (args, script), = vistos
    assert args[-2:] == ["-Command", "-"]
    assert script.isascii() and "[char]241" in script and "''x''" in script
    assert "no_existe" not in script and script.count("foreach") == 1
    assert re.search(r"DeleteDirectory\([^)]*'SendToRecycleBin'\)", script)
    assert re.search(r"DeleteFile\([^)]*'SendToRecycleBin'\)", script)


_GB = 1024 ** 3


def test_cabe_en_papelera_hasta_5_por_ciento_en_disco_fijo():
    def cabe(tam, tipo=3, total=1000):
        return papelera.cabe_en_papelera("C:\\x", tipo=lambda r: tipo, tamano=lambda p: tam, total=lambda r: total)
    assert cabe(50) is True
    assert cabe(51) is False
    assert cabe(1, tipo=2) is False  # extraíble
    assert cabe(1, tipo=4) is False  # unidad de red
    assert papelera.cabe_en_papelera("\\\\servidor\\c\\x", tipo=lambda r: 3, tamano=lambda p: 1,
                                     total=lambda r: _GB) is False


def test_cabe_en_papelera_real_archivo_pequeno(tmp_path):
    f = tmp_path / "a.txt"
    f.write_bytes(b"x" * 10)
    (tmp_path / "sub").mkdir()
    (tmp_path / "sub" / "b.txt").write_bytes(b"y" * 5)
    assert papelera._tamano(str(tmp_path)) == 15
    assert papelera.cabe_en_papelera(str(f)) is True


def test_mover_no_borra_lo_que_no_cabe(tmp_path):
    f = tmp_path / "grande.zip"
    f.write_bytes(b"x")
    with pytest.raises(EngineError) as e:
        papelera.mover([f], correr=lambda a, i: pytest.fail("no debe llamar a PowerShell"), cabe=lambda r: False)
    assert str(e.value) == ("«grande.zip» es demasiado grande para la papelera (o está en una unidad sin papelera). "
                            "No lo he borrado.")
    assert f.exists()
