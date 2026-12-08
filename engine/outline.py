"""Reconoce un esquema de curso y lo convierte en clases, sin IA.

Formatos (en este orden):
1. Tablas con una columna "Unidad/Unit/Clase/Lesson" (una fila = una clase). El módulo sale del
   título en negrita o encabezado de encima ("Módulo 3: Vida cotidiana").
2. Bloques "Unidad N" (con el título en la misma línea o en la siguiente); el resto son notas.
3. Lista simple (viñetas o numerada): una línea = una clase.

Devuelve {"title", "level", "items": [{"class", "topic", "module", "group", "notes"}]}.
"""
import re
from pathlib import Path

from engine.errors import EngineError
from engine.schema import LEVELS

_UNIT = re.compile(r"^\**\s*(unidad|unit|clase|lesson|lecci[oó]n|tema)\s*(\d{1,3})\b\s*[—–:.\-]*\s*(.*?)\**$", re.I)
_GROUP = re.compile(r"^(m[oó]dulo|module|bloque|block|parte|part|nivel|level)\s*\d+\b.*", re.I)
_HEAD_COL = re.compile(r"^(unidad|unit|clase|lesson|lecci[oó]n|tema|n\.?º?)$", re.I)
_BULLET = re.compile(r"^\s*(?:[-*+•]|\d+[.)])\s+")
_LEVEL = re.compile(r"\b(" + "|".join(LEVELS) + r")\b")
_CELL = re.compile(r"(?<!\\)\|")
_SEP = re.compile(r"^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$")


def _lines(src: Path) -> list[str]:
    ext = src.suffix.lower()
    if ext == ".docx":
        from engine.extract import _docx_lines
        return _docx_lines(src)
    if ext == ".pdf":
        import pymupdf
        try:
            with pymupdf.open(src) as d:
                return "\n".join(page.get_text() for page in d).splitlines()
        except Exception as e:  # noqa: BLE001
            raise EngineError(f"no puedo leer el PDF: {e}") from e
    if ext in (".md", ".txt"):
        from engine.extract import _read_script
        return _read_script(src)
    raise EngineError(f"formato no soportado para un esquema: {ext} (usa .docx, .pdf, .md o .txt)")


def _clean(s: str) -> str:
    s = re.sub(r"^#{1,6}\s+", "", s.strip())
    s = re.sub(r"\*\*|__", "", s)
    return re.sub(r"\s+", " ", s).strip()


def _cells(line: str) -> list[str]:
    return [_clean(c.replace("\\|", "|")) for c in _CELL.split(line.strip().strip("|"))]


def _sentence(s: str) -> str:
    s = s.strip()
    return s if not s or s[-1] in ".!?…)" else s + "."


def _from_tables(lines: list[str]) -> list[dict]:
    items: list[dict] = []
    group = None
    header: list[str] | None = None
    for line in lines:
        s = line.strip()
        if not s:
            continue
        if not s.startswith("|"):
            header = None
            c = _clean(s)
            if _GROUP.match(c):
                group = c
            continue
        if _SEP.match(s):
            continue
        cells = _cells(s)
        if header is None:
            if cells and _HEAD_COL.match(cells[0]):
                header = cells
                continue
            m = _UNIT.match(cells[0]) if cells else None
            if not m:
                continue
            header = [""] * len(cells)
        m = _UNIT.match(cells[0])
        if not m:
            continue
        n = int(m.group(2))
        topic = _clean(m.group(3)).strip("—–-: ") or (cells[1] if len(cells) > 1 else "")
        rest = cells[1:] if m.group(3).strip() or len(cells) < 2 else cells[2:]
        heads = header[1:] if m.group(3).strip() or len(cells) < 2 else header[2:]
        notes = " ".join(_sentence(f"{h}: {c}" if h else c) for h, c in zip(heads + [""] * len(rest), rest) if c)
        cols = {h: c for h, c in zip(heads, rest) if h and c}  # cabecera → celda (para importar temarios)
        items.append({"class": n, "topic": topic, "module": f"Unidad {n}", "group": group, "notes": notes,
                      "cols": cols})
    return items


def _from_blocks(lines: list[str]) -> list[dict]:
    items: list[dict] = []
    group = None
    cur: dict | None = None
    need_topic = False
    for line in lines:
        c = _clean(_BULLET.sub("", line))
        if not c or c.startswith("|"):
            continue
        m = _UNIT.match(c)
        if m:
            cur = {"class": int(m.group(2)), "topic": _clean(m.group(3)), "module": f"Unidad {m.group(2)}",
                   "group": group, "notes": []}
            items.append(cur)
            need_topic = not cur["topic"]
            continue
        if _GROUP.match(c):
            group = c
            continue
        if cur is None:
            continue
        if need_topic:
            cur["topic"] = c
            need_topic = False
        else:
            cur["notes"].append(c)
    for it in items:
        it["notes"] = " ".join(it["notes"])
    return [it for it in items if it["topic"]]


def _from_list(lines: list[str]) -> list[dict]:
    items = []
    for line in lines:
        if _BULLET.match(line) and not line.startswith((" ", "\t")):
            t = _clean(_BULLET.sub("", line))
            if t:
                items.append({"class": len(items) + 1, "topic": t, "module": None, "group": None, "notes": ""})
    return items if len(items) >= 2 else []


def parse_outline(src: Path) -> dict:
    src = Path(src)
    if not src.is_file():
        raise EngineError(f"no existe el archivo: {src}")
    lines = _lines(src)
    head = [_clean(l) for l in lines if l.strip() and not _SEP.match(l.strip())][:6]
    title = ""
    for l in head:
        t = " — ".join(x for x in _cells(l) if x) if l.startswith("|") else l
        if t and not _UNIT.match(t):
            title = t[:120]
            break
    m = _LEVEL.search(" ".join(head))
    items = _from_tables(lines) or _from_blocks(lines) or _from_list(lines)
    if not items:
        raise EngineError("no reconozco clases en el esquema (busco una tabla con 'Unidad', bloques 'Unidad N' o una lista)")
    seen = set()
    for it in items:  # número de clase repetido → el siguiente libre
        while it["class"] in seen:
            it["class"] += 1
        seen.add(it["class"])
        it["topic"] = it["topic"][:120]
        it["notes"] = it["notes"][:1500]
    return {"title": title, "level": m.group(1) if m else None, "items": items}
