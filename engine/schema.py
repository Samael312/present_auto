"""Esquema y validador de deck.json (a mano, sin dependencias)."""
import json
import re
from pathlib import Path

from engine import paths
from engine.config import Config
from engine.errors import DeckError

LEVELS = ("A1", "A2", "B1", "B2", "C1", "C2")
MODES = ("retocar", "homogeneizar")
SOURCE_KINDS = ("pptx", "pdf", "script", "course")
TRANSITIONS = ("fade", "morph", "none")
EXERCISE_KINDS = ("gap", "choice", "match", "order", "translate", "truefalse", "speak")
IMAGE_KEYS = ("prompt", "search", "file")
MAX_BULLET_WORDS = 20

# Por layout: campos obligatorios, opcionales y límites (campo -> (mín, máx) de elementos).
LAYOUT_RULES: dict[str, dict] = {
    "cover": {"required": [], "optional": ["image"], "limits": {}},
    "section": {"required": ["title"], "optional": ["subtitle"], "limits": {}},
    "text": {
        "required": ["title", "bullets"],
        "optional": ["image"],
        "limits": {"bullets": (1, 6)},
    },
    "vocab": {"required": ["title", "items"], "optional": [], "limits": {"items": (2, 6)}},
    "grammar": {
        "required": ["title", "rule", "formula"],
        "optional": ["notes"],
        "limits": {"formula": (1, 5), "notes": (0, 4)},
    },
    "table": {
        "required": ["title", "header", "rows"],
        "optional": [],
        "limits": {"header": (2, 4), "rows": (1, 12)},
    },
    "examples": {"required": ["title", "items"], "optional": [], "limits": {"items": (1, 6)}},
    "exercise": {
        "required": ["kind", "id", "title"],
        "optional": ["instructions"],
        "limits": {"items": (1, 6), "pairs": (2, 8), "prompts": (1, 4)},
    },
    "quiz": {
        "required": ["id", "question", "options", "a"],
        "optional": ["emoji"],
        "limits": {"options": (2, 4)},
    },
    "answers": {"required": ["refs"], "optional": [], "limits": {"refs": (1, None)}},
    "closing": {"required": ["title"], "optional": ["text"], "limits": {}},
    "credits": {"required": ["items"], "optional": [], "limits": {}},
}

# Campo que contiene los elementos de cada kind de ejercicio.
EXERCISE_BODY = {
    "gap": "items", "translate": "items", "choice": "items", "order": "items",
    "truefalse": "items", "match": "pairs", "speak": "prompts",
}
_TEXT_FIELDS = ("title", "subtitle", "text", "rule", "question", "instructions", "id", "emoji")
_APOSTROPHES = "’‘ʼ`´"


def load_deck(name: str) -> dict:
    path = paths.deck_path(name)
    try:
        text = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        raise DeckError(f"No existe el plan de presentación: {path}") from None
    try:
        deck = json.loads(text)
    except json.JSONDecodeError as e:
        raise DeckError(
            f"JSON inválido en {path.name} (línea {e.lineno}, columna {e.colno}): {e.msg}"
        ) from None
    if not isinstance(deck, dict):
        raise DeckError(f"JSON inválido en {path.name}: se esperaba un objeto.")
    return deck


def _norm(s: str) -> str:
    for ch in _APOSTROPHES:
        s = s.replace(ch, "'")
    s = s.replace("“", '"').replace("”", '"')
    return re.sub(r"\s+", " ", s).strip().lower()


def _strings(v) -> list[str]:
    if isinstance(v, str):
        return [v]
    if isinstance(v, dict):
        return [s for x in v.values() for s in _strings(x)]
    if isinstance(v, list):
        return [s for x in v for s in _strings(x)]
    return []


def slide_text(slide: dict) -> str:
    """Todo el texto visible de una diapositiva (sin metadatos ni imágenes)."""
    skip = {"layout", "kind", "id", "refs", "image", "anim", "transition"}
    parts: list[str] = []
    for k, v in slide.items():
        if k in skip:
            continue
        if k == "items" and isinstance(v, list):
            for it in v:
                if isinstance(it, dict):
                    parts.extend(_strings({a: b for a, b in it.items() if a != "image"}))
                else:
                    parts.extend(_strings(it))
        else:
            parts.extend(_strings(v))
    return "\n".join(parts)


def _is_text(v) -> bool:
    return isinstance(v, str) and bool(v.strip())


def _is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


_CHECKS = {
    "text": (_is_text, "un texto no vacío"),
    "int": (_is_int, "un número entero"),
    "bool": (lambda x: isinstance(x, bool), "verdadero o falso"),
}


class _Ctx:
    def __init__(self, config: Config, root: Path):
        self.config, self.root = config, root
        self.errors: list[str] = []
        self.images = 0

    def err(self, path: str, msg: str) -> None:
        self.errors.append(f"{path}: {msg}")

    def count(self, lst, path: str, layout: str, lo: int, hi: int | None) -> bool:
        if not isinstance(lst, list):
            self.err(path, "debe ser una lista")
            return False
        n = len(lst)
        if n < lo or (hi is not None and n > hi):
            rango = f"al menos {lo}" if hi is None else f"entre {lo} y {hi}"
            self.err(path, f"{layout} admite {rango} elementos (hay {n})")
            return False
        return True

    def image(self, img, path: str) -> None:
        if not isinstance(img, dict):
            self.err(path, "la imagen debe ser un objeto con prompt, search o file")
            return
        keys = [k for k in IMAGE_KEYS if k in img]
        if len(keys) != 1 or len(img) != 1:
            self.err(path, "la imagen debe tener exactamente uno de: prompt, search, file")
            return
        k = keys[0]
        if not _is_text(img[k]):
            self.err(f"{path}.{k}", "debe ser un texto no vacío")
            return
        self.images += 1
        if k == "file" and not (self.root / img[k]).is_file():
            self.err(f"{path}.file", f"no existe el archivo de imagen '{img[k]}'")

    def items(self, items: list, path: str, spec: dict[str, str]) -> None:
        """spec: campo -> 'text' | 'int' | 'bool', con prefijo 'opt:' si es opcional."""
        for j, it in enumerate(items):
            p = f"{path}[{j}]"
            if not isinstance(it, dict):
                self.err(p, "debe ser un objeto")
                continue
            for key, kind in spec.items():
                opt = kind.startswith("opt:")
                check, desc = _CHECKS[kind.removeprefix("opt:")]
                if it.get(key) is None:
                    if not opt:
                        self.err(f"{p}.{key}", "falta la respuesta" if key == "a" else "falta el campo")
                elif not check(it[key]):
                    self.err(f"{p}.{key}", f"debe ser {desc}")
            if "image" in it:
                self.image(it["image"], f"{p}.image")

    def text_list(self, lst, path: str) -> None:
        for j, t in enumerate(lst or []):
            if not _is_text(t):
                self.err(f"{path}[{j}]", "debe ser un texto no vacío")


def _check_exercise(ctx: _Ctx, s: dict, p: str) -> None:
    kind = s.get("kind")
    if kind not in EXERCISE_KINDS:
        if kind is not None:
            ctx.err(f"{p}.kind", f"tipo de ejercicio desconocido '{kind}' (válidos: {', '.join(EXERCISE_KINDS)})")
        return
    field = EXERCISE_BODY[kind]
    fp = f"{p}.{field}"
    if field not in s:
        ctx.err(fp, f"faltan los elementos del ejercicio '{kind}'")
        return
    lo, hi = LAYOUT_RULES["exercise"]["limits"][field]
    body = s[field]
    if not ctx.count(body, fp, f"exercise {kind}", lo, hi):
        return
    if kind in ("gap", "translate"):
        ctx.items(body, fp, {"q": "text", "a": "text"})
    elif kind == "truefalse":
        ctx.items(body, fp, {"q": "text", "a": "bool"})
    elif kind == "match":
        ctx.items(body, fp, {"left": "text", "right": "text"})
    elif kind == "speak":
        ctx.text_list(body, fp)
    elif kind == "order":
        for j, it in enumerate(body):
            w = it.get("words") if isinstance(it, dict) else None
            if not isinstance(w, list) or len(w) < 2 or not all(_is_text(x) for x in w):
                ctx.err(f"{fp}[{j}].words", "debe ser una lista de al menos 2 palabras")
    elif kind == "choice":
        ctx.items(body, fp, {"q": "text", "a": "int"})
        for j, it in enumerate(body):
            if not isinstance(it, dict):
                continue
            opts = it.get("options")
            if not isinstance(opts, list) or not all(_is_text(x) for x in opts):
                ctx.err(f"{fp}[{j}].options", "faltan las opciones (lista de textos)")
            elif not 2 <= len(opts) <= 4:
                ctx.err(f"{fp}[{j}].options", f"choice admite entre 2 y 4 opciones (hay {len(opts)})")
            elif _is_int(it.get("a")) and not 0 <= it["a"] < len(opts):
                ctx.err(f"{fp}[{j}].a", f"la respuesta debe ser un índice entre 0 y {len(opts) - 1}")


def _check_slide(ctx: _Ctx, s, i: int) -> None:
    p = f"slides[{i}]"
    if not isinstance(s, dict):
        ctx.err(p, "debe ser un objeto")
        return
    layout = s.get("layout")
    if not isinstance(layout, str) or layout not in LAYOUT_RULES:
        ctx.err(f"{p}.layout", f"layout desconocido '{layout}' (válidos: {', '.join(LAYOUT_RULES)})")
        return
    rules = LAYOUT_RULES[layout]
    if "anim" in s and not isinstance(s["anim"], bool):
        ctx.err(f"{p}.anim", "debe ser verdadero o falso")
    if "transition" in s:
        t = s["transition"]
        if t not in TRANSITIONS:
            ctx.err(f"{p}.transition", f"debe ser uno de: {', '.join(TRANSITIONS)}")
        elif t == "morph" and layout not in ("cover", "section"):
            ctx.err(f"{p}.transition", "morph solo se permite en cover y section")
    if "image" in s:
        ctx.image(s["image"], f"{p}.image")
    for f in rules["required"]:
        if s.get(f) is None:
            ctx.err(f"{p}.{f}", "falta el campo obligatorio")
    for f in _TEXT_FIELDS:
        if s.get(f) is not None and not isinstance(s[f], str):
            ctx.err(f"{p}.{f}", "debe ser un texto")

    def lst(f: str):
        v = s.get(f)
        if v is None:
            return None
        lo, hi = rules["limits"][f]
        return v if ctx.count(v, f"{p}.{f}", layout, lo, hi) else None

    if layout == "text":
        b = lst("bullets") or []
        ctx.text_list(b, f"{p}.bullets")
        for j, t in enumerate(b):
            if _is_text(t) and len(t.split()) > MAX_BULLET_WORDS:
                ctx.err(f"{p}.bullets[{j}]", f"máximo {MAX_BULLET_WORDS} palabras por viñeta (hay {len(t.split())})")
    elif layout == "vocab":
        it = lst("items")
        if it:
            ctx.items(it, f"{p}.items", {"word": "text", "hint": "opt:text"})
    elif layout == "grammar":
        ctx.text_list(lst("formula"), f"{p}.formula")
        ctx.text_list(lst("notes"), f"{p}.notes")
    elif layout == "table":
        h, rows = lst("header"), lst("rows")
        ctx.text_list(h, f"{p}.header")
        for j, r in enumerate(rows or []):
            if not isinstance(r, list) or (h and len(r) != len(h)):
                ctx.err(f"{p}.rows[{j}]", f"cada fila debe ser una lista de {len(h or [])} celdas")
            elif not all(isinstance(c, str) for c in r):
                ctx.err(f"{p}.rows[{j}]", "las celdas deben ser texto")
    elif layout == "examples":
        it = lst("items")
        if it:
            ctx.items(it, f"{p}.items", {"en": "text", "es": "text"})
    elif layout == "exercise":
        _check_exercise(ctx, s, p)
    elif layout == "quiz":
        o = lst("options")
        if o is not None:
            if not all(_is_text(x) for x in o):
                ctx.err(f"{p}.options", "las opciones deben ser textos no vacíos")
            if s.get("a") is None:
                pass  # ya reportado como campo obligatorio
            elif not _is_int(s["a"]) or not 0 <= s["a"] < len(o):
                ctx.err(f"{p}.a", f"la respuesta debe ser un índice entre 0 y {len(o) - 1}")
    elif layout == "answers":
        ctx.text_list(lst("refs"), f"{p}.refs")
    elif layout == "credits":
        it = s.get("items")
        if it is not None and (not isinstance(it, list) or not all(isinstance(x, str) for x in it)):
            ctx.err(f"{p}.items", "debe ser una lista de textos")


def _check_top(ctx: _Ctx, deck: dict) -> None:
    if deck.get("version") != 1:
        ctx.err("version", "debe ser 1")
    if not _is_text(deck.get("name")):
        ctx.err("name", "falta el nombre")
    src = deck.get("source")
    if src is not None and not isinstance(src, dict):
        ctx.err("source", "debe ser un objeto o null")
    elif isinstance(src, dict):
        if src.get("kind") not in SOURCE_KINDS:
            ctx.err("source.kind", f"debe ser uno de: {', '.join(SOURCE_KINDS)}")
        if not _is_text(src.get("file")):
            ctx.err("source.file", "falta la ruta")
        elif src.get("kind") == "course":
            if not src["file"].replace("\\", "/").startswith("decks/") or not src["file"].endswith(".course.json"):
                ctx.err("source.file", "un curso debe ser decks/<curso>.course.json")
            elif not (ctx.root / src["file"]).is_file():
                ctx.err("source.file", f"no existe el curso '{src['file']}'")
    if deck.get("mode") not in MODES:
        ctx.err("mode", f"debe ser uno de: {', '.join(MODES)}")
    if deck.get("template") is not None and not isinstance(deck["template"], str):
        ctx.err("template", "debe ser un texto o null")
    elif deck.get("mode") == "homogeneizar":
        tpl = deck.get("template")
        if not tpl:
            ctx.err("template", "el modo homogeneizar necesita una plantilla (.pptx o .potx)")
        elif not (ctx.root / tpl).is_file():
            ctx.err("template", f"no existe la plantilla '{tpl}'")
    meta = deck.get("meta")
    if not isinstance(meta, dict):
        ctx.err("meta", "falta el objeto meta")
        meta = {}
    else:
        if not _is_text(meta.get("topic")):
            ctx.err("meta.topic", "falta el tema")
        c = meta.get("class")
        if not (_is_int(c) or _is_text(c)):
            ctx.err("meta.class", "falta el número de clase")
        for f in ("module", "teacher"):
            if meta.get(f) is not None and not _is_text(meta[f]):
                ctx.err(f"meta.{f}", "debe ser un texto")
    level, lang = meta.get("level"), deck.get("language")
    if level not in LEVELS:
        ctx.err("meta.level", f"el nivel debe ser uno de: {', '.join(LEVELS)}")
    elif lang not in ("es", "en"):
        ctx.err("language", "debe ser 'es' o 'en'")
    else:
        expected = ctx.config.language_for(level)
        if lang != expected:
            ctx.err("language", f"el nivel {level} requiere language '{expected}' (hay '{lang}')")
    kt = deck.get("keyTerms")
    if kt is not None and (not isinstance(kt, list) or not all(_is_text(t) for t in kt)):
        ctx.err("keyTerms", "debe ser una lista de textos")


def _check_refs(ctx: _Ctx, slides: list) -> None:
    ids: dict[str, tuple[int, str]] = {}  # id -> (índice, kind)
    for i, s in enumerate(slides):
        if not isinstance(s, dict) or s.get("layout") not in ("exercise", "quiz"):
            continue
        sid = s.get("id")
        if not _is_text(sid):
            continue
        if sid in ids:
            ctx.err(f"slides[{i}].id", f"id repetido '{sid}'")
        else:
            ids[sid] = (i, s.get("kind", "quiz") if s["layout"] == "exercise" else "quiz")
    referenced: set[str] = set()
    for i, s in enumerate(slides):
        if not isinstance(s, dict) or s.get("layout") != "answers":
            continue
        refs = s.get("refs")
        for j, r in enumerate(refs if isinstance(refs, list) else []):
            if not isinstance(r, str):
                continue  # ya reportado por text_list
            if r not in ids:
                ctx.err(f"slides[{i}].refs[{j}]", f"la referencia '{r}' no corresponde a ningún ejercicio o quiz")
            elif ids[r][1] == "speak":
                ctx.err(f"slides[{i}].refs[{j}]", f"'{r}' es de tipo speak y no tiene respuesta")
            else:
                referenced.add(r)
    for sid, (i, kind) in ids.items():
        if kind != "speak" and sid not in referenced:
            ctx.err(f"slides[{i}]", f"'{sid}' no aparece en ninguna diapositiva answers")


def _check_terms(ctx: _Ctx, deck: dict, slides: list, source_terms) -> None:
    kt = deck.get("keyTerms")
    kt = kt if isinstance(kt, list) else []
    have = {_norm(t) for t in kt if isinstance(t, str)}
    for t in source_terms or []:
        if _norm(t) not in have:
            ctx.err("keyTerms", f"falta '{t}' del original")
    full = "\n".join(_norm(slide_text(s)) for s in slides if isinstance(s, dict))
    for t in kt:
        if isinstance(t, str) and _norm(t) not in full:
            ctx.err("keyTerms", f"'{t}' no aparece en el texto de ninguna diapositiva")


def validate_deck(
    deck: dict, config: Config, *, root: Path, source_terms: list[str] | None = None
) -> list[str]:
    """Devuelve la lista de errores `"<ruta>: <mensaje>"` (vacía = OK)."""
    if not isinstance(deck, dict):
        return ["plan: debe ser un objeto JSON"]
    ctx = _Ctx(config, Path(root))
    _check_top(ctx, deck)

    slides = deck.get("slides")
    if not isinstance(slides, list) or not slides:
        ctx.err("slides", "falta la lista de diapositivas")
        return ctx.errors
    if len(slides) > config.max_slides:
        ctx.err("slides", f"hay {len(slides)} diapositivas y el máximo es {config.max_slides}")
    for i, s in enumerate(slides):
        _check_slide(ctx, s, i)

    def layout_at(i: int):
        s = slides[i]
        return s.get("layout") if isinstance(s, dict) else None

    if layout_at(0) != "cover":
        ctx.err("slides[0]", "la primera diapositiva debe ser cover")
    last = len(slides) - 1
    if layout_at(last) != "closing":
        ctx.err(f"slides[{last}]", "la última diapositiva debe ser closing")

    if ctx.images > config.max_images:
        ctx.err("slides", f"hay {ctx.images} imágenes y el máximo es {config.max_images}")
    _check_refs(ctx, slides)
    _check_terms(ctx, deck, slides, source_terms)
    return ctx.errors
