"""Créditos de imágenes (lo añade el build cuando una licencia exige atribución)."""
from pptx.util import Inches

from engine.layouts.common import (
    BODY_H, BODY_Y, CONTENT_W, MARGIN, BuildContext, LayoutResult, add_card, add_title,
    fit_paragraphs, new_textbox, paragraphs_height, write_bullets,
)

INSET = Inches(0.45)
INDENT = Inches(0.35)


def render(slide, data: dict, ctx: BuildContext, idx: int) -> LayoutResult:
    t, c = ctx.theme, ctx.theme.colors
    add_title(slide, "Créditos de las imágenes" if ctx.es else "Image credits", ctx)
    items = data["items"]
    if not items:
        return LayoutResult()
    w, h = CONTENT_W - 2 * INSET, BODY_H - 2 * INSET
    size = fit_paragraphs(items, w, h, family=t.body_font, weight=400, max_pt=18, min_pt=10,
                          field="items", indent=INDENT, gap=0.4)
    h = min(h, paragraphs_height(items, w, family=t.body_font, weight=400, size=size,
                                 indent=INDENT, gap=0.4) + Inches(0.2))
    add_card(slide, MARGIN, BODY_Y, CONTENT_W, h + 2 * INSET, c["surface"], shadow=True)
    tb = new_textbox(slide, MARGIN + INSET, BODY_Y + INSET, w, h, anchor="top")
    write_bullets(tb.text_frame, items, family=t.body_font, weight=400, size=size,
                  color=c["muted"], bullet_color=c["primary"], indent=INDENT, gap=0.4)
    return LayoutResult()
