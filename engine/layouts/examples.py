"""Ejemplos: frase en inglés destacada (+ traducción si el idioma es 'es'); tarjeta por clic."""
import math

from pptx.enum.shapes import MSO_SHAPE
from pptx.util import Inches

from engine.layouts.common import (
    BODY_H, BODY_Y, CONTENT_W, GAP, MARGIN, BuildContext, LayoutResult, add_card, add_shape,
    add_textbox, add_title, fit, write_text,
)

MAX_CARD_H = Inches(1.35)
BADGE = Inches(0.6)
PAD = Inches(0.3)


def render(slide, data: dict, ctx: BuildContext, idx: int) -> LayoutResult:
    t, c = ctx.theme, ctx.theme.colors
    add_title(slide, data["title"], ctx)
    items = data["items"]
    cols = 1 if len(items) <= 3 else 2
    rows = math.ceil(len(items) / cols)
    gap = Inches(0.25)
    cw = (CONTENT_W - (cols - 1) * GAP) // cols
    ch = min(MAX_CARD_H, (BODY_H - (rows - 1) * gap) // rows)
    tx = PAD + BADGE + Inches(0.3)
    tw = cw - tx - PAD
    with_es = ctx.es
    en_h = (ch - 2 * Inches(0.12)) * (0.58 if with_es else 1)
    es_h = (ch - 2 * Inches(0.12)) - en_h

    en_pt = min(fit(it["en"], tw, en_h, family=t.display_font, weight=600, max_pt=28,
                    min_pt=16, field=f"items[{j}].en") for j, it in enumerate(items))
    es_pt = 0
    if with_es:
        es_pt = min(fit(it["es"], tw, es_h, family=t.body_font, weight=400, max_pt=20,
                        min_pt=14, field=f"items[{j}].es") for j, it in enumerate(items))

    total_h = rows * ch + (rows - 1) * gap
    y0 = BODY_Y + (BODY_H - total_h) // 2
    clicks = []
    for j, it in enumerate(items):
        k, r = divmod(j, rows)  # por columnas: 1-2-3 a la izquierda, 4-5-6 a la derecha
        x, y = MARGIN + k * (cw + GAP), y0 + r * (ch + gap)
        g = slide.shapes.add_group_shape()
        add_card(g, x, y, cw, ch, c["surface"], shadow=True)
        badge = add_shape(g, MSO_SHAPE.OVAL, x + PAD, y + (ch - BADGE) // 2, BADGE, BADGE,
                          ctx.accent(j))
        badge.text_frame.margin_left = badge.text_frame.margin_right = 0
        write_text(badge.text_frame, str(j + 1), family=t.display_font, weight=700, size=20,
                   color="#FFFFFF", align="center")
        ty = y + Inches(0.12)
        add_textbox(g, it["en"], x + tx, ty, tw, en_h, family=t.display_font, weight=600,
                    max_pt=28, min_pt=16, color=c["ink"], anchor="bottom" if with_es else "middle",
                    size=en_pt)
        if with_es:
            add_textbox(g, it["es"], x + tx, ty + en_h, tw, es_h, family=t.body_font, weight=400,
                        max_pt=20, min_pt=14, color=c["muted"], italic=True, size=es_pt)
        clicks.append(g)
    return LayoutResult(click_shapes=clicks)
