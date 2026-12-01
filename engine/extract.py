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
    """Extrae `src` (.pdf/.pptx) a media/work/<name>/ y devuelve el contenido."""
    src = Path(src)
    ext = src.suffix.lower()
    if ext not in (".pdf", ".pptx"):
        raise EngineError(f"formato no soportado: {ext} (usa .pptx o .pdf)")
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
