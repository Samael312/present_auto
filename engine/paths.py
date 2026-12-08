"""Rutas del proyecto. Solo `ensure_dir` crea carpetas."""
import json
import re
import unicodedata
from pathlib import Path

from engine.errors import EngineError

ROOT: Path = Path(__file__).resolve().parent.parent
IMAGE_CACHE: Path = ROOT / "media" / "cache" / "images"
FONTS_DIR: Path = ROOT / "assets" / "fonts"
FILE_EXTENSIONS = frozenset({"pdf", "pptx", "ppt", "potx", "md", "txt", "json", "docx", "key", "png", "jpg"})


def safe_name(s: str) -> str:
    """Nombre seguro para archivos: [A-Za-z0-9_-], máx. 120 caracteres."""
    base = s.strip()
    stem, dot, ext = base.rpartition(".")
    if dot and stem and ext.lower() in FILE_EXTENSIONS:  # solo extensiones reales: "vs. present" se queda
        base = stem
    base = unicodedata.normalize("NFKD", base)
    base = "".join(c for c in base if not unicodedata.combining(c))
    base = re.sub(r"[^A-Za-z0-9]+", "_", base)
    base = re.sub(r"_+", "_", base).strip("_")[:120].strip("_")
    if not base:
        raise EngineError(f"No se puede crear un nombre válido a partir de '{s}'.")
    return base


def deck_path(name: str) -> Path:
    return ROOT / "decks" / f"{name}.deck.json"


_RESERVED = re.compile(r"^(CON|PRN|AUX|NUL|COM\d|LPT\d)$", re.I)


def windows_name(text: str, max_len: int = 80) -> str:
    """Texto -> nombre válido de carpeta en Windows (con acentos). Igual que nombreWindows en web/files.js."""
    t = re.sub(r"[\x00-\x1f]", " ", str(text or ""))
    t = re.sub(r"\s*[:/\\|]\s*", " - ", t)
    t = re.sub(r'[<>"?*]', "", t)
    t = re.sub(r"\s+", " ", t).strip()[:max_len]
    t = re.sub(r"[ .]+$", "", t) or "Sin nombre"
    return f"_{t}" if _RESERVED.match(t) else t


def course_of(name: str) -> tuple[str, str] | None:
    """(curso, carpeta del módulo) del deck. Si está en varios cursos, gana el .course.json más reciente."""
    found = []
    for p in (ROOT / "decks").glob("*.course.json"):
        try:
            c = json.loads(p.read_text(encoding="utf-8"))
            items, mt = c.get("items"), p.stat().st_mtime
        except (OSError, ValueError, AttributeError):
            continue
        for it in items if isinstance(items, list) else []:
            if isinstance(it, dict) and it.get("deck") == name:
                group = it.get("group") if isinstance(it.get("group"), str) else ""
                found.append((mt, p.name[: -len(".course.json")], windows_name(group or "Sin módulo")))
                break
    if not found:
        return None
    _, course, module = max(found)
    return course, module


def output_dir(name: str) -> Path:
    """media/output/<N>/, o media/output/<curso>/<módulo>/<N>/ si el deck es una clase de un curso."""
    c = course_of(name)
    if c:
        return ROOT / "media" / "output" / c[0] / c[1] / name
    return ROOT / "media" / "output" / name


def work_dir(name: str) -> Path:
    return ROOT / "media" / "work" / name


def ensure_dir(p: Path) -> Path:
    p.mkdir(parents=True, exist_ok=True)
    return p


def course_path(name: str) -> Path:
    return ROOT / "decks" / f"{name}.course.json"


def temario_path(name: str) -> Path:
    return ROOT / "decks" / f"{name}.temario.json"


def revision_path(name: str) -> Path:
    return ROOT / "decks" / f"{name}.revision.json"


def temario_output_dir(name: str) -> Path:
    return ROOT / "media" / "output" / "Temarios" / name
