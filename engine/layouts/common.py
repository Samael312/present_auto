"""Geometría, contexto y piezas compartidas por los layouts (todo forma/texto nativo)."""
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

from lxml import etree
from PIL import Image, ImageFont
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, MSO_AUTO_SIZE, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Emu, Inches, Pt

from engine.config import Config
from engine.errors import BuildError
from engine.fit import fit_size, measure_lines
from engine.images import ImageResult
from engine.theme import Theme, font_file

EMU_PER_PT = 12700
SLIDE_W, SLIDE_H = 12192000, 6858000
MARGIN = Inches(0.6)
CONTENT_W = SLIDE_W - 2 * MARGIN
TITLE_Y, TITLE_H = Inches(0.38), Inches(1.15)
BODY_Y = Inches(1.85)
BODY_H = SLIDE_H - MARGIN - BODY_Y
GAP = Inches(0.3)
PAD_X, PAD_Y = Inches(0.06), Inches(0.03)  # márgenes internos de cada cuadro de texto
WIDTH_SAFETY = 0.96  # PowerPoint parte las líneas un poco antes que la medición

TITLE_PT = (44, 32)
BODY_PT = (24, 16)

_ALIGN = {"left": PP_ALIGN.LEFT, "center": PP_ALIGN.CENTER, "right": PP_ALIGN.RIGHT}
_ANCHOR = {"top": MSO_ANCHOR.TOP, "middle": MSO_ANCHOR.MIDDLE, "bottom": MSO_ANCHOR.BOTTOM}
# (familia, peso) -> (nombre de la fuente instalada, negrita)
_FACES = {
    ("Poppins", 600): ("Poppins SemiBold", False),
    ("Poppins", 700): ("Poppins", True),
    ("Poppins", 800): ("Poppins ExtraBold", False),
    ("DM Sans", 400): ("DM Sans", False),
    ("DM Sans", 500): ("DM Sans Medium", False),
    ("DM Sans", 600): ("DM Sans SemiBold", False),
}
# interlineado objetivo (múltiplo del tamaño) por familia
_LINE = {"Poppins": 1.2}
_LINE_DEFAULT = 1.25


@dataclass
class BuildContext:
    theme: Theme
    config: Config
    meta: dict
    language: str
    images: dict[tuple[int, int], ImageResult] = field(default_factory=dict)
    exercises: dict[str, dict] = field(default_factory=dict)

    def image(self, slide_idx: int, item_idx: int = -1) -> ImageResult | None:
        return self.images.get((slide_idx, item_idx))

    def color(self, key: str) -> str:
        return self.theme.colors[key]

    def accent(self, i: int) -> str:
        acc = self.theme.accents or [self.theme.colors["primary"]]
        return acc[i % len(acc)]

    @property
    def es(self) -> bool:
        return self.language == "es"


@dataclass
class LayoutResult:
    click_shapes: list = field(default_factory=list)


class TextOverflow(BuildError):
    """El texto no cabe ni al tamaño mínimo; el build añade el número de diapositiva."""

    def __init__(self, field_name: str):
        self.field = field_name
        super().__init__(f"el texto no cabe en '{field_name}'; parte la diapositiva en dos")


# --- utilidades ---

def rgb(hex_color: str) -> RGBColor:
    return RGBColor.from_string(hex_color.lstrip("#").upper())


def tint(hex_color: str, amount: float) -> str:
    """Mezcla el color con blanco (amount = proporción del color)."""
    h = hex_color.lstrip("#")
    c = [int(h[i:i + 2], 16) for i in (0, 2, 4)]
    return "#" + "".join(f"{round(255 - (255 - v) * amount):02X}" for v in c)


def is_dark(hex_color: str) -> bool:
    h = hex_color.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    return 0.299 * r + 0.587 * g + 0.114 * b < 0.72


def line_factor(family: str) -> float:
    return _LINE.get(family, _LINE_DEFAULT)


@lru_cache(maxsize=16)
def _natural_line(family: str, weight: int) -> float:
    """Interlineado sencillo de PowerPoint (ascendente + descendente) como múltiplo del tamaño."""
    try:
        f = ImageFont.truetype(str(font_file(family, weight)), 1000)
    except (ValueError, OSError):
        return 1.2
    a, d = f.getmetrics()
    return (a + d) / 1000


@lru_cache(maxsize=16)
def _font100(family: str, weight: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(font_file(family, weight)), 100)


def text_width_pt(text: str, family: str, weight: int, size_pt: float) -> float:
    return _font100(family, weight).getlength(text) * size_pt / 100


def words_fit(text: str, family: str, weight: int, size: float, w_pt: float) -> bool:
    """Ninguna palabra se parte a media palabra."""
    return all(text_width_pt(wd, family, weight, size) <= w_pt for wd in text.split())


def _inner(w: int, h: int, indent: int = 0) -> tuple[float, float]:
    return ((w - 2 * PAD_X - indent) / EMU_PER_PT * WIDTH_SAFETY, (h - 2 * PAD_Y) / EMU_PER_PT)


def fit(text: str, w: int, h: int, *, family: str, weight: int, max_pt: float, min_pt: float,
        field: str) -> float:
    """Tamaño que cabe en una caja de w×h EMU (márgenes incluidos) o TextOverflow."""
    w_pt, h_pt = _inner(w, h)
    size = fit_size(text, family, weight, w_pt, h_pt, max_pt, min_pt, line_factor(family))
    while size is not None and not words_fit(text, family, weight, size, w_pt):
        size = (fit_size(text, family, weight, w_pt, h_pt, size - 1, min_pt, line_factor(family))
                if size - 1 >= min_pt else None)
    if size is None:
        raise TextOverflow(field)
    return size


def fit_paragraphs(paras: list[str], w: int, h: int, *, family: str, weight: int, max_pt: float,
                   min_pt: float, field: str, indent: int = 0, gap: float = 0.5) -> float:
    """Como `fit`, con `gap`×tamaño de espacio antes de cada párrafo salvo el primero."""
    w_pt, h_pt = _inner(w, h, indent)
    size = float(max_pt)
    while size >= min_pt:
        if (_paras_pt(paras, w, family, weight, size, indent, gap) <= h_pt
                and all(words_fit(p, family, weight, size, w_pt) for p in paras)):
            return size
        size -= 1
    raise TextOverflow(field)


def _paras_pt(paras, w, family, weight, size, indent, gap) -> float:
    w_pt, _ = _inner(w, 0, indent)
    lines = sum(measure_lines(p, family, weight, size, w_pt) for p in paras)
    return lines * size * line_factor(family) + (len(paras) - 1) * size * gap


def paragraphs_height(paras: list[str], w: int, *, family: str, weight: int, size: float,
                      indent: int = 0, gap: float = 0.5) -> int:
    """Alto en EMU (márgenes internos incluidos) que ocupan los párrafos a ese tamaño."""
    return int(_paras_pt(paras, w, family, weight, size, indent, gap) * EMU_PER_PT + 2 * PAD_Y)


def _frame(tf, anchor: str) -> None:
    tf.word_wrap = True
    tf.auto_size = MSO_AUTO_SIZE.NONE
    tf.margin_left = tf.margin_right = PAD_X
    tf.margin_top = tf.margin_bottom = PAD_Y
    tf.vertical_anchor = _ANCHOR[anchor]


def style_run(run, *, family: str, weight: int, size: float, color: str,
              italic: bool = False) -> None:
    name, bold = _FACES.get((family, weight), (family, weight >= 700))
    f = run.font
    f.name = name
    f.bold = bold
    f.italic = italic
    f.size = Pt(size)
    f.color.rgb = rgb(color)


def _paragraph(p, text: str, *, family, weight, size, color, align, italic=False) -> None:
    p.alignment = _ALIGN[align]
    p.line_spacing = round(line_factor(family) / _natural_line(family, weight), 3)
    run = p.add_run()
    run.text = text
    style_run(run, family=family, weight=weight, size=size, color=color, italic=italic)


def write_text(tf, text: str, *, family: str, weight: int, size: float, color: str,
               align: str = "left", italic: bool = False) -> None:
    tf.clear()
    for i, line in enumerate(text.split("\n")):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        _paragraph(p, line, family=family, weight=weight, size=size, color=color, align=align,
                   italic=italic)


def write_bullets(tf, items: list[str], *, family: str, weight: int, size: float, color: str,
                  bullet_color: str, indent: int, gap: float = 0.5) -> None:
    """Viñetas nativas de PowerPoint (editables: Intro añade otra viñeta)."""
    tf.clear()
    for i, text in enumerate(items):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        _paragraph(p, text, family=family, weight=weight, size=size, color=color, align="left")
        if i:
            p.space_before = Pt(round(size * gap, 1))
        pPr = p._p.get_or_add_pPr()
        pPr.set("marL", str(int(indent)))
        pPr.set("indent", str(-int(indent)))
        clr = etree.SubElement(pPr, qn("a:buClr"))
        etree.SubElement(clr, qn("a:srgbClr")).set("val", bullet_color.lstrip("#").upper())
        etree.SubElement(pPr, qn("a:buSzPct")).set("val", "110000")
        etree.SubElement(pPr, qn("a:buFont")).set("typeface", "Arial")
        etree.SubElement(pPr, qn("a:buChar")).set("char", "•")


# --- formas ---

def _no_line(shape) -> None:
    shape.line.fill.background()


def set_fill(shape, hex_color: str, alpha: float | None = None) -> None:
    shape.fill.solid()
    shape.fill.fore_color.rgb = rgb(hex_color)
    if alpha is not None:
        clr = shape.fill._xPr.find(qn("a:solidFill"))[0]
        etree.SubElement(clr, qn("a:alpha")).set("val", str(int(alpha * 100000)))


def soft_shadow(shape) -> None:
    spPr = shape._element.spPr
    eff = etree.SubElement(spPr, qn("a:effectLst"))
    sh = etree.SubElement(eff, qn("a:outerShdw"), blurRad="228600", dist="38100",
                          dir="5400000", algn="t", rotWithShape="0")
    clr = etree.SubElement(sh, qn("a:srgbClr"), val="1A1A2E")
    etree.SubElement(clr, qn("a:alpha"), val="9000")


def no_shadow(shape) -> None:
    etree.SubElement(shape._element.spPr, qn("a:effectLst"))


def add_background(slide, ctx: BuildContext) -> None:
    """Fondo de la diapositiva con el degradado suave del tema (no es una forma seleccionable)."""
    fill = slide.background.fill
    fill.gradient()
    grad = slide._element.xpath("./p:cSld/p:bg/p:bgPr/a:gradFill")[0]
    for child in list(grad):
        grad.remove(child)
    gs_lst = etree.SubElement(grad, qn("a:gsLst"))
    stops = ctx.theme.bg_gradient
    for i, color in enumerate(stops):
        gs = etree.SubElement(gs_lst, qn("a:gs"), pos=str(round(i * 100000 / (len(stops) - 1))))
        etree.SubElement(gs, qn("a:srgbClr"), val=color.lstrip("#").upper())
    etree.SubElement(grad, qn("a:lin"), ang="2700000", scaled="0")
    grad.set("rotWithShape", "1")


def add_shape(target, kind, x, y, w, h, fill: str, *, alpha: float | None = None):
    sh = target.shapes.add_shape(kind, Emu(int(x)), Emu(int(y)), Emu(int(w)), Emu(int(h)))
    set_fill(sh, fill, alpha)
    _no_line(sh)
    no_shadow(sh)
    return sh


def add_card(target, x, y, w, h, fill: str, radius: bool = True, *, shadow: bool = False):
    kind = MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE
    sh = target.shapes.add_shape(kind, Emu(int(x)), Emu(int(y)), Emu(int(w)), Emu(int(h)))
    set_fill(sh, fill)
    _no_line(sh)
    if radius:
        sh.adjustments[0] = min(0.5, Inches(0.16) / min(w, h))
    if shadow:
        soft_shadow(sh)
    else:
        no_shadow(sh)
    return sh


def add_blob(target, x, y, d, color: str, alpha: float = 1.0):
    """Círculo decorativo."""
    return add_shape(target, MSO_SHAPE.OVAL, x, y, d, d, color, alpha=alpha if alpha < 1 else None)


def new_textbox(target, x, y, w, h, anchor: str = "top"):
    tb = target.shapes.add_textbox(Emu(int(x)), Emu(int(y)), Emu(int(w)), Emu(int(h)))
    _frame(tb.text_frame, anchor)
    return tb


def add_textbox(target, text: str, x, y, w, h, *, family: str, weight: int, max_pt: float,
                min_pt: float, color: str, align: str = "left", anchor: str = "top",
                field: str = "texto", size: float | None = None, italic: bool = False):
    if size is None:
        size = fit(text, w, h, family=family, weight=weight, max_pt=max_pt, min_pt=min_pt,
                   field=field)
    tb = new_textbox(target, x, y, w, h, anchor)
    write_text(tb.text_frame, text, family=family, weight=weight, size=size, color=color,
               align=align, italic=italic)
    return tb


def add_title(slide, text: str, ctx: BuildContext):
    t = ctx.theme
    tb = add_textbox(slide, text, MARGIN, TITLE_Y, CONTENT_W, TITLE_H, family=t.display_font,
                     weight=700, max_pt=TITLE_PT[0], min_pt=TITLE_PT[1], color=t.colors["ink"],
                     anchor="bottom", field="title")
    add_shape(slide, MSO_SHAPE.ROUNDED_RECTANGLE, MARGIN + PAD_X, TITLE_Y + TITLE_H + Inches(0.08),
              Inches(0.8), Inches(0.08), t.colors["primary"]).adjustments[0] = 0.5
    return tb


def add_chip(target, text: str, x, y, color: str, *, text_color: str | None = None,
             font: str = "DM Sans", size: float = 15, height=Inches(0.44)):
    w = Emu(int((text_width_pt(text, font, 600, size) / WIDTH_SAFETY) * EMU_PER_PT) + Inches(0.5))
    chip = target.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Emu(int(x)), Emu(int(y)), w, height)
    set_fill(chip, color)
    _no_line(chip)
    no_shadow(chip)
    chip.adjustments[0] = 0.5
    tf = chip.text_frame
    _frame(tf, "middle")
    tf.margin_left = tf.margin_right = Inches(0.1)
    tc = text_color or ("#FFFFFF" if is_dark(color) else "#1A1A2E")
    write_text(tf, text, family=font, weight=600, size=size, color=tc, align="center")
    return chip


def _cover_crop(pic, path, w, h) -> None:
    with Image.open(path) as im:
        iw, ih = im.size
    img_ratio, box_ratio = iw / ih, w / h
    if img_ratio > box_ratio:
        c = (1 - box_ratio / img_ratio) / 2
        pic.crop_left = pic.crop_right = c
    elif img_ratio < box_ratio:
        c = (1 - img_ratio / box_ratio) / 2
        pic.crop_top = pic.crop_bottom = c


def add_picture_or_placeholder(target, img: ImageResult | None, x, y, w, h, label: str,
                               ctx: BuildContext, *, color: str | None = None,
                               oval: bool = False):
    """Imagen recortada a la caja; sin imagen, tarjeta de color con la inicial."""
    x, y, w, h = (Emu(int(v)) for v in (x, y, w, h))
    if img is not None and img.path is not None and Path(img.path).is_file():
        pic = target.shapes.add_picture(str(img.path), x, y, w, h)
        _cover_crop(pic, img.path, w, h)
        if oval:
            pic.auto_shape_type = MSO_SHAPE.OVAL
        else:
            pic.auto_shape_type = MSO_SHAPE.ROUNDED_RECTANGLE
            geom = pic._element.spPr.find(qn("a:prstGeom"))
            av = geom.find(qn("a:avLst"))
            if av is None:
                av = etree.SubElement(geom, qn("a:avLst"))
            etree.SubElement(av, qn("a:gd"), name="adj",
                             fmla=f"val {int(min(0.5, Inches(0.16) / min(w, h)) * 100000)}")
        return pic
    color = color or ctx.accent(sum(map(ord, label)))
    if oval:
        card = add_shape(target, MSO_SHAPE.OVAL, x, y, w, h, tint(color, 0.16))
    else:
        card = add_card(target, x, y, w, h, tint(color, 0.16))
    tf = card.text_frame
    _frame(tf, "middle")
    initial = (label.strip()[:1] or "?").upper()
    size = max(12, min(140, round(min(w, h) / EMU_PER_PT * 0.5)))
    write_text(tf, initial, family=ctx.theme.display_font, weight=800, size=size, color=color,
               align="center")
    return card
