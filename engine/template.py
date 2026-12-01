"""Plantillas del usuario (modo homogeneizar): tema, fuentes y patrón vienen de su .pptx/.potx."""
import re
import shutil
import tempfile
import zipfile
from pathlib import Path

from lxml import etree
from pptx import Presentation

from engine.errors import BuildError
from engine.layouts.common import SLIDE_H, SLIDE_W, tint
from engine.theme import Theme

_A = "http://schemas.openxmlformats.org/drawingml/2006/main"
_NS = {"a": _A}
_NS_P = {"p": "http://schemas.openxmlformats.org/presentationml/2006/main",
         "p14": "http://schemas.microsoft.com/office/powerpoint/2010/main"}
_POTX = "application/vnd.openxmlformats-officedocument.presentationml.template.main+xml"
_PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"


def _theme_root(path: Path) -> etree._Element:
    try:
        with zipfile.ZipFile(path) as z:
            name = "ppt/theme/theme1.xml"
            if name not in z.namelist():
                raise BuildError(f"la plantilla '{path.name}' no tiene tema (ppt/theme/theme1.xml)")
            return etree.fromstring(z.read(name))
    except zipfile.BadZipFile:
        raise BuildError(f"'{path.name}' no es un .pptx/.potx válido") from None
    except FileNotFoundError:
        raise BuildError(f"no existe la plantilla '{path}'") from None


def _color(scheme, tag: str) -> str | None:
    els = scheme.xpath(f"a:{tag}/*", namespaces=_NS)
    if not els:
        return None
    el = els[0]
    val = el.get("val") if el.tag.endswith("srgbClr") else el.get("lastClr")
    return f"#{val.upper()}" if val and re.fullmatch(r"[0-9A-Fa-f]{6}", val) else None


def _darken(hex_color: str, amount: float) -> str:
    h = hex_color.lstrip("#")
    return "#" + "".join(f"{round(int(h[i:i + 2], 16) * amount):02X}" for i in (0, 2, 4))


def _font(root, kind: str) -> str | None:
    els = root.xpath(f"//a:fontScheme/a:{kind}/a:latin/@typeface", namespaces=_NS)
    return els[0] if els and els[0] else None


def theme_from_template(path: Path) -> Theme:
    """Tema del usuario: dk1→ink, lt1→surface, accent1→primary, accent2..6→accents, fuentes
    mayor/menor→display/body. El resto de colores se deriva del primario o de la plataforma."""
    root = _theme_root(Path(path))
    schemes = root.xpath("//a:clrScheme", namespaces=_NS)
    theme = Theme.platform()
    if schemes:
        sch = schemes[0]
        c = theme.colors
        for tag, key in (("dk1", "ink"), ("lt1", "surface"), ("accent1", "primary")):
            val = _color(sch, tag)
            if val:
                c[key] = val
        primary = c["primary"]
        c["light"], c["dark"] = tint(primary, 0.75), _darken(primary, 0.8)
        c["pink50"], c["pink100"] = tint(primary, 0.06), tint(primary, 0.14)
        accents = [_color(sch, f"accent{i}") for i in range(1, 7)]
        theme.accents = [a for a in accents if a]
        for key, i in {"purple": 2, "blue": 3, "green": 4, "amber": 5}.items():
            if accents[i - 1]:
                c[key] = accents[i - 1]
    theme.display_font = _font(root, "majorFont") or theme.display_font
    theme.body_font = _font(root, "minorFont") or theme.body_font
    return theme


def _as_pptx(path: Path, dest_dir: Path) -> Path:
    """Copia .pptx de una .potx (python-pptx rechaza el content type de plantilla)."""
    out = dest_dir / (path.stem + ".pptx")
    with zipfile.ZipFile(path) as zin, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename == "[Content_Types].xml":
                data = data.decode("utf-8").replace(_POTX, _PPTX).encode("utf-8")
            zout.writestr(item, data)
    return out


def _load(path: Path) -> Presentation:
    if not path.is_file():
        raise BuildError(f"no existe la plantilla '{path}'")
    ext = path.suffix.lower()
    if ext not in (".pptx", ".potx"):
        raise BuildError(f"la plantilla debe ser .pptx o .potx, no '{path.suffix}'")
    tmp = Path(tempfile.mkdtemp())
    try:
        src = _as_pptx(path, tmp) if ext == ".potx" else path
        try:
            return Presentation(str(src))
        except Exception:
            raise BuildError(f"no se pudo abrir la plantilla '{path.name}'") from None
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def open_template(path: Path) -> Presentation:
    """Abre la plantilla sin diapositivas, conservando patrón, diseños y tamaño."""
    prs = _load(Path(path))
    lst = prs.slides._sldIdLst
    for sld in list(lst):
        prs.part.drop_rel(sld.rId)  # la parte de la diapositiva ya no se guarda
        lst.remove(sld)
    # las secciones (p14:sectionLst) apuntan a ids de diapositivas que ya no existen
    for ext in etree.ElementBase.xpath(prs.part._element, "./p:extLst/p:ext[.//p14:sectionLst]",
                                      namespaces=_NS_P):
        ext.getparent().remove(ext)
    return prs


def adapt_size(prs: Presentation) -> str | None:
    """Fuerza el lienzo 16:9 de los diseños; devuelve el aviso si la plantilla tenía otro."""
    w, h = prs.slide_width, prs.slide_height
    if (w, h) == (SLIDE_W, SLIDE_H):
        return None
    prs.slide_width, prs.slide_height = SLIDE_W, SLIDE_H
    return (f"la plantilla era {w / 914400:.2f}×{h / 914400:.2f} in; "
            "se adaptó a 16:9, revisa el patrón")


def blank_layout(prs: Presentation):
    """Diseño 'Blank'/'En blanco' o, si no hay, el de menos marcadores de posición."""
    layouts = list(prs.slide_layouts)
    if not layouts:
        raise BuildError("la plantilla no tiene diseños")
    for lo in layouts:
        if lo.name.strip().lower() in ("blank", "en blanco", "vacío", "vacio"):
            return lo
    return min(layouts, key=lambda lo: len(lo.placeholders))
