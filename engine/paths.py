"""Rutas del proyecto. Solo `ensure_dir` crea carpetas."""
import re
import unicodedata
from pathlib import Path

from engine.errors import EngineError

ROOT: Path = Path(__file__).resolve().parent.parent
IMAGE_CACHE: Path = ROOT / "media" / "cache" / "images"
FONTS_DIR: Path = ROOT / "assets" / "fonts"


def safe_name(s: str) -> str:
    """Nombre seguro para archivos: [A-Za-z0-9_-], máx. 120 caracteres."""
    base = s.strip()
    if "." in base:
        base = base.rsplit(".", 1)[0]
    base = unicodedata.normalize("NFKD", base)
    base = "".join(c for c in base if not unicodedata.combining(c))
    base = re.sub(r"[^A-Za-z0-9]+", "_", base)
    base = re.sub(r"_+", "_", base).strip("_")[:120].strip("_")
    if not base:
        raise EngineError(f"No se puede crear un nombre válido a partir de '{s}'.")
    return base


def deck_path(name: str) -> Path:
    return ROOT / "decks" / f"{name}.deck.json"


def output_dir(name: str) -> Path:
    return ROOT / "media" / "output" / name


def work_dir(name: str) -> Path:
    return ROOT / "media" / "work" / name


def ensure_dir(p: Path) -> Path:
    p.mkdir(parents=True, exist_ok=True)
    return p
