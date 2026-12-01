"""Portada: tema, clase, módulo (si existe), nivel MCER y profesora."""
from pptx.enum.shapes import MSO_SHAPE
from pptx.util import Inches

from engine.layouts.common import (
    BuildContext, LayoutResult, add_blob, add_chip, add_picture_or_placeholder, add_shape,
    add_textbox,
)

LEFT = Inches(0.9)
TEXT_W = Inches(7.0)


def _decor(slide, ctx: BuildContext) -> None:
    c = ctx.theme.colors
    add_blob(slide, Inches(7.9), Inches(0.55), Inches(5.6), c["pink100"])
    add_blob(slide, Inches(11.3), Inches(4.7), Inches(2.4), c["primary"], 0.85)
    add_blob(slide, Inches(7.55), Inches(4.95), Inches(1.15), c["purple"], 0.18)
    add_blob(slide, Inches(12.1), Inches(0.75), Inches(0.55), c["amber"], 0.7)


def render(slide, data: dict, ctx: BuildContext, idx: int) -> LayoutResult:
    c, meta = ctx.theme.colors, ctx.meta
    _decor(slide, ctx)
    if "image" in data:
        add_picture_or_placeholder(slide, ctx.image(idx), Inches(8.5), Inches(1.15), Inches(4.4),
                                   Inches(4.4), meta["topic"], ctx, color=c["primary"], oval=True)

    x, y = LEFT, Inches(1.55)
    for text, fill, fg in (
        (f"Clase {meta['class']}", c["pink100"], c["dark"]),
        (meta.get("module"), c["surface"], c["ink"]),
        (f"{'Nivel' if ctx.es else 'Level'} {meta['level']}", c["primary"], "#FFFFFF"),
    ):
        if not text:
            continue
        chip = add_chip(slide, text, x, y, fill, text_color=fg, font=ctx.theme.body_font)
        x += chip.width + Inches(0.15)

    add_textbox(slide, meta["topic"], LEFT, Inches(2.25), TEXT_W, Inches(2.75),
                family=ctx.theme.display_font, weight=800, max_pt=72, min_pt=40, color=c["ink"],
                anchor="middle", field="meta.topic")
    bar = add_shape(slide, MSO_SHAPE.ROUNDED_RECTANGLE, LEFT + Inches(0.06), Inches(5.2),
                    Inches(1.1), Inches(0.1), c["primary"])
    bar.adjustments[0] = 0.5
    add_textbox(slide, meta["teacher"], LEFT, Inches(5.45), TEXT_W, Inches(0.6),
                family=ctx.theme.body_font, weight=500, max_pt=22, min_pt=16, color=c["muted"],
                field="meta.teacher")
    return LayoutResult()
