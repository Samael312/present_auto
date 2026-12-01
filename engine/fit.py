"""Medición y ajuste de texto con las fuentes reales (1 pt = 1 px)."""
from functools import lru_cache

from PIL import ImageFont

from engine.theme import font_file


@lru_cache(maxsize=256)
def _font(family: str, weight: int, size_px: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(font_file(family, weight)), size_px)


def _glyph_sig(font: ImageFont.FreeTypeFont, ch: str):
    mask = font.getmask(ch)
    return mask.size, bytes(mask)


@lru_cache(maxsize=4096)
def _has_glyph(path: str, ch: str) -> bool:
    """Un carácter sin glifo se dibuja como .notdef, igual que U+10FFFF."""
    font = _font_by_path(path)
    return _glyph_sig(font, ch) != _glyph_sig(font, "􏿿")


@lru_cache(maxsize=8)
def _font_by_path(path: str) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, 100)


class _Measurer:
    def __init__(self, family: str, weight: int, size_pt: float):
        self.size = size_pt
        # medir a escala fija y reescalar para admitir tamaños fraccionarios
        self.scale = size_pt / 100.0
        self.font = _font(family, weight, 100)
        self.path = str(font_file(family, weight))

    def char(self, ch: str) -> float:
        if _has_glyph(self.path, ch):
            return self.font.getlength(ch) * self.scale
        return self.size  # sin glifo (emoji): ancho = tamaño

    def text(self, s: str) -> float:
        if all(_has_glyph(self.path, c) for c in s):
            return self.font.getlength(s) * self.scale
        return sum(self.char(c) for c in s)


def _wrap(text: str, m: _Measurer, width_pt: float) -> int:
    total = 0
    for para in text.split("\n"):
        words = para.split()
        if not words:
            total += 1
            continue
        lines, cur = 1, 0.0
        space = m.char(" ")
        for w in words:
            ww = m.text(w)
            if cur == 0.0 and ww <= width_pt:
                cur = ww
            elif cur > 0.0 and cur + space + ww <= width_pt:
                cur += space + ww
            else:
                if cur > 0.0:
                    lines += 1
                if ww <= width_pt:
                    cur = ww
                else:  # palabra más ancha que la caja: partir por caracteres
                    cur = 0.0
                    for ch in w:
                        cw = m.char(ch)
                        if cur + cw > width_pt and cur > 0.0:
                            lines += 1
                            cur = 0.0
                        cur += cw
        total += lines
    return total


def measure_lines(text: str, family: str, weight: int, size_pt: float, width_pt: float) -> int:
    return _wrap(text, _Measurer(family, weight, size_pt), width_pt)


def fit_size(text: str, family: str, weight: int, box_w_pt: float, box_h_pt: float,
             max_pt: float, min_pt: float, line_spacing: float = 1.2) -> float | None:
    """Mayor tamaño (pasos de 1 pt) que cabe en la caja; None si ni min_pt cabe."""
    size = float(max_pt)
    while size >= min_pt:
        lines = measure_lines(text, family, weight, size, box_w_pt)
        if lines * size * line_spacing <= box_h_pt:
            return size
        size -= 1
    return None
