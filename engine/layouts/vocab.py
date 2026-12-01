"""Vocabulario: una tarjeta (imagen + palabra + pista) por ítem; cada tarjeta aparece al clic."""
import math

from pptx.util import Inches

from engine.layouts.common import (
    BODY_H, BODY_Y, CONTENT_W, GAP, MARGIN, BuildContext, LayoutResult, add_card,
    add_picture_or_placeholder, add_textbox, add_title, fit,
)

PAD = Inches(0.2)
MAX_CARD_W = Inches(3.7)
WORD_H, HINT_H = Inches(0.75), Inches(0.8)


def _grid(n: int):
    cols = n if n <= 4 else 3
    rows = math.ceil(n / cols)
    cw = min(MAX_CARD_W, (CONTENT_W - (cols - 1) * GAP) // cols)
    ch = (BODY_H - (rows - 1) * GAP) // rows
    return cols, rows, cw, ch


def _boxes(cw, ch, rows):
    """Cajas relativas a la tarjeta: imagen, palabra, pista."""
    if rows == 1:  # tarjeta vertical: imagen arriba
        side = min(cw - 2 * PAD, ch - 2 * PAD - WORD_H - HINT_H)
        img = ((cw - side) // 2, PAD, side, side)
        ty = PAD + side + Inches(0.1)
        return img, (PAD, ty, cw - 2 * PAD, WORD_H), (PAD, ty + WORD_H, cw - 2 * PAD, HINT_H), \
            ty + WORD_H + HINT_H + PAD
    side = min(ch - 2 * PAD, int(cw * 0.3))  # tarjeta horizontal: imagen a la izquierda
    tx = PAD + side + PAD
    tw = cw - tx - PAD
    word_h = int((ch - 2 * PAD) * 0.42)
    return (PAD, (ch - side) // 2, side, side), (tx, PAD, tw, word_h), \
        (tx, PAD + word_h, tw, ch - 2 * PAD - word_h), ch


def render(slide, data: dict, ctx: BuildContext, idx: int) -> LayoutResult:
    t, c = ctx.theme, ctx.theme.colors
    add_title(slide, data["title"], ctx)
    items = data["items"]
    cols, rows, cw, ch = _grid(len(items))
    img_box, word_box, hint_box, used_h = _boxes(cw, ch, rows)
    ch = min(ch, used_h)
    align = "center" if rows == 1 else "left"

    word_pt = min(fit(it["word"], *word_box[2:], family=t.display_font, weight=700, max_pt=32,
                      min_pt=16, field=f"items[{j}].word") for j, it in enumerate(items))
    hints = [(j, it["hint"]) for j, it in enumerate(items) if it.get("hint")]
    hint_pt = min((fit(h, *hint_box[2:], family=t.body_font, weight=400, max_pt=20, min_pt=14,
                       field=f"items[{j}].hint") for j, h in hints), default=20)

    total_w = cols * cw + (cols - 1) * GAP
    total_h = rows * ch + (rows - 1) * GAP
    x0 = MARGIN + (CONTENT_W - total_w) // 2
    y0 = BODY_Y + (BODY_H - total_h) // 2
    clicks = []
    for j, it in enumerate(items):
        r, k = divmod(j, cols)
        in_row = min(cols, len(items) - r * cols)
        x = x0 + (cols - in_row) * (cw + GAP) // 2 + k * (cw + GAP)
        y = y0 + r * (ch + GAP)
        g = slide.shapes.add_group_shape()
        add_card(g, x, y, cw, ch, c["surface"], shadow=True)
        ix, iy, iw, ih = img_box
        add_picture_or_placeholder(g, ctx.image(idx, j), x + ix, y + iy, iw, ih, it["word"], ctx,
                                   color=ctx.accent(j))
        bx, by, bw, bh = word_box
        add_textbox(g, it["word"], x + bx, y + by, bw, bh, family=t.display_font, weight=700,
                    max_pt=32, min_pt=16, color=c["ink"], align=align, anchor="bottom",
                    size=word_pt)
        if it.get("hint"):
            bx, by, bw, bh = hint_box
            add_textbox(g, it["hint"], x + bx, y + by, bw, bh, family=t.body_font, weight=400,
                        max_pt=20, min_pt=14, color=c["muted"], align=align, size=hint_pt)
        clicks.append(g)
    return LayoutResult(click_shapes=clicks)
