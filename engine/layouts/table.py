"""Tabla nativa de PowerPoint: cabecera de color y filas alternas."""
from pptx.enum.text import MSO_ANCHOR
from pptx.util import Emu, Inches

from engine.fit import measure_lines
from engine.layouts.common import (
    BODY_H, BODY_PT, BODY_Y, CONTENT_W, EMU_PER_PT, MARGIN, WIDTH_SAFETY, BuildContext,
    LayoutResult, TextOverflow, add_title, line_factor, rgb, text_width_pt, words_fit, write_text,
)

CELL_X, CELL_Y = Inches(0.18), Inches(0.06)
MAX_ROW_H = Inches(0.8)
NARROW_W = Inches(8.5)  # tablas de 2 columnas: más estrechas y centradas


def _col_widths(cols: list[list[str]], family: str, total: int) -> list[int]:
    need = [max(text_width_pt(s, family, 600, 20) for s in col) + 30 for col in cols]
    floor = sum(need) / len(need) * 0.6
    need = [max(n, floor) for n in need]
    ws = [int(total * n / sum(need)) for n in need]
    ws[-1] += total - sum(ws)
    return ws


def _row_heights(grid, widths, family, size, comfortable) -> list[int]:
    ls = line_factor(family)
    out = []
    for row in grid:
        lines = max(measure_lines(s, family, 600, size,
                                  (w - 2 * CELL_X) / EMU_PER_PT * WIDTH_SAFETY)
                    for s, w in zip(row, widths))
        out.append(max(comfortable, int(lines * size * ls * EMU_PER_PT + 2 * CELL_Y)))
    return out


def render(slide, data: dict, ctx: BuildContext, idx: int) -> LayoutResult:
    t, c = ctx.theme, ctx.theme.colors
    add_title(slide, data["title"], ctx)
    header, rows = data["header"], data["rows"]
    grid = [header] + rows
    total_w = CONTENT_W if len(header) > 2 else NARROW_W
    widths = _col_widths([list(col) for col in zip(*grid)], t.body_font, total_w)
    comfortable = min(MAX_ROW_H, BODY_H // len(grid))

    size, heights = float(BODY_PT[0]), None
    while size >= BODY_PT[1]:
        heights = _row_heights(grid, widths, t.body_font, size, comfortable)
        if sum(heights) <= BODY_H and all(
                words_fit(s, t.body_font, 600, size, (w - 2 * CELL_X) / EMU_PER_PT * WIDTH_SAFETY)
                for row in grid for s, w in zip(row, widths)):
            break
        size -= 1
    else:
        raise TextOverflow("rows")

    x = MARGIN + (CONTENT_W - total_w) // 2
    frame = slide.shapes.add_table(len(grid), len(header), Emu(x), Emu(BODY_Y), Emu(total_w),
                                   Emu(sum(heights)))
    table = frame.table
    for k, w in enumerate(widths):
        table.columns[k].width = Emu(w)
    for i, h in enumerate(heights):
        table.rows[i].height = Emu(h)
    for i, row in enumerate(grid):
        for k, text in enumerate(row):
            cell = table.cell(i, k)
            cell.margin_left = cell.margin_right = CELL_X
            cell.margin_top = cell.margin_bottom = CELL_Y
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            cell.fill.solid()
            if i == 0:
                cell.fill.fore_color.rgb = rgb(c["primary"])
                write_text(cell.text_frame, text, family=t.display_font, weight=600, size=size,
                           color="#FFFFFF")
            else:
                cell.fill.fore_color.rgb = rgb(c["surface"] if i % 2 else c["pink50"])
                write_text(cell.text_frame, text, family=t.body_font,
                           weight=600 if k == 0 else 400, size=size, color=c["ink"])
    return LayoutResult()
