"""Gramática: regla destacada, fórmula en bloques de color y notas."""
from pptx.enum.shapes import MSO_SHAPE
from pptx.util import Inches

from engine.layouts.common import (
    BODY_H, BODY_PT, BODY_Y, CONTENT_W, MARGIN, BuildContext, LayoutResult, add_card,
    add_shape, add_textbox, add_title, fit, fit_paragraphs, new_textbox, write_bullets,
)

BLOCK_GAP = Inches(0.25)
INDENT = Inches(0.4)


def render(slide, data: dict, ctx: BuildContext, idx: int) -> LayoutResult:
    t, c = ctx.theme, ctx.theme.colors
    add_title(slide, data["title"], ctx)
    notes = data.get("notes") or []
    if notes:
        rule_y, rule_h, f_y, f_h = BODY_Y, Inches(1.3), BODY_Y + Inches(1.6), Inches(1.1)
    else:
        rule_y, rule_h = BODY_Y + Inches(0.45), Inches(1.6)
        f_y, f_h = BODY_Y + Inches(2.45), Inches(1.4)

    # regla
    add_card(slide, MARGIN, rule_y, CONTENT_W, rule_h, c["surface"], shadow=True)
    pill = add_shape(slide, MSO_SHAPE.ROUNDED_RECTANGLE, MARGIN + Inches(0.25),
                     rule_y + Inches(0.25), Inches(0.09), rule_h - Inches(0.5), c["primary"])
    pill.adjustments[0] = 0.5
    add_textbox(slide, data["rule"], MARGIN + Inches(0.55), rule_y + Inches(0.12),
                CONTENT_W - Inches(0.9), rule_h - Inches(0.24), family=t.body_font, weight=500,
                max_pt=28, min_pt=BODY_PT[1], color=c["ink"], anchor="middle", field="rule")

    # fórmula
    formula = data["formula"]
    n = len(formula)
    bw = (CONTENT_W - (n - 1) * BLOCK_GAP) // n
    inner_w, inner_h = bw - Inches(0.3), f_h - Inches(0.2)
    f_pt = min(fit(f, inner_w, inner_h, family=t.display_font, weight=700, max_pt=30, min_pt=18,
                   field=f"formula[{j}]") for j, f in enumerate(formula))
    for j, f in enumerate(formula):
        x = MARGIN + j * (bw + BLOCK_GAP)
        add_card(slide, x, f_y, bw, f_h, ctx.accent(j), shadow=True)
        add_textbox(slide, f, x + Inches(0.15), f_y + Inches(0.1), inner_w, inner_h,
                    family=t.display_font, weight=700, max_pt=30, min_pt=18, color="#FFFFFF",
                    align="center", anchor="middle", size=f_pt)

    # notas
    if notes:
        ny = f_y + f_h + Inches(0.35)
        nh = BODY_Y + BODY_H - ny
        x, w = MARGIN + Inches(0.1), CONTENT_W - Inches(0.2)
        size = fit_paragraphs(notes, w, nh, family=t.body_font, weight=400, max_pt=22,
                              min_pt=BODY_PT[1], field="notes", indent=INDENT, gap=0.45)
        tb = new_textbox(slide, x, ny, w, nh, anchor="top")
        write_bullets(tb.text_frame, notes, family=t.body_font, weight=400, size=size,
                      color=c["ink"], bullet_color=c["primary"], indent=INDENT, gap=0.45)
    return LayoutResult()
