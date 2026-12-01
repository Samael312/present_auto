"""Separador de sección: título grande y subtítulo opcional."""
from pptx.enum.shapes import MSO_SHAPE
from pptx.util import Inches

from engine.layouts.common import BuildContext, LayoutResult, add_blob, add_shape, add_textbox

LEFT = Inches(0.9)
TEXT_W = Inches(8.6)


def render(slide, data: dict, ctx: BuildContext, idx: int) -> LayoutResult:
    c = ctx.theme.colors
    add_blob(slide, Inches(9.3), Inches(-1.2), Inches(5.6), c["pink100"])
    add_blob(slide, Inches(10.9), Inches(4.3), Inches(3.4), c["purple"], 0.12)
    add_blob(slide, Inches(9.6), Inches(5.6), Inches(0.7), c["primary"], 0.9)

    add_textbox(slide, data["title"], LEFT, Inches(1.6), TEXT_W, Inches(2.6),
                family=ctx.theme.display_font, weight=800, max_pt=60, min_pt=36, color=c["ink"],
                anchor="bottom", field="title")
    bar = add_shape(slide, MSO_SHAPE.ROUNDED_RECTANGLE, LEFT + Inches(0.06), Inches(4.4),
                    Inches(1.1), Inches(0.1), c["primary"])
    bar.adjustments[0] = 0.5
    if data.get("subtitle"):
        add_textbox(slide, data["subtitle"], LEFT, Inches(4.7), TEXT_W, Inches(1.4),
                    family=ctx.theme.body_font, weight=500, max_pt=28, min_pt=18,
                    color=c["muted"], field="subtitle")
    return LayoutResult()
