"""Cursos: decks/<curso>.course.json (un esquema = varias clases, una presentación por clase)."""
import json
import re
from pathlib import Path

from engine import paths
from engine.config import Config
from engine.errors import EngineError
from engine.schema import LEVELS

MAX_ITEMS = 40
STATES = ("pendiente", "plan", "preview", "exportado")


def course_name(arg: str) -> str:
    """'decks/A.course.json' / 'A.course.json' / 'A' -> 'A'."""
    base = re.split(r"[\\/]", arg.strip())[-1]
    return base[: -len(".course.json")] if base.endswith(".course.json") else base


def load_course(name: str) -> dict:
    p = paths.course_path(name)
    if not p.is_file():
        raise EngineError(f"no existe el curso decks/{name}.course.json")
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except ValueError as e:
        raise EngineError(f"el curso no es JSON válido: {e}") from e


def _text(v) -> bool:
    return isinstance(v, str) and bool(v.strip())


def _int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def validate_course(course: dict, config: Config, *, root: Path, name: str) -> list[str]:
    errors: list[str] = []

    def err(path: str, msg: str) -> None:
        errors.append(f"{path}: {msg}")

    if not isinstance(course, dict):
        return ["curso: debe ser un objeto JSON"]
    if course.get("version") != 1:
        err("version", "debe ser 1")
    if course.get("name") != name:
        err("name", f"debe ser '{name}' (nombre del archivo)")
    src = course.get("source")
    if src is not None:
        if not isinstance(src, dict):
            err("source", "debe ser un objeto o null")
        else:
            if src.get("kind") != "outline":
                err("source.kind", "debe ser 'outline'")
            f = src.get("file")
            if not _text(f):
                err("source.file", "falta la ruta")
            elif not (root / f).is_file():
                err("source.file", f"no existe '{f}'")
    meta = course.get("meta")
    if not isinstance(meta, dict):
        err("meta", "falta el objeto meta")
        meta = {}
    if meta.get("level") not in LEVELS:
        err("meta.level", f"el nivel debe ser uno de: {', '.join(LEVELS)}")
    for f in ("module", "teacher"):
        if meta.get(f) is not None and not _text(meta[f]):
            err(f"meta.{f}", "debe ser un texto")
    items = course.get("items")
    if not isinstance(items, list) or not 1 <= len(items) <= MAX_ITEMS:
        err("items", f"debe tener entre 1 y {MAX_ITEMS} clases")
        return errors
    decks, classes = set(), set()
    for i, it in enumerate(items):
        p = f"items[{i}]"
        if not isinstance(it, dict):
            err(p, "debe ser un objeto")
            continue
        c = it.get("class")
        if not ((_int(c) and c >= 1) or _text(c)):
            err(f"{p}.class", "debe ser un número ≥ 1 o un texto")
        elif str(c) in classes:
            err(f"{p}.class", "repetido")
        else:
            classes.add(str(c))
        if not _text(it.get("topic")):
            err(f"{p}.topic", "falta el tema")
        if not isinstance(it.get("notes"), str):
            err(f"{p}.notes", "debe ser un texto (puede ser vacío)")
        if it.get("module") is not None and not _text(it["module"]):
            err(f"{p}.module", "debe ser un texto")
        d = it.get("deck")
        if not _text(d):
            err(f"{p}.deck", "falta el nombre del deck")
            continue
        try:
            safe = paths.safe_name(d)
        except EngineError:
            safe = None
        if safe != d:
            err(f"{p}.deck", f"nombre no válido (usa {safe})" if safe else "nombre no válido")
        elif d == name:
            err(f"{p}.deck", "no puede llamarse igual que el curso")
        elif d in decks:
            err(f"{p}.deck", "repetido")
        decks.add(d)
    return errors


def _state(deck: str) -> str:
    plan = paths.deck_path(deck)
    if not plan.is_file():
        return "pendiente"
    out = paths.output_dir(deck)
    pptx, pdf = out / f"{deck}.pptx", out / f"{deck}.pdf"
    if pdf.is_file() and pdf.stat().st_mtime >= plan.stat().st_mtime:
        return "exportado"
    if pptx.is_file():
        return "preview"
    return "plan"


def course_status(course: dict) -> list[dict]:
    return [{"class": it["class"], "topic": it["topic"], "deck": it["deck"], "state": _state(it["deck"])}
            for it in course["items"]]


def next_item(status: list[dict]) -> dict | None:
    return next((s for s in status if s["state"] != "exportado"), None)
