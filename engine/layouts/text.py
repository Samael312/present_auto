"""Título + viñetas nativas (+ imagen opcional a la derecha)."""
from pptx.util import Inches

from engine.layouts.common import (
    BODY_H, BODY_PT, BODY_Y, CONTENT_W, GAP, MARGIN, SLIDE_W, BuildContext, LayoutResult,
    add_card, add_picture_or_placeholder, add_title, fit_paragraphs, new_textbox, paragraphs_height,
    write_bullets,
)

INSET_X, INSET_Y = Inches(0.5), Inches(0.4)
INDENT = Inches(0.42)
MIN_CARD_H = Inches(2.6)


def render(slide, data: dict, ctx: BuildContext, idx: int) -> LayoutResult:
    t, c = ctx.theme, ctx.theme.colors
    add_title(slide, data["title"], ctx)
    has_img = "image" in data
    card_w = Inches(7.6) if has_img else CONTENT_W
    w, h = card_w - 2 * INSET_X, BODY_H - 2 * INSET_Y
    bullets = data["bullets"]
    size = fit_paragraphs(bullets, w, h, family=t.body_font, weight=400, max_pt=BODY_PT[0],
                          min_pt=BODY_PT[1], field="bullets", indent=INDENT, gap=0.7)
    if not has_img:  # sin imagen, la tarjeta se ajusta al texto
        need = paragraphs_height(bullets, w, family=t.body_font, weight=400, size=size,
                                 indent=INDENT, gap=0.7)
        h = max(min(h, need + Inches(0.3)), MIN_CARD_H - 2 * INSET_Y)
    y = BODY_Y + int((BODY_H - h - 2 * INSET_Y) * 0.4)
    add_card(slide, MARGIN, y, card_w, h + 2 * INSET_Y, c["surface"], shadow=True)
    tb = new_textbox(slide, MARGIN + INSET_X, y + INSET_Y, w, h, anchor="middle")
    write_bullets(tb.text_frame, bullets, family=t.body_font, weight=400, size=size,
                  color=c["ink"], bullet_color=c["primary"], indent=INDENT, gap=0.7)

    if "image" in data:
        ix = MARGIN + card_w + GAP
        add_picture_or_placeholder(slide, ctx.image(idx), ix, BODY_Y, SLIDE_W - MARGIN - ix,
                                   BODY_H, data["title"], ctx)
    return LayoutResult()
