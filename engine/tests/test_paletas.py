import json
from pathlib import Path

import pytest
from docx import Document
from docx.oxml.ns import qn

from engine import build, paletas, paths
from engine.build import build_deck
from engine.temario_docx import build_docx
from engine.tests.test_build import load_fix, write_deck
from engine.tests.test_template import make_template
from engine.theme import Theme

FIX = Path(__file__).parent / "fixtures"
REAL_ROOT = paths.ROOT
IDS = ["original", "oceano", "bosque", "ciruela", "terracota", "pizarra", "mostaza", "turquesa"]


def _estilos(root: Path, data) -> None:
    (root / "assets").mkdir(parents=True, exist_ok=True)
    text = data if isinstance(data, str) else json.dumps(data)
    (root / "assets" / "estilos.json").write_text(text, encoding="utf-8")


def _spy_theme(monkeypatch) -> list:
    seen = []
    real = build._render

    def spy(deck, ctx):
        seen.append(ctx.theme)
        return real(deck, ctx)

    monkeypatch.setattr(build, "_render", spy)
    return seen


# --- datos ---

def test_es_color_rechaza_salto_de_linea_final():
    assert paletas.es_color("#1E6FA8")
    assert not paletas.es_color("#1E6FA8\n")
    assert not paletas.es_color("#1E6FA8 ")


def test_paletas_json():
    pals = paletas.cargar_paletas(REAL_ROOT)
    assert list(pals) == IDS
    for pid, p in pals.items():
        for k in ("principal", "oscuro", "claro", "tinte50", "tinte100"):
            assert paletas.es_color(p[k]), (pid, k)
        assert len(p["fondo"]) == 3 and len(p["acentos"]) == 5
        assert p["nombre"]
    assert [pals[i]["nombre"] for i in IDS[1:]] == [
        "Océano", "Bosque", "Ciruela", "Terracota", "Pizarra", "Mostaza", "Turquesa"]
    assert pals["original"]["word"] == {"banda": "1B365D", "titulo": "D4E3EB",
                                        "zebra": "F0F4F8", "borde": "CBD5E0"}


@pytest.mark.parametrize("pid", IDS[1:])
def test_paletas_pasan_contraste(pid):
    p = paletas.cargar_paletas(REAL_ROOT)[pid]
    assert paletas.contraste_blanco(p["principal"]) >= 4.5
    assert paletas.corregir_contraste(p["principal"]) == p["principal"]
    # los derivados guardados son los que da la fórmula
    d = paletas.derivados(p["principal"])
    assert {k: p[k] for k in d} == d


def test_cargar_paletas_root_sin_archivo_usa_el_del_motor(tmp_path):
    assert list(paletas.cargar_paletas(tmp_path)) == IDS


# --- derivación (vectores compartidos con web/estilos.js) ---

VECTORES = json.loads((FIX / "paletas_vectores.json").read_text(encoding="utf-8"))


def test_vectores_minimos():
    assert len(VECTORES) >= 6
    assert any(v["paleta"] == "original" for v in VECTORES)
    assert any(v["principal"] and v["esperado"]["principal"] != v["principal"].upper() for v in VECTORES)


@pytest.mark.parametrize("v", VECTORES, ids=lambda v: f"{v['paleta']}-{v['principal']}")
def test_vectores(v):
    pal = paletas.cargar_paletas(REAL_ROOT)[v["paleta"]]
    got = paletas.derivar(pal, v["principal"])
    esperado = dict(v["esperado"])
    word = esperado.pop("colores_word")
    assert {k: got[k] for k in esperado} == esperado
    assert paletas.colores_word(got) == word


def test_vectores_cubren_casos_de_la_web():
    casos = {(v["paleta"], v["principal"]) for v in VECTORES}
    assert ("original", "#e91e8c") in casos  # <input type=color> da minúsculas
    assert ("oceano", "#2e7d4f") in casos  # color propio en minúsculas
    assert ("bosque", "rojo") in casos and ("pizarra", "#FFF") in casos
    assert ("original", "#1E6FA8") in casos
    assert all("colores_word" in v["esperado"] for v in VECTORES)


def test_corregir_contraste():
    assert paletas.corregir_contraste("#ffffff") == "#737373"
    assert paletas.corregir_contraste("#1e6fa8") == "#1E6FA8"


def test_derivar_no_toca_la_paleta():
    pal = paletas.cargar_paletas(REAL_ROOT)["original"]
    before = json.dumps(pal, sort_keys=True)
    d = paletas.derivar(pal, "#123456")
    assert json.dumps(pal, sort_keys=True) == before
    assert "word" not in d  # con otro principal, el Word se calcula
    assert d["fondo"] == pal["fondo"] and d["acentos"] == pal["acentos"]


# --- estilos.json y nivel ---

def test_leer_estilos(tmp_path):
    assert paletas.leer_estilos(tmp_path) == {}
    _estilos(tmp_path, '{"version": 1, "niveles": {"A2"')
    assert paletas.leer_estilos(tmp_path) == {}
    _estilos(tmp_path, "[1, 2]")
    assert paletas.leer_estilos(tmp_path) == {}
    _estilos(tmp_path, {"version": 1, "niveles": {"A2": {"paleta": "oceano"}}})
    assert paletas.leer_estilos(tmp_path)["niveles"]["A2"]["paleta"] == "oceano"


def test_paleta_de_nivel(tmp_path):
    assert paletas.paleta_de_nivel(tmp_path, "A2")["id"] == "original"
    _estilos(tmp_path, {"version": 1, "niveles": {"A2": {"paleta": "oceano"},
                                                   "B1": {"paleta": "bosque", "principal": "#FFD54F"},
                                                   "B2": {"paleta": "nada"},
                                                   "C1": {"paleta": "pizarra", "principal": "rojo"},
                                                   "Z9": {"paleta": "oceano"}}})
    assert paletas.paleta_de_nivel(tmp_path, "A2")["principal"] == "#1E6FA8"
    b1 = paletas.paleta_de_nivel(tmp_path, "B1")
    assert b1["id"] == "bosque" and b1["principal"] == "#806B28"  # corregido
    assert paletas.paleta_de_nivel(tmp_path, "B2")["id"] == "original"
    assert paletas.paleta_de_nivel(tmp_path, "C1")["principal"] == "#475569"
    assert paletas.paleta_de_nivel(tmp_path, "Z9")["id"] == "original"
    assert paletas.paleta_de_nivel(tmp_path, None)["id"] == "original"


def test_estilos_danado_da_original(tmp_path):
    _estilos(tmp_path, '{"niveles": {"A2": {"paleta": "oce')
    assert paletas.paleta_de_nivel(tmp_path, "A2")["id"] == "original"
    _estilos(tmp_path, {"niveles": {"A2": "oceano"}})
    assert paletas.paleta_de_nivel(tmp_path, "A2")["id"] == "original"


@pytest.mark.parametrize("data", [
    {"niveles": {"A2": {"paleta": ["oceano"]}}},
    {"niveles": {"A2": {"paleta": {"id": "oceano"}}}},
    {"niveles": {"A2": {"paleta": 3}}},
    {"niveles": {"A2": {"paleta": None}}},
    {"niveles": {"A2": ["oceano"]}},
    {"niveles": {"A2": None}},
    {"niveles": ["A2"]},
    {"niveles": "A2"},
    {"niveles": None},
    "null", "3", '"x"',
])
def test_estilos_malformado_da_original(tmp_path, data):
    _estilos(tmp_path, data)
    p = paletas.paleta_de_nivel(tmp_path, "A2")
    assert p["id"] == "original" and p["principal"] == "#E91E8C"


@pytest.mark.parametrize("principal", [["#1E6FA8"], {"x": 1}, 3, None, "rojo", "#FFF", "#GGGGGG", ""])
def test_principal_malo_se_ignora(tmp_path, principal):
    _estilos(tmp_path, {"niveles": {"A2": {"paleta": "oceano", "principal": principal}}})
    p = paletas.paleta_de_nivel(tmp_path, "A2")
    assert p["id"] == "oceano" and p["principal"] == "#1E6FA8"


def test_principal_en_minusculas_igual_al_de_la_paleta():
    pal = paletas.cargar_paletas(REAL_ROOT)["original"]
    d = paletas.derivar(pal, "#e91e8c")
    assert d == pal  # sin corregir y con el bloque word


def test_paletas_incompletas_se_descartan(tmp_path):
    good = paletas.cargar_paletas(REAL_ROOT)
    rotas = []
    for k in ("oscuro", "claro", "tinte50", "tinte100", "fondo", "acentos", "nombre"):
        p = json.loads(json.dumps(good["oceano"])); p.pop(k); p["id"] = f"sin_{k}"; rotas.append(p)
    extra = [
        {**good["oceano"], "id": "acentos_cortos", "acentos": ["#111111"]},
        {**good["oceano"], "id": "fondo_malo", "fondo": ["#FFFFFF", "blanco", "#FFFFFF"]},
        {**good["oceano"], "id": "oscuro_malo", "oscuro": "#12"},
        {**good["oceano"], "id": "word_malo", "word": {"banda": "zz"}},
        {**good["oceano"], "id": "word_no_obj", "word": "1B365D"},
        {**good["oceano"], "id": 5},
        "no es paleta",
    ]
    data = {"version": 1, "paletas": [good["original"], good["oceano"], *rotas, *extra]}
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "paletas.json").write_text(json.dumps(data), encoding="utf-8")
    assert list(paletas.cargar_paletas(tmp_path)) == ["original", "oceano"]


def test_paletas_sin_original_usa_las_del_motor(tmp_path):
    good = paletas.cargar_paletas(REAL_ROOT)
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "paletas.json").write_text(
        json.dumps({"paletas": [good["oceano"]]}), encoding="utf-8")
    assert list(paletas.cargar_paletas(tmp_path)) == IDS


# --- tema ---

def test_from_paleta_original_es_platform():
    assert Theme.from_paleta(paletas.cargar_paletas(REAL_ROOT)["original"]) == Theme.platform()


def test_from_paleta_correspondencia():
    p = paletas.cargar_paletas(REAL_ROOT)["oceano"]
    t = Theme.from_paleta(p)
    c, base = t.colors, Theme.platform().colors
    assert (c["primary"], c["dark"], c["light"]) == (p["principal"], p["oscuro"], p["claro"])
    assert (c["pink50"], c["pink100"], c["rose"]) == (p["tinte50"], p["tinte100"], p["acentos"][1])
    assert t.bg_gradient == tuple(p["fondo"]) and t.accents == p["acentos"]
    for k in ("ink", "muted", "subtle", "surface", "soft", "surfaceMuted",
              "green", "purple", "blue", "amber"):
        assert c[k] == base[k]
    assert (t.display_font, t.body_font) == ("Poppins", "DM Sans")


# --- build_deck ---

def test_build_sin_estilos_es_el_tema_de_hoy(tmp_root, cfg, monkeypatch):
    seen = _spy_theme(monkeypatch)
    name = write_deck(tmp_root, load_fix("deck_min.json"))  # A2
    build_deck(name, config=cfg, images={})
    assert seen == [Theme.platform()]


def test_build_con_paleta_del_nivel(tmp_root, cfg, monkeypatch):
    _estilos(tmp_root, {"version": 1, "niveles": {"A2": {"paleta": "oceano"}}})
    seen = _spy_theme(monkeypatch)
    name = write_deck(tmp_root, load_fix("deck_min.json"))
    build_deck(name, config=cfg, images={})
    assert seen[0].colors["primary"] == "#1E6FA8"
    assert seen[0].accents == paletas.cargar_paletas(REAL_ROOT)["oceano"]["acentos"]


def test_build_con_plantilla_ignora_la_paleta(tmp_root, cfg, monkeypatch):
    _estilos(tmp_root, {"version": 1, "niveles": {"A2": {"paleta": "oceano"}}})
    seen = _spy_theme(monkeypatch)
    make_template(tmp_root / "mi.pptx")
    deck = load_fix("deck_min.json")
    deck.update(mode="homogeneizar", template="mi.pptx")
    build_deck(write_deck(tmp_root, deck), config=cfg, images={})
    assert seen[0].colors["primary"] == "#123456"


# --- Word ---

def _fills(path: Path) -> dict:
    d = Document(str(path))
    band = d.paragraphs[0]._p.pPr.find(qn("w:shd")).get(qn("w:fill"))
    title = d.paragraphs[0].runs[0].font.color.rgb
    tbl = d.tables[0]
    head = tbl.rows[0].cells[0]._tc.tcPr.find(qn("w:shd")).get(qn("w:fill"))
    rows = [r.cells[0]._tc.tcPr.find(qn("w:shd")).get(qn("w:fill")) for r in tbl.rows[1:]]
    border = tbl._tbl.tblPr.find(qn("w:tblBorders")).find(qn("w:top")).get(qn("w:color"))
    return {"band": band, "title": str(title), "head": head, "rows": rows, "border": border}


def _temario():
    return json.loads((FIX / "temario_min.json").read_text(encoding="utf-8"))


def test_build_docx_sin_colores_es_el_de_hoy(tmp_path):
    f = _fills(build_docx(_temario(), tmp_path / "T.docx"))
    assert f == {"band": "1B365D", "title": "D4E3EB", "head": "1B365D",
                 "rows": ["FFFFFF", "F0F4F8"], "border": "CBD5E0"}


def test_build_docx_con_colores(tmp_path):
    col = {"banda": "17537E", "titulo": "D2E2EE", "zebra": "EDF3F8", "borde": "D2E2EE"}
    f = _fills(build_docx(_temario(), tmp_path / "T.docx", colores=col))
    assert f == {"band": "17537E", "title": "D2E2EE", "head": "17537E",
                 "rows": ["FFFFFF", "EDF3F8"], "border": "D2E2EE"}


def test_build_docx_colores_malos_usan_los_de_hoy(tmp_path):
    col = {"banda": "azul", "titulo": None, "zebra": 3, "borde": "#12345"}
    f = _fills(build_docx(_temario(), tmp_path / "T.docx", colores=col))
    assert f == {"band": "1B365D", "title": "D4E3EB", "head": "1B365D",
                 "rows": ["FFFFFF", "F0F4F8"], "border": "CBD5E0"}
    f = _fills(build_docx(_temario(), tmp_path / "U.docx", colores={"banda": "#17537e"}))
    assert f["band"] == "17537E" and f["rows"][1] == "F0F4F8"
    _fills(build_docx(_temario(), tmp_path / "V.docx", colores="no"))


def _xml(path: Path) -> bytes:
    import zipfile
    with zipfile.ZipFile(path) as z:
        return z.read("word/document.xml")


def test_word_original_igual_al_de_sin_colores(tmp_path):
    orig = paletas.colores_word(paletas.paleta_de_nivel(tmp_path, "A2"))
    a = build_docx(_temario(), tmp_path / "a.docx")
    b = build_docx(_temario(), tmp_path / "b.docx", colores=orig)
    assert _xml(a) == _xml(b)


def test_colores_word():
    pals = paletas.cargar_paletas(REAL_ROOT)
    assert paletas.colores_word(pals["original"]) == {"banda": "1B365D", "titulo": "D4E3EB",
                                                      "zebra": "F0F4F8", "borde": "CBD5E0"}
    assert paletas.colores_word(pals["oceano"]) == {"banda": "17537E", "titulo": "D2E2EE",
                                                    "zebra": "EDF3F8", "borde": "D2E2EE"}


def test_cli_export_temario_usa_la_paleta(tmp_root):
    from engine import cli
    t = _temario()  # A2
    (tmp_root / "decks" / f"{t['name']}.temario.json").write_text(
        json.dumps(t, ensure_ascii=False), encoding="utf-8")
    assert cli.main(["export-temario", t["name"]]) == 0
    out = tmp_root / "media" / "output" / "Temarios" / t["name"] / f"{t['name']}.docx"
    assert _fills(out)["band"] == "1B365D"
    _estilos(tmp_root, {"version": 1, "niveles": {"A2": {"paleta": "oceano"}}})
    assert cli.main(["export-temario", t["name"]]) == 0
    f = _fills(out)
    assert f == {"band": "17537E", "title": "D2E2EE", "head": "17537E",
                 "rows": ["FFFFFF", "EDF3F8"], "border": "D2E2EE"}
