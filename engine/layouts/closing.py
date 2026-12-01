"""Cierre: título centrado y mensaje opcional."""
from pptx.enum.shapes import MSO_SHAPE
from pptx.util import Inches

from engine.layouts.common import (
    SLIDE_W, BuildContext, LayoutResult, add_blob, add_shape, add_textbox,
)

TEXT_W = Inches(10.0)
LEFT = (SLIDE_W - TEXT_W) // 2


def render(slide, data: dict, ctx: BuildContext, idx: int) -> LayoutResult:
    c = ctx.theme.colors
    add_blob(slide, Inches(-1.6), Inches(-1.8), Inches(4.6), c["pink100"])
    add_blob(slide, Inches(10.6), Inches(4.6), Inches(4.4), c["purple"], 0.12)
    add_blob(slide, Inches(11.2), Inches(1.0), Inches(0.6), c["primary"], 0.9)
    add_blob(slide, Inches(1.4), Inches(5.9), Inches(0.4), c["amber"], 0.8)

    add_textbox(slide, data["title"], LEFT, Inches(1.7), TEXT_W, Inches(2.4),
                family=ctx.theme.display_font, weight=800, max_pt=66, min_pt=40, color=c["ink"],
                align="center", anchor="bottom", field="title")
    bar = add_shape(slide, MSO_SHAPE.ROUNDED_RECTANGLE, (SLIDE_W - Inches(1.1)) // 2,
                    Inches(4.3), Inches(1.1), Inches(0.1), c["primary"])
    bar.adjustments[0] = 0.5
    if data.get("text"):
        add_textbox(slide, data["text"], LEFT, Inches(4.6), TEXT_W, Inches(1.3),
                    family=ctx.theme.body_font, weight=500, max_pt=28, min_pt=18,
                    color=c["muted"], align="center", field="text")
    return LayoutResult()
