"""Hoja de contacto: rejilla de PNG con el número de cada diapositiva."""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

_CELL_W = 480
_GAP = 12
_BG = (241, 243, 245)
_BADGE = (233, 30, 140)


def _font(size: int):
    for name in ("arialbd.ttf", "arial.ttf", "DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def contact_sheet(pngs: list[Path], out: Path, cols: int = 4) -> Path:
    """Rejilla de `cols` columnas con el nº de diapositiva en cada casilla."""
    if not pngs:
        raise ValueError("no hay imágenes para la hoja de contacto")
    cols = max(1, min(cols, len(pngs)))
    rows = -(-len(pngs) // cols)
    cell_h = round(_CELL_W * 9 / 16)
    sheet = Image.new("RGB", (cols * _CELL_W + (cols + 1) * _GAP,
                              rows * cell_h + (rows + 1) * _GAP), _BG)
    draw = ImageDraw.Draw(sheet)
    font = _font(22)
    for i, p in enumerate(pngs):
        r, c = divmod(i, cols)
        x, y = _GAP + c * (_CELL_W + _GAP), _GAP + r * (cell_h + _GAP)
        with Image.open(p) as im:
            sheet.paste(im.convert("RGB").resize((_CELL_W, cell_h), Image.LANCZOS), (x, y))
        label = str(i + 1)
        w = max(34, int(draw.textlength(label, font=font)) + 16)
        draw.rounded_rectangle((x + 8, y + 8, x + 8 + w, y + 44), 8, fill=_BADGE)
        draw.text((x + 8 + w / 2, y + 26), label, fill="white", font=font, anchor="mm")
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out, format="PNG")
    return out
