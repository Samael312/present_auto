"""Quiz: pregunta grande, emoji opcional (editable) y opciones en fichas de color."""
from pptx.util import Inches

from engine.layouts.common import (
    CONTENT_W, MARGIN, SLIDE_H, BuildContext, LayoutResult, add_blob, add_card, add_chip,
    add_textbox, fit,
)
from engine.layouts.exercise import LETTERS, badge

EMOJI_FONT = "Segoe UI Emoji"
EMOJI_D = Inches(1.9)
Q_H = Inches(1.55)
Q_Y = Inches(0.95) + (Inches(1.9) - Q_H) // 2  # centrada con el círculo del emoji
TILES_Y = Inches(2.95)
TILE_GAP = Inches(0.3)


def render(slide, data: dict, ctx: BuildContext, idx: int) -> LayoutResult:
    t, c = ctx.theme, ctx.theme.colors
    add_blob(slide, Inches(11.2), Inches(-1.3), Inches(3.4), c["pink100"])
    add_chip(slide, "Quiz", MARGIN, Inches(0.45), c["primary"], font=t.display_font, size=16)

    qx = MARGIN
    if data.get("emoji"):
        ey = Inches(0.95)
        add_blob(slide, MARGIN, ey, EMOJI_D, c["pink100"])
        add_textbox(slide, data["emoji"], MARGIN, ey, EMOJI_D, EMOJI_D,
                    family=EMOJI_FONT, weight=400, max_pt=72, min_pt=72, color=c["ink"],
                    align="center", anchor="middle", size=72)
        qx = MARGIN + EMOJI_D + Inches(0.4)
    qw = MARGIN + CONTENT_W - qx
    add_textbox(slide, data["question"], qx, Q_Y, qw, Q_H, family=t.display_font, weight=700,
                max_pt=44, min_pt=28, color=c["ink"], anchor="middle", field="question")

    opts = data["options"]
    cols = 2
    rows = (len(opts) + 1) // 2
    tw = (CONTENT_W - TILE_GAP) // cols
    area_h = SLIDE_H - Inches(0.5) - TILES_Y
    th = min(Inches(1.7), (area_h - (rows - 1) * TILE_GAP) // rows)
    y0 = TILES_Y + (area_h - rows * th - (rows - 1) * TILE_GAP) // 2
    d = min(Inches(0.8), th - Inches(0.4))
    pad = Inches(0.3)
    text_x = pad + d + Inches(0.3)
    text_w = tw - text_x - pad
    size = min(fit(o, text_w, th - Inches(0.2), family=t.display_font, weight=700, max_pt=40,
                   min_pt=20, field=f"options[{k}]") for k, o in enumerate(opts))
    for k, o in enumerate(opts):
        r, col = divmod(k, cols)
        in_row = min(cols, len(opts) - r * cols)
        x = MARGIN + (cols - in_row) * (tw + TILE_GAP) // 2 + col * (tw + TILE_GAP)
        y = y0 + r * (th + TILE_GAP)
        color = ctx.accent(k)
        add_card(slide, x, y, tw, th, color, shadow=True)
        badge(slide, LETTERS[k], x + pad, y + (th - d) // 2, d, "#FFFFFF", ctx,
              text_color=color)
        add_textbox(slide, o, x + text_x, y + Inches(0.1), text_w, th - Inches(0.2),
                    family=t.display_font, weight=700, max_pt=40, min_pt=20, color="#FFFFFF",
                    anchor="middle", size=size)
    return LayoutResult()
