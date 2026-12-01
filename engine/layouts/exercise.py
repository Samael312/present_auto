"""Ejercicios (uno por `kind`): tarjetas amplias y legibles; las respuestas van en `answers`."""
import random

from pptx.enum.shapes import MSO_SHAPE
from pptx.oxml.ns import qn
from pptx.util import Emu, Inches

from engine.layouts.common import (
    BODY_Y, CONTENT_W, EMU_PER_PT, MARGIN, SLIDE_H, WIDTH_SAFETY, BuildContext,
    LayoutResult, TextOverflow, add_card, add_chip, add_shape, add_textbox, add_title, fit,
    style_run, text_width_pt, tint, write_text,
)

LETTERS = "abcdefgh"
PAD = Inches(0.22)
BADGE = Inches(0.56)
ROW_GAP = Inches(0.18)
MAX_ROW = Inches(1.6)
MAX_GAP = Inches(0.45)  # separación máxima entre filas cuando sobra espacio
INSTR_H = Inches(0.5)
BOTTOM = SLIDE_H - Inches(0.5)
Q_PT = (36, 16)  # grande para proyectar; `fit` reduce solo si hay muchos ítems


# --- barajado determinista y respuestas ---

def _shuffle(values: list, rng: random.Random) -> list[int]:
    """Permutación de índices que nunca deja la secuencia original (si coincide, rota 1)."""
    perm = list(range(len(values)))
    rng.shuffle(perm)
    if [values[k] for k in perm] == values:
        perm = perm[1:] + perm[:1]
    return perm


def match_order(ex: dict) -> list[int]:
    """Orden (índices de `pairs`) en que se muestra la columna derecha de un `match`."""
    return _shuffle([p["right"] for p in ex["pairs"]], random.Random(ex["id"]))


def order_words(ex: dict) -> list[list[str]]:
    """Palabras barajadas de cada ítem de un `order`."""
    rng = random.Random(ex["id"])
    out = []
    for it in ex["items"]:
        words = it["words"]
        out.append([words[k] for k in _shuffle(words, rng)])
    return out


def tf_labels(language: str = "en") -> tuple[str, str]:
    return ("Verdadero", "Falso") if language == "es" else ("True", "False")


def answer_lines(ex: dict, *, language: str = "en") -> list[str]:
    """Texto de cada respuesta de un ejercicio o quiz (`language="es"` → Verdadero/Falso)."""
    if ex.get("layout") == "quiz" or "kind" not in ex:
        return [f"Quiz: {LETTERS[ex['a']]}) {ex['options'][ex['a']]}"]
    kind = ex["kind"]
    if kind in ("gap", "translate"):
        return [f"{i}. {it['a']}" for i, it in enumerate(ex["items"], 1)]
    if kind == "choice":
        return [f"{i}. {LETTERS[it['a']]}) {it['options'][it['a']]}"
                for i, it in enumerate(ex["items"], 1)]
    if kind == "match":
        pos = {k: j for j, k in enumerate(match_order(ex))}
        return [f"{i + 1} → {LETTERS[pos[i]]}" for i in range(len(ex["pairs"]))]
    if kind == "order":
        return [f"{i}. {' '.join(it['words'])}" for i, it in enumerate(ex["items"], 1)]
    if kind == "truefalse":
        yes, no = tf_labels(language)
        return [f"{i}. {yes if it['a'] else no}" for i, it in enumerate(ex["items"], 1)]
    return []  # speak


# --- piezas ---

def badge(target, text: str, x, y, d, color: str, ctx: BuildContext, *,
          text_color: str = "#FFFFFF"):
    """Círculo de color con un número o letra."""
    b = add_shape(target, MSO_SHAPE.OVAL, x, y, d, d, color)
    tf = b.text_frame
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.word_wrap = False
    write_text(tf, text, family=ctx.theme.display_font, weight=700,
               size=max(11, round(d / EMU_PER_PT * 0.45)), color=text_color, align="center")
    return b


def labeled(tf, label: str, text: str, *, family: str, size: float, label_color: str,
            color: str, align: str = "left") -> None:
    """Un párrafo con etiqueta destacada ("b)") y texto normal."""
    write_text(tf, f"{label} ", family=family, weight=700, size=size, color=label_color,
               align=align)
    run = tf.paragraphs[0].add_run()
    run.text = text
    style_run(run, family=family, weight=600, size=size, color=color)


def _rows(n: int, top, height, max_h=MAX_ROW, gap=ROW_GAP):
    """Filas de alto acotado; el espacio sobrante se reparte entre filas y el bloque se centra."""
    h = min(max_h, (height - (n - 1) * gap) // n)
    if n > 1:
        gap = max(gap, min(MAX_GAP, (height - n * h) // (n - 1)))
    total = n * h + (n - 1) * gap
    y0 = top + (height - total) // 2
    return [y0 + j * (h + gap) for j in range(n)], h


def _badge_d(h):
    return min(Inches(0.8), max(BADGE, int(h * 0.5)), h - 2 * Inches(0.1))


def _chip_w(text: str, font: str, size: float):
    """Ancho que usa `add_chip` para ese texto."""
    return int(text_width_pt(text, font, 600, size) / WIDTH_SAFETY * EMU_PER_PT) + Inches(0.5)


def _card_row(target, ctx: BuildContext, j: int, x, y, w, h, number: str):
    """Tarjeta con número; devuelve la x donde empieza el contenido."""
    add_card(target, x, y, w, h, ctx.color("surface"), shadow=True)
    d = _badge_d(h)
    badge(target, number, x + PAD, y + (h - d) // 2, d, ctx.accent(j), ctx)
    return x + PAD + d + Inches(0.25)


# --- kinds ---

def _questions(slide, data, ctx, top, height, *, tf: bool = False):
    """gap / translate / truefalse: una fila por pregunta."""
    t, c = ctx.theme, ctx.theme.colors
    items = data["items"]
    ys, h = _rows(len(items), top, height)
    tx = PAD + _badge_d(h) + Inches(0.25)
    reserve = 0
    if tf:
        labels = tf_labels(ctx.language)
        chip_pt = 26 if h >= Inches(1.2) else 22 if h >= Inches(0.75) else 16
        chip_h = min(int(chip_pt * 2.1 * EMU_PER_PT), h - Inches(0.2))
        widths = [_chip_w(lb, t.body_font, chip_pt) for lb in labels]
        reserve = sum(widths) + Inches(0.15) + Inches(0.3)
    tw = CONTENT_W - tx - PAD - reserve
    th = h - 2 * Inches(0.08)
    size = min(fit(it["q"], tw, th, family=t.display_font, weight=600, max_pt=Q_PT[0],
                   min_pt=Q_PT[1], field=f"items[{j}].q") for j, it in enumerate(items))
    for j, (it, y) in enumerate(zip(items, ys)):
        x = _card_row(slide, ctx, j, MARGIN, y, CONTENT_W, h, str(j + 1))
        add_textbox(slide, it["q"], x, y + Inches(0.08), tw, th, family=t.display_font,
                    weight=600, max_pt=Q_PT[0], min_pt=Q_PT[1], color=c["ink"], anchor="middle",
                    size=size)
        if tf:
            cx = MARGIN + CONTENT_W - PAD - sum(widths) - Inches(0.15)
            for lb, w, col in zip(labels, widths, (c["green"], c["rose"])):
                add_chip(slide, lb, cx, y + (h - chip_h) // 2, tint(col, 0.22),
                         text_color=c["ink"], font=t.body_font, size=chip_pt, height=chip_h)
                cx += w + Inches(0.15)


def _choice(slide, data, ctx, top, height):
    t, c = ctx.theme, ctx.theme.colors
    items = data["items"]
    ys, h = _rows(len(items), top, height)
    tx = PAD + _badge_d(h) + Inches(0.25)
    inner = CONTENT_W - tx - PAD
    k_max = max(len(it["options"]) for it in items)
    opt_gap = Inches(0.15)
    oh = min(Inches(0.85), h - Inches(0.2))
    th = h - 2 * Inches(0.05)
    # ancho de cada opción: el que pide la más larga a 24 pt (1.0–3.0 in); si no caben, se
    # prueba qué parte de la fila dar a las opciones para que pregunta y opciones queden
    # lo más grandes posible a la vez
    widest = max(_chip_w(f"{LETTERS[k]}) {o}", t.display_font, 24) - Inches(0.2)
                 for it in items for k, o in enumerate(it["options"]))
    want = max(Inches(1.0), min(Inches(3.0), widest))
    best = None
    for share in (0.65, 0.6, 0.55, 0.5, 0.45, 0.4, 0.35):
        ow = min(want, (int(inner * share) - (k_max - 1) * opt_gap) // k_max)
        opt_area = k_max * ow + (k_max - 1) * opt_gap
        qw = inner - opt_area - Inches(0.3)
        try:
            q_pt = min(fit(it["q"], qw, th, family=t.display_font, weight=600,
                           max_pt=Q_PT[0], min_pt=Q_PT[1], field=f"items[{j}].q")
                       for j, it in enumerate(items))
            o_pt = min(fit(f"{LETTERS[k]}) {o}", ow - Inches(0.1), oh, family=t.display_font,
                           weight=600, max_pt=28, min_pt=14, field=f"items[{j}].options")
                       for j, it in enumerate(items) for k, o in enumerate(it["options"]))
        except TextOverflow as e:
            err = e
            continue
        score = (min(q_pt, o_pt), q_pt + o_pt)
        if best is None or score > best[0]:
            best = (score, ow, opt_area, qw, q_pt, o_pt)
    if best is None:
        raise err
    _, ow, opt_area, qw, q_pt, o_pt = best
    o_pt = min(o_pt, max(q_pt, 18))  # las opciones no eclipsan la pregunta
    for j, (it, y) in enumerate(zip(items, ys)):
        x = _card_row(slide, ctx, j, MARGIN, y, CONTENT_W, h, str(j + 1))
        add_textbox(slide, it["q"], x, y + Inches(0.05), qw, th, family=t.display_font,
                    weight=600, max_pt=Q_PT[0], min_pt=Q_PT[1], color=c["ink"], anchor="middle",
                    size=q_pt)
        ox = MARGIN + CONTENT_W - PAD - opt_area
        for k, o in enumerate(it["options"]):
            box = add_card(slide, ox + k * (ow + opt_gap), y + (h - oh) // 2, ow, oh,
                           c["pink50"])
            tf = box.text_frame
            tf.margin_left = tf.margin_right = Inches(0.05)
            tf.word_wrap = True
            labeled(tf, f"{LETTERS[k]})", o, family=t.display_font, size=o_pt,
                    label_color=c["primary"], color=c["ink"], align="center")


def _match(slide, data, ctx, top, height):
    t, c = ctx.theme, ctx.theme.colors
    pairs = data["pairs"]
    order = match_order(data)
    n = len(pairs)
    mid = Inches(1.6)
    cw = (CONTENT_W - mid) // 2
    ys, h = _rows(n, top, height, max_h=Inches(1.25), gap=Inches(0.14))
    d = _badge_d(h)
    tw = cw - PAD - d - Inches(0.25) - Inches(0.25)
    th = h - 2 * Inches(0.05)
    left_pt = min(fit(p["left"], tw, th, family=t.display_font, weight=600, max_pt=34,
                      min_pt=16, field=f"pairs[{j}].left") for j, p in enumerate(pairs))
    right_pt = min(fit(p["right"], tw, th, family=t.body_font, weight=500, max_pt=34,
                       min_pt=16, field=f"pairs[{j}].right") for j, p in enumerate(pairs))
    dot = Inches(0.16)
    rx = MARGIN + cw + mid
    for j, y in enumerate(ys):
        x = _card_row(slide, ctx, j, MARGIN, y, cw, h, str(j + 1))
        add_textbox(slide, pairs[j]["left"], x, y + Inches(0.05), tw, th, family=t.display_font,
                    weight=600, max_pt=34, min_pt=16, color=c["ink"], anchor="middle",
                    size=left_pt)
        add_shape(slide, MSO_SHAPE.OVAL, MARGIN + cw + Inches(0.12), y + (h - dot) // 2, dot, dot,
                  c["primary"])
        # columna derecha barajada, con letra
        add_card(slide, rx, y, cw, h, c["surface"], shadow=True)
        badge(slide, LETTERS[j], rx + cw - PAD - d, y + (h - d) // 2, d, c["pink100"], ctx,
              text_color=c["dark"])
        add_textbox(slide, pairs[order[j]]["right"], rx + Inches(0.3), y + Inches(0.05), tw, th,
                    family=t.body_font, weight=500, max_pt=34, min_pt=16, color=c["ink"],
                    anchor="middle", size=right_pt)
        add_shape(slide, MSO_SHAPE.OVAL, rx - Inches(0.12) - dot, y + (h - dot) // 2, dot, dot,
                  c["purple"])


def _flow(words: list[str], font: str, size: float, avail_w: int, hgap: int) -> list[list]:
    """Reparte las fichas en líneas: [[(palabra, ancho), ...], ...]."""
    lines: list[list] = [[]]
    used = 0
    for w in words:
        cw = _chip_w(w, font, size)
        if lines[-1] and used + hgap + cw > avail_w:
            lines.append([])
            used = 0
        used += (hgap if lines[-1] else 0) + cw
        lines[-1].append((w, cw))
    return lines


def _order(slide, data, ctx, top, height):
    t = ctx.theme
    shuffled = order_words(data)
    ys, h = _rows(len(shuffled), top, height, max_h=Inches(1.6))
    tx = PAD + _badge_d(h) + Inches(0.25)
    avail_w = CONTENT_W - tx - PAD
    hgap, vgap = Inches(0.14), Inches(0.1)
    avail_h = h - 2 * Inches(0.06)
    font = t.display_font

    def layout(size):
        chip_h = int(size * 1.7 * EMU_PER_PT)
        flows = []
        for words in shuffled:
            if any(_chip_w(w, font, size) > avail_w for w in words):
                return None
            lines = _flow(words, font, size, avail_w, hgap)
            if len(lines) * chip_h + (len(lines) - 1) * vgap > avail_h:
                return None
            flows.append(lines)
        return chip_h, flows

    size, res = 36, None
    while size >= 16 and (res := layout(size)) is None:
        size -= 1
    if res is None:
        raise TextOverflow("items")
    chip_h, flows = res
    for j, (lines, y) in enumerate(zip(flows, ys)):
        x = _card_row(slide, ctx, j, MARGIN, y, CONTENT_W, h, str(j + 1))
        block = len(lines) * chip_h + (len(lines) - 1) * vgap
        cy = y + (h - block) // 2
        for line in lines:
            cx = x
            for w, cw in line:
                add_chip(slide, w, cx, cy, tint(ctx.accent(j), 0.16), text_color=t.colors["ink"],
                         font=font, size=size, height=Emu(chip_h))
                cx += cw + hgap
            cy += chip_h + vgap


def _speak(slide, data, ctx, top, height):
    t, c = ctx.theme, ctx.theme.colors
    prompts = data["prompts"]
    gap = Inches(0.4)
    ys, h = _rows(len(prompts), top, height, max_h=Inches(1.6), gap=gap)
    x0 = MARGIN + Inches(0.3)
    w = CONTENT_W - Inches(0.6)
    d = _badge_d(h)
    tx = PAD + d + Inches(0.3)
    tw, th = w - tx - PAD, h - 2 * Inches(0.08)
    size = min(fit(p, tw, th, family=t.display_font, weight=600, max_pt=36, min_pt=18,
                   field=f"prompts[{j}]") for j, p in enumerate(prompts))
    for j, (p, y) in enumerate(zip(prompts, ys)):
        add_card(slide, x0, y, w, h, c["surface"], shadow=True)
        # cola del bocadillo: triángulo rectángulo volteado bajo la esquina izquierda
        tail = add_shape(slide, MSO_SHAPE.RIGHT_TRIANGLE, x0 + Inches(0.45), y + h - Inches(0.02),
                         Inches(0.38), int(gap * 0.6), c["surface"])
        tail._element.spPr.find(qn("a:xfrm")).set("flipV", "1")
        badge(slide, str(j + 1), x0 + PAD, y + (h - d) // 2, d, ctx.accent(j), ctx)
        add_textbox(slide, p, x0 + tx, y + Inches(0.08), tw, th, family=t.display_font,
                    weight=600, max_pt=36, min_pt=18, color=c["ink"], anchor="middle", size=size)


def render(slide, data: dict, ctx: BuildContext, idx: int) -> LayoutResult:
    t, c = ctx.theme, ctx.theme.colors
    add_title(slide, data["title"], ctx)
    top = BODY_Y
    if data.get("instructions"):
        add_textbox(slide, data["instructions"], MARGIN, BODY_Y - Inches(0.05), CONTENT_W,
                    INSTR_H, family=t.body_font, weight=500, max_pt=24, min_pt=16,
                    color=c["muted"], anchor="middle", field="instructions")
        top = BODY_Y + INSTR_H + Inches(0.1)
    height = BOTTOM - top
    kind = data["kind"]
    if kind in ("gap", "translate", "truefalse"):
        _questions(slide, data, ctx, top, height, tf=kind == "truefalse")
    elif kind == "choice":
        _choice(slide, data, ctx, top, height)
    elif kind == "match":
        _match(slide, data, ctx, top, height)
    elif kind == "order":
        _order(slide, data, ctx, top, height)
    else:
        _speak(slide, data, ctx, top, height)
    return LayoutResult()
