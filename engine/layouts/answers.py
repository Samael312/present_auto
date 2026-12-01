"""Respuestas: soluciones de los ejercicios/quiz referenciados; cada línea aparece con un clic."""
from pptx.util import Inches

from engine.layouts.common import (
    BODY_Y, CONTENT_W, EMU_PER_PT, GAP, MARGIN, SLIDE_H, WIDTH_SAFETY, BuildContext,
    LayoutResult, TextOverflow, add_card, add_textbox, add_title, line_factor,
)
from engine.fit import measure_lines
from engine.layouts.exercise import answer_lines, labeled

BOTTOM = SLIDE_H - Inches(0.5)
PAD_X = Inches(0.18)
SIZES = range(26, 13, -1)


def _blocks(data: dict, ctx: BuildContext) -> list[tuple[str | None, list[str]]]:
    out = []
    for ref in data["refs"]:
        ex = ctx.exercises[ref]
        lines = answer_lines(ex, language=ctx.language)
        if lines:
            out.append((None if ex.get("layout") == "quiz" else ex.get("title"), lines))
    return out


def _metrics(size: float, family: str):
    """Altos (EMU) de cabecera, línea de texto, separaciones."""
    pt = EMU_PER_PT * size
    return {"head": int(pt * 1.55), "pad": int(pt * 0.6), "gap": int(pt * 0.35),
            "before_head": int(pt * 0.55), "line": pt * line_factor(family)}


def _place(blocks, size, cols, height, t):
    """Reparte cabeceras y líneas por columnas; None si no cabe."""
    col_w = (CONTENT_W - (cols - 1) * GAP) // cols
    w_pt = (col_w - 2 * PAD_X) / EMU_PER_PT * WIDTH_SAFETY
    m = _metrics(size, t.display_font)
    col, y, placed = 0, 0, []

    def pill_h(text):
        n = measure_lines(text, t.display_font, 600, size, w_pt)
        return int(n * m["line"] + m["pad"])

    for head, lines in blocks:
        items = ([("head", head, m["head"])] if head else []) + \
                [("line", ln, pill_h(ln)) for ln in lines]
        for k, (kind, text, h) in enumerate(items):
            need = h + m["gap"] + pill_h(lines[0]) if kind == "head" else h  # sin cabecera huérfana
            sep = 0 if y == 0 else (m["before_head"] if kind == "head" or k == 0 else m["gap"])
            if y + sep + need > height:
                col, y, sep = col + 1, 0, 0
                if col >= cols or need > height:
                    return None
                if kind == "line" and head and k > 1:  # el bloque sigue: repetir cabecera
                    if m["head"] + m["gap"] + h > height:
                        return None
                    placed.append(("head", f"{head} (cont.)", col, 0, m["head"]))
                    y, sep = m["head"], m["gap"]
            placed.append((kind, text, col, y + sep, h))
            y += sep + h
    return col_w, placed


def render(slide, data: dict, ctx: BuildContext, idx: int) -> LayoutResult:
    t, c = ctx.theme, ctx.theme.colors
    add_title(slide, "Respuestas" if ctx.es else "Answers", ctx)
    blocks = _blocks(data, ctx)
    height = BOTTOM - BODY_Y
    res = None
    for size in SIZES:
        for cols in (1, 2, 3, 4):
            if (res := _place(blocks, size, cols, height, t)) is not None:
                break
        if res is not None:
            break
    if res is None:
        raise TextOverflow("refs")
    col_w, placed = res
    clicks = []
    for kind, text, col, y, h in placed:
        x = MARGIN + col * (col_w + GAP)
        if kind == "head":
            add_textbox(slide, text, x, BODY_Y + y, col_w, h, family=t.display_font, weight=700,
                        max_pt=size, min_pt=size, color=c["primary"], anchor="bottom",
                        size=round(size * 0.85))
            continue
        pill = add_card(slide, x, BODY_Y + y, col_w, h, c["surface"], shadow=True)
        tf = pill.text_frame
        tf.word_wrap = True
        tf.margin_left = tf.margin_right = PAD_X
        tf.margin_top = tf.margin_bottom = 0
        label, _, rest = text.partition(" ")
        labeled(tf, label, rest, family=t.display_font, size=size, label_color=c["primary"],
                color=c["ink"])
        clicks.append(pill)
    return LayoutResult(click_shapes=clicks)
