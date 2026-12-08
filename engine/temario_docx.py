"""Temario -> Word (.docx), con el formato del temario A1 original."""
import re
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

# Formato copiado de media/input/Temario_Ingles_A1_Integrado.docx
FONT = "Arial"
TEXT_COLOR = "2D3748"
NAVY = "1B365D"
SOFT = "718096"
BORDER = "CBD5E0"
ZEBRA = "F0F4F8"
PAGE_W, PAGE_H = Cm(21.0), Cm(29.7)  # A4
MARGIN = Cm(2.49)
TITLE_PT, TITLE_COLOR = 11, "D4E3EB"
SUBTITLE_PT, SUBTITLE_COLOR = 18, "FFFFFF"
INTRO_PT = 10
MODULE_PT = 13
CELL_PT, CELL_UNIT_PT, HEAD_PT = 9, 9.5, 9.5
BODY_PT = 10.5
COLS = [1728, 3600, 3744]  # twips (suman 9072)
HEADERS = ["Unidad", "Contenido Gramatical", "Vocabulario Integrado"]
CELL_MAR = {"top": 100, "left": 120, "bottom": 100, "right": 120}
BAND_MAR = 200  # twips de relleno de la banda del título
# colores que cambian con la paleta del nivel (engine/paletas.colores_word); estos son los de «original»
DEFAULT_COLORES = {"banda": NAVY, "titulo": TITLE_COLOR, "zebra": ZEBRA, "borde": BORDER}


def _shade(el_pr, fill: str) -> None:
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    el_pr.append(shd)


def _run(p, text: str, size: float, color: str, bold=False, italic=False):
    r = p.add_run(text)
    r.font.name = FONT
    r.font.size = Pt(size)
    r.font.bold = bold
    r.font.italic = italic
    r.font.color.rgb = RGBColor.from_string(color)
    return r


def _spacing(p, before=0, after=0) -> None:
    p.paragraph_format.space_before = Pt(before)
    p.paragraph_format.space_after = Pt(after)


def _band(doc, text: str, size: float, color: str, after: float, navy: str = NAVY) -> None:
    """Párrafo centrado con fondo oscuro (la banda del título)."""
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _spacing(p, 0, after)
    ppr = p._p.get_or_add_pPr()
    _shade(ppr, navy)
    # borde del mismo color: da relleno interior y Word une las dos bandas en una
    bdr = OxmlElement("w:pBdr")
    for side in ("top", "left", "bottom", "right"):
        e = OxmlElement(f"w:{side}")
        for k, v in (("val", "single"), ("sz", "4"), ("space", "6"), ("color", navy)):
            e.set(qn(f"w:{k}"), v)
        bdr.append(e)
    ppr.append(bdr)
    ind = OxmlElement("w:ind")
    ind.set(qn("w:left"), str(BAND_MAR))
    ind.set(qn("w:right"), str(BAND_MAR))
    ppr.append(ind)
    _run(p, text, size, color, bold=True)


def _cell(cell, width: int, fill: str) -> None:
    pr = cell._tc.get_or_add_tcPr()
    w = pr.find(qn("w:tcW"))
    if w is None:
        w = OxmlElement("w:tcW")
        pr.append(w)
    w.set(qn("w:w"), str(width))
    w.set(qn("w:type"), "dxa")
    _shade(pr, fill)
    mar = OxmlElement("w:tcMar")
    for side in ("top", "left", "bottom", "right"):
        e = OxmlElement(f"w:{side}")
        e.set(qn("w:w"), str(CELL_MAR[side]))
        e.set(qn("w:type"), "dxa")
        mar.append(e)
    pr.append(mar)


def _table(doc, mod: dict, col: dict) -> None:
    t = doc.add_table(rows=1, cols=3)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    pr = t._tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for side in ("top", "bottom", "insideH"):
        e = OxmlElement(f"w:{side}")
        for k, v in (("val", "single"), ("sz", "4"), ("space", "0"), ("color", col["borde"])):
            e.set(qn(f"w:{k}"), v)
        borders.append(e)
    pr.append(borders)
    for gc, w in zip(t._tbl.tblGrid.findall(qn("w:gridCol")), COLS):
        gc.set(qn("w:w"), str(w))
    for c, h, w in zip(t.rows[0].cells, HEADERS, COLS):
        _cell(c, w, col["banda"])
        p = c.paragraphs[0]
        _spacing(p)
        _run(p, h, HEAD_PT, "FFFFFF", bold=True)
    # la cabecera se repite si la tabla salta de página
    trpr = t.rows[0]._tr.get_or_add_trPr()
    trpr.append(OxmlElement("w:tblHeader"))
    for i, u in enumerate(mod["units"]):
        row = t.add_row()
        cant = OxmlElement("w:cantSplit")
        row._tr.get_or_add_trPr().append(cant)
        fill = "FFFFFF" if i % 2 == 0 else col["zebra"]
        for c, w in zip(row.cells, COLS):
            _cell(c, w, fill)
        p = row.cells[0].paragraphs[0]
        _spacing(p)
        _run(p, f"Unidad {u['number']}", CELL_UNIT_PT, col["banda"], bold=True)
        p.add_run().add_break()
        _run(p, u["title"], CELL_PT, TEXT_COLOR)
        for c, key in ((row.cells[1], "grammar"), (row.cells[2], "vocabulary")):
            p = c.paragraphs[0]
            _spacing(p)
            _run(p, u.get(key, ""), CELL_PT, TEXT_COLOR)


def _colores(colores) -> dict:
    """{banda, titulo, zebra, borde} en hex sin #; lo que falte o no sea válido, el de hoy."""
    col = dict(DEFAULT_COLORES)
    for k, v in (colores.items() if isinstance(colores, dict) else ()):
        h = v.lstrip("#").upper() if isinstance(v, str) else ""
        if k in col and re.fullmatch(r"[0-9A-F]{6}", h):
            col[k] = h
    return col


def build_docx(t: dict, out: Path, colores: dict | None = None) -> Path:
    """Escribe el temario `t` en `out` (.docx) y devuelve la ruta.

    `colores` = {banda, titulo, zebra, borde} (hex, con o sin #); sin él, los de hoy.
    """
    col = _colores(colores)
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = PAGE_W, PAGE_H
    sec.left_margin = sec.right_margin = sec.top_margin = sec.bottom_margin = MARGIN
    normal = doc.styles["Normal"]
    normal.font.name = FONT
    normal.font.size = Pt(BODY_PT)
    normal.font.color.rgb = RGBColor.from_string(TEXT_COLOR)

    _band(doc, t["title"], TITLE_PT, col["titulo"], 0, col["banda"])
    _band(doc, t["subtitle"], SUBTITLE_PT, SUBTITLE_COLOR, 0, col["banda"])
    if (t.get("intro") or "").strip():
        p = doc.add_paragraph()
        _spacing(p, 14, 14)
        _run(p, t["intro"], INTRO_PT, SOFT, italic=True)
    for mod in t["modules"]:
        p = doc.add_paragraph()
        p.paragraph_format.keep_with_next = True
        _spacing(p, 16, 8)
        _run(p, mod["title"], MODULE_PT, col["banda"], bold=True)
        _table(doc, mod, col)
    doc.save(str(out))
    return out
