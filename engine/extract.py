"""Extracción de .pdf y .pptx a content.json + PNG de páginas."""
import io
import json
import re
import shutil
from pathlib import Path

from engine import paths
from engine.errors import EngineError

PDF_DPI = 110
IMAGE_ONLY_MAX_CHARS = 20
IMAGE_ONLY_MIN_COVER = 0.25
TERM_MIN, TERM_MAX = 2, 60
QUOTE_MAX_WORDS = 8
_QUOTE_RE = re.compile('"([^"\\n]+)"|\u201c([^\u201d\\n]+)\u201d')
_LABELS = {"example", "examples", "ejemplo", "ejemplos"}
_SEPARATORS = ("-", "\u2013", "\u2014", ":")


def extract(src: Path, name: str | None = None) -> dict:
    """Extrae `src` (.pdf/.pptx/.md/.txt/.docx) a media/work/<name>/ y devuelve el contenido."""
    src = Path(src)
    ext = src.suffix.lower()
    if ext not in (".pdf", ".pptx", ".md", ".txt", ".docx"):
        raise EngineError(f"formato no soportado: {ext} (usa .pptx, .pdf, .md, .txt o .docx)")
    if not src.is_file():
        raise EngineError(f"no existe el archivo: {src}")
    name = name or paths.safe_name(src.name)
    final = paths.work_dir(name)
    tmp = final.with_name(final.name + ".tmp")
    if tmp.exists():
        shutil.rmtree(tmp)
    paths.ensure_dir(tmp)
    try:
        if ext == ".pdf":
            data = _extract_pdf(src, tmp)
        elif ext in (".md", ".txt"):
            data = _extract_text(src, tmp)
        elif ext == ".docx":
            data = _extract_text(src, tmp, lines=_docx_lines(src), is_md=True)
        else:
            data = _extract_pptx(src, tmp)
        data["name"] = name
        data["keyTerms"] = _dedupe(data.pop("_terms"))
        (tmp / "content.json").write_text(
            json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        if final.exists():
            shutil.rmtree(final)
        tmp.rename(final)
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    return data


def _dedupe(terms: list[str]) -> list[str]:
    seen, out = set(), []
    for t in terms:
        k = t.casefold()
        if k not in seen:
            seen.add(k)
            out.append(t)
    return out


def _levels(sizes: list[float]) -> list[int]:
    """0 = tamaño máximo de la página, 1 = subtítulo, 2 = cuerpo."""
    if not sizes:
        return []
    mx = max(sizes)
    out = []
    for s in sizes:
        if s >= mx - 0.5:
            out.append(0)
        elif s >= 0.65 * mx:
            out.append(1)
        else:
            out.append(2)
    return out


def _line_terms(runs: list[tuple[str, bool]]) -> list[str]:
    """Términos clave de una línea: fragmento en negrita seguido de '-' o ':'."""
    terms: list[str] = []
    i = 0
    while i < len(runs):
        if not runs[i][1]:
            i += 1
            continue
        j = i
        bold = ""
        while j < len(runs) and runs[j][1]:
            bold += runs[j][0]
            j += 1
        rest = "".join(t for t, _ in runs[j:]).lstrip()
        term = bold.strip()
        if rest[:1] in _SEPARATORS or term.endswith(_SEPARATORS):
            term = term.rstrip(" :-\u2013\u2014").strip()
            if TERM_MIN <= len(term) <= TERM_MAX and term.casefold() not in _LABELS:
                terms.append(term)
        i = j
    return terms


def _quoted(text: str) -> list[str]:
    out = []
    for m in _QUOTE_RE.finditer(text):
        q = (m.group(1) or m.group(2)).strip()
        if q and len(q.split()) <= QUOTE_MAX_WORDS:
            out.append(q)
    return out


def _table_terms(tables: list[list[list[str]]]) -> list[str]:
    return [row[0].strip() for t in tables for row in t if row and row[0].strip()]


# ---------------------------------------------------------------- guion .md/.txt
_MD_HEADING = re.compile(r"^#{1,6}\s+")
_BULLET = re.compile(r"^(?:[-*+]|\d+[.)])\s+")
_TABLE_SEP = re.compile(r"^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$")
_BOLD_LABELS = _LABELS | {"vocabulary", "vocabulario", "remember", "recuerda", "note", "nota",
                          "grammar", "gramática", "gramatica", "tip", "rule", "regla"}
_CELL_SPLIT = re.compile(r"(?<!\\)\|")
_BOLD_RE = re.compile(r"\*\*(.+?)\*\*|__(.+?)__")


def _read_script(src: Path) -> list[str]:
    raw = src.read_bytes()
    encs = ("utf-16",) if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else ("utf-8-sig", "cp1252")
    for enc in encs:
        try:
            text = raw.decode(enc)
        except UnicodeDecodeError:
            continue
        if "\x00" not in text:
            return text.splitlines()
    raise EngineError("no puedo leer el guion (codificación)")


def _strip_marks(s: str) -> str:
    return s.replace("**", "").replace("__", "").strip()


def _is_txt_heading(line: str, nxt: str | None) -> bool:
    s = line.strip()
    if not s or not nxt or not nxt.strip():
        return False
    return (s.isupper() and sum(c.isalpha() for c in s) >= 3) or s.endswith(":")


def _indent(line: str) -> int:
    lead = line[: len(line) - len(line.lstrip(" \t"))]
    return len(lead) + lead.count("\t")  # tab = 2 espacios


def _extract_text(src: Path, out: Path, *, lines: list[str] | None = None,
                  is_md: bool | None = None) -> dict:
    """Guion en texto. `lines`/`is_md` permiten pasar texto ya convertido (p. ej. desde Word)."""
    if lines is None:
        lines = _read_script(src)
    if is_md is None:
        is_md = src.suffix.lower() == ".md"
    sections: list[dict] = []
    terms: list[str] = []

    def section() -> dict:
        if not sections:
            sections.append({"texts": [], "tables": []})
        return sections[-1]

    # niveles por rango de sangría (0/2/4 o 0/4/8 → 1/2/3)
    widths = sorted({_indent(l) for l in lines if l.strip() and not l.strip().startswith("|")})
    rank = {w: r for r, w in enumerate(widths)}
    table: dict | None = None
    for i, line in enumerate(lines):
        s = line.strip()
        if s.startswith("|"):
            if _TABLE_SEP.match(s):
                if table is not None and len(table["rows"]) == 1:
                    table["header"] = True
                continue
            cells = [_strip_marks(c.replace("\\|", "|")) for c in _CELL_SPLIT.split(s.strip("|"))]
            if table is None:
                table = {"rows": [], "header": False}
                section()["tables"].append(table)
            table["rows"].append(cells)
            continue
        table = None
        if not s:
            continue
        nxt = next((l for l in lines[i + 1:] if l.strip()), None)
        heading = bool(_MD_HEADING.match(s)) if is_md else _is_txt_heading(line, nxt)
        if heading:
            sections.append({"texts": [], "tables": []})
            text, level = _MD_HEADING.sub("", s), 0
            if is_md:
                text = re.sub(r"\s+#+\s*$", "", text)
        else:
            text, level = _BULLET.sub("", s), 1 + rank[_indent(line)]
        bold = bool(re.fullmatch(r"\*\*[^*]+\*\*|__[^_]+__", text))
        for m in ([] if heading else _BOLD_RE.finditer(text)):
            term = (m.group(1) or m.group(2)).strip().rstrip(" :-\u2013\u2014").strip()
            if term.casefold() not in _BOLD_LABELS:
                terms.append(term)
        clean = _strip_marks(text)
        terms.extend(_quoted(clean))
        if clean:
            section()["texts"].append({"text": clean, "size": None, "bold": bold, "level": level})

    pages = [sec for sec in sections if sec["texts"] or sec["tables"]]
    if not any(p["texts"] or any(any(c for c in r) for t in p["tables"] for r in t["rows"]) for p in pages):
        raise EngineError("el guion está vacío")
    out_pages = []
    for n, p in enumerate(pages, 1):
        # la fila de cabecera (seguida de |---|) no es contenido de clase
        terms.extend(_table_terms([t["rows"][1:] if t["header"] else t["rows"] for t in p["tables"]]))
        out_pages.append({"n": n, "texts": p["texts"], "tables": [t["rows"] for t in p["tables"]],
                          "images": [], "imageOnly": False, "png": None})
    terms = [t for t in terms if TERM_MIN <= len(t) <= TERM_MAX]
    return {"source": str(src), "kind": "script", "size": None, "pages": out_pages, "_terms": terms}


# ---------------------------------------------------------------- Word .docx
_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
# ids de estilo de título en Word (inglés y español: "Ttulo1" = "Título 1")
_DOCX_HEADING = re.compile(r"(?i)^(heading|t[ií]?tulo|ttulo|title|subtitle|subt[ií]tulo)\s*(\d*)$")


def _docx_runs(p) -> str:
    """Texto de un párrafo; las palabras en negrita salen como **x** (keyTerms)."""
    out = []
    for r in p.iter(f"{_W}r"):
        parts = []
        for ch in r:
            if ch.tag == f"{_W}t":
                parts.append(ch.text or "")
            elif ch.tag in (f"{_W}br", f"{_W}cr"):
                parts.append("\n")  # salto de línea dentro del párrafo
            elif ch.tag == f"{_W}tab":
                parts.append(" ")
        text = "".join(parts)
        if not text:
            continue
        b = r.find(f"{_W}rPr/{_W}b")
        bold = b is not None and b.get(f"{_W}val", "true") not in ("0", "false")
        if bold and text.strip():
            lead, core, trail = text[: len(text) - len(text.lstrip())], text.strip(), text[len(text.rstrip()):]
            out.append(f"{lead}**{core}**{trail}")
        else:
            out.append(text)
    return re.sub(r"\*\*\*\*", "", "".join(out)).strip()


def _docx_cell(tc) -> str:
    """Texto de una celda: párrafos y saltos de línea separados con ' — ' (p. ej. 'Unidad 1 — Alfabeto')."""
    trozos = []
    for p in tc.iter(f"{_W}p"):
        for linea in _docx_runs(p).replace("**", "").split("\n"):
            if linea.strip():
                trozos.append(linea.strip())
    return " — ".join(trozos)


def _docx_lines(src: Path) -> list[str]:
    """Convierte un .docx en líneas markdown: títulos (#), listas con sangría, tablas (|)."""
    import zipfile

    from lxml import etree

    try:
        with zipfile.ZipFile(src) as z:
            xml = z.read("word/document.xml")
        root = etree.fromstring(xml)
    except (zipfile.BadZipFile, KeyError, etree.XMLSyntaxError) as e:
        raise EngineError(f"no puedo leer el Word (¿está dañado o es .doc antiguo?): {src.name}") from e
    body = root.find(f"{_W}body")
    lines: list[str] = []
    for el in (body if body is not None else []):
        if el.tag == f"{_W}p":
            text = re.sub(r"\s*\n\s*", " ", _docx_runs(el)).strip()
            if not text:
                continue
            style = el.find(f"{_W}pPr/{_W}pStyle")
            sid = style.get(f"{_W}val", "") if style is not None else ""
            m = _DOCX_HEADING.match(sid)
            ilvl = el.find(f"{_W}pPr/{_W}numPr/{_W}ilvl")
            if m:
                n = int(m.group(2)) if m.group(2) else 1
                lines.append("#" * max(1, min(6, n)) + " " + text.replace("**", ""))
            elif ilvl is not None or el.find(f"{_W}pPr/{_W}numPr") is not None:
                lvl = int(ilvl.get(f"{_W}val", "0")) if ilvl is not None else 0
                lines.append("  " * (lvl + 1) + "- " + text)
            else:
                lines.append(text)
            lines.append("")
        elif el.tag == f"{_W}tbl":
            for k, row in enumerate(el.iter(f"{_W}tr")):
                if k == 1:  # en Word la 1.ª fila suele ser cabecera: no da keyTerms
                    lines.append("|---|")
                cells = [_docx_cell(tc).replace("|", "\\|") for tc in row.iter(f"{_W}tc")]
                lines.append("| " + " | ".join(cells) + " |")
            lines.append("")
    return lines


# ---------------------------------------------------------------- PDF
def _extract_pdf(src: Path, out: Path) -> dict:
    import pymupdf

    try:
        doc = pymupdf.open(src)
    except Exception as e:
        raise EngineError(f"no se pudo abrir el PDF: {e}") from e
    pages, terms = [], []
    with doc:
        first = doc[0].rect if len(doc) else pymupdf.Rect(0, 0, 0, 0)
        for idx, page in enumerate(doc, start=1):
            nn = f"{idx:02d}"
            lines = []  # (text, size, bold, runs)
            for block in page.get_text("dict")["blocks"]:
                if block.get("type") != 0:
                    continue
                for line in block["lines"]:
                    spans = [s for s in line["spans"] if s["text"].strip()]
                    if not spans:
                        continue
                    text = "".join(s["text"] for s in line["spans"]).strip()
                    size = max(s["size"] for s in spans)
                    bold = all(s["flags"] & 16 for s in spans)
                    runs = [(s["text"], bool(s["flags"] & 16)) for s in line["spans"]]
                    lines.append((text, size, bold, runs))
            levels = _levels([ln[1] for ln in lines])
            texts = [
                {"text": t, "size": round(sz, 1), "bold": b, "level": lv}
                for (t, sz, b, _), lv in zip(lines, levels)
            ]

            tables = []
            try:
                for tb in page.find_tables().tables:
                    rows = [[(c or "").strip() for c in r] for r in tb.extract()]
                    rows = [r for r in rows if any(c for c in r)]
                    if rows:
                        tables.append(rows)
            except Exception:
                tables = []

            images = []
            for k, info in enumerate(page.get_images(full=True), start=1):
                try:
                    pix = pymupdf.Pixmap(doc, info[0])
                    if pix.colorspace is None or pix.n - pix.alpha > 3:
                        pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
                    fn = f"img_{nn}_{k}.png"
                    pix.save(out / fn)
                    images.append(fn)
                except Exception:
                    continue

            area = page.rect.width * page.rect.height
            cover = 0.0
            for im in page.get_image_info():
                r = pymupdf.Rect(im["bbox"]) & page.rect
                if area and not r.is_empty:
                    cover = max(cover, r.width * r.height / area)
            chars = sum(len(ln[0]) for ln in lines)
            image_only = chars < IMAGE_ONLY_MAX_CHARS and cover >= IMAGE_ONLY_MIN_COVER

            png = f"page_{nn}.png"
            page.get_pixmap(dpi=PDF_DPI).save(out / png)

            for text, _, _, runs in lines:
                terms += _line_terms(runs)
                terms += _quoted(text)
            terms += _table_terms(tables)

            pages.append(
                {
                    "n": idx,
                    "texts": texts,
                    "tables": tables,
                    "images": images,
                    "imageOnly": image_only,
                    "png": png,
                }
            )
    return {
        "source": str(src),
        "kind": "pdf",
        "size": [round(first.width), round(first.height)],
        "pages": pages,
        "_terms": terms,
    }


# --------------------------------------------------------------- PPTX
def _pptx_pngs(src: Path, out: Path, pages: list[dict]) -> None:
    """Rellena `png` de cada página con PowerPoint; sin él deja None y avisa."""
    from engine import office

    if not office.powerpoint_available():
        print("aviso: sin PowerPoint no hay PNG de las diapositivas")
        return
    try:
        pngs = office.export_pngs(src, out, prefix="page")
    except EngineError as e:
        print(f"aviso: no se generaron los PNG de las diapositivas ({e})")
        return
    for page, png in zip(pages, pngs):
        page["png"] = png.name


def _extract_pptx(src: Path, out: Path) -> dict:
    from pptx import Presentation
    from pptx.enum.shapes import MSO_SHAPE_TYPE, PP_PLACEHOLDER

    try:
        prs = Presentation(str(src))
    except Exception as e:
        raise EngineError(f"no se pudo abrir el PPTX: {e}") from e
    sw, sh = prs.slide_width, prs.slide_height
    title_types = (PP_PLACEHOLDER.TITLE, PP_PLACEHOLDER.CENTER_TITLE)

    def walk(shapes):
        for s in shapes:
            if s.shape_type == MSO_SHAPE_TYPE.GROUP:
                yield from walk(s.shapes)
            else:
                yield s

    pages, terms = [], []
    for idx, slide in enumerate(prs.slides, start=1):
        nn = f"{idx:02d}"
        texts, tables, images = [], [], []
        cover = 0.0
        have_title = False
        for shp in walk(slide.shapes):
            is_title = shp.is_placeholder and shp.placeholder_format.type in title_types
            is_sub = shp.is_placeholder and shp.placeholder_format.type == PP_PLACEHOLDER.SUBTITLE
            if getattr(shp, "has_table", False) and shp.has_table:
                tables.append([[c.text.strip() for c in r.cells] for r in shp.table.rows])
            elif shp.shape_type == MSO_SHAPE_TYPE.PICTURE:
                try:
                    from PIL import Image

                    fn = f"img_{nn}_{len(images) + 1}.png"
                    Image.open(io.BytesIO(shp.image.blob)).convert("RGBA").save(out / fn)
                    images.append(fn)
                except Exception:
                    pass
                if sw and sh and shp.width and shp.height:
                    cover = max(cover, (shp.width * shp.height) / (sw * sh))
            elif getattr(shp, "has_text_frame", False) and shp.has_text_frame:
                for para in shp.text_frame.paragraphs:
                    runs = [(r.text, bool(r.font.bold)) for r in para.runs]
                    text = "".join(t for t, _ in runs).strip()
                    if not text:
                        continue
                    sizes = [r.font.size.pt for r in para.runs if r.font.size]
                    size = max(sizes) if sizes else 18.0
                    if is_title:
                        level, have_title = 0, True
                    elif is_sub and para.level == 0:
                        level = 1
                    else:
                        level = 2
                    texts.append(
                        {
                            "text": text,
                            "size": round(size, 1),
                            "bold": all(b for _, b in runs),
                            "level": level,
                        }
                    )
                    terms += _line_terms(runs)
                    terms += _quoted(text)
        if not have_title and texts:
            texts[0]["level"] = 0
        terms += _table_terms(tables)
        chars = sum(len(t["text"]) for t in texts)
        pages.append(
            {
                "n": idx,
                "texts": texts,
                "tables": tables,
                "images": images,
                "imageOnly": chars < IMAGE_ONLY_MAX_CHARS and cover >= IMAGE_ONLY_MIN_COVER,
                "png": None,
            }
        )
    _pptx_pngs(src, out, pages)
    return {
        "source": str(src),
        "kind": "pptx",
        "size": [round(sw / 12700), round(sh / 12700)],
        "pages": pages,
        "_terms": terms,
    }
