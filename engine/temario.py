"""Temarios: decks/<T>.temario.json (programa por niveles A1–C2: módulos con unidades)."""
import json
import re
import unicodedata
from datetime import datetime
from pathlib import Path

from engine import paths
from engine.errors import EngineError
from engine.schema import LEVELS

MAX_UNITS = 40
MAX_TITLE, MAX_FIELD, MAX_VARIANT = 120, 1500, 40


def temario_name(arg: str) -> str:
    """'decks/A.temario.json' / 'A.temario.json' / 'A' -> 'A'."""
    base = re.split(r"[\\/]", arg.strip())[-1]
    return base[: -len(".temario.json")] if base.endswith(".temario.json") else base


def load_temario(name: str) -> dict:
    p = paths.temario_path(name)
    if not p.is_file():
        raise EngineError(f"no existe el temario decks/{name}.temario.json")
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except ValueError as e:
        raise EngineError(f"el temario no es JSON válido: {e}") from e


def units(t: dict) -> list[tuple[dict, dict]]:
    """(módulo, unidad) en orden."""
    return [(m, u) for m in t["modules"] for u in m["units"]]


def _text(v) -> bool:
    return isinstance(v, str) and bool(v.strip())


def _iso(v) -> bool:
    if not _text(v):
        return False
    try:
        datetime.fromisoformat(v.strip().replace("Z", "+00:00"))
    except ValueError:
        return False
    return True


def _base_level(b: str, root: Path) -> str | None:
    try:
        data = json.loads((root / "decks" / f"{b}.temario.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    lv = data.get("level") if isinstance(data, dict) else None
    return lv if lv in LEVELS else None


def validate_temario(t: dict, *, name: str, root: Path) -> list[str]:
    errors: list[str] = []

    def err(path: str, msg: str) -> None:
        errors.append(f"{path}: {msg}")

    if not isinstance(t, dict):
        return ["temario: debe ser un objeto JSON"]
    if type(t.get("version")) is not int or t.get("version") != 1:
        err("version", "debe ser 1")
    if t.get("name") != name:
        err("name", f"debe ser '{name}' (nombre del archivo)")
    level = t.get("level")
    if level not in LEVELS:
        err("level", f"el nivel debe ser uno de: {', '.join(LEVELS)}")
    v = t.get("variant")
    if v is not None and not (isinstance(v, str) and len(v) <= MAX_VARIANT):
        err("variant", f"debe ser un texto de hasta {MAX_VARIANT} caracteres")

    base = t.get("base", [])
    if not isinstance(base, list):
        err("base", "debe ser una lista de nombres de temario")
    else:
        seen: dict[str, int] = {}
        for i, b in enumerate(base):
            p = f"base[{i}]"
            if not _text(b):
                err(p, "debe ser el nombre de un temario")
                continue
            blv = _base_level(b, root)
            if blv is None:
                err(p, f"no existe el temario '{b}'")
            elif level in LEVELS and LEVELS.index(blv) >= LEVELS.index(level):
                err(p, f"debe ser de un nivel menor que {level}")
            elif blv in seen:
                err(p, f"ya hay otro temario base de nivel {blv} (base[{seen[blv]}])")
            else:
                seen[blv] = i

    for f in ("title", "subtitle"):
        if not _text(t.get(f)):
            err(f, "falta el texto")
    if not isinstance(t.get("intro"), str):
        err("intro", "debe ser un texto (puede ser vacío)")
    if not _iso(t.get("updated")):
        err("updated", "debe ser una fecha ISO (p. ej. 2026-12-07T10:00:00Z)")
    if t.get("brief") is not None and not isinstance(t["brief"], dict):
        err("brief", "debe ser un objeto")
    used = t.get("idsUsados")
    if used is not None and not (isinstance(used, list)
                                 and all(isinstance(x, str) and re.fullmatch(r"[mu]\d+", x) for x in used)):
        err("idsUsados", "debe ser una lista de ids como m3 o u12")

    mods = t.get("modules")
    if not isinstance(mods, list) or not mods:
        err("modules", "debe tener al menos un módulo")
        return errors
    mids, uids, n = set(), set(), 0
    for mi, m in enumerate(mods):
        mp = f"modules[{mi}]"
        if not isinstance(m, dict):
            err(mp, "debe ser un objeto")
            continue
        mid = m.get("id")
        if not (isinstance(mid, str) and re.fullmatch(r"m\d+", mid)):
            err(f"{mp}.id", "debe ser como m1, m2…")
        elif mid in mids:
            err(f"{mp}.id", "repetido")
        else:
            mids.add(mid)
        if not _text(m.get("title")):
            err(f"{mp}.title", "falta el título")
        us = m.get("units")
        if not isinstance(us, list):
            err(f"{mp}.units", "debe ser una lista (puede ser vacía)")
            continue
        for ui, u in enumerate(us):
            up = f"{mp}.units[{ui}]"
            if not isinstance(u, dict):
                err(up, "debe ser un objeto")
                continue
            n += 1
            uid = u.get("id")
            if not (isinstance(uid, str) and re.fullmatch(r"u\d+", uid)):
                err(f"{up}.id", "debe ser como u1, u2…")
            elif uid in uids:
                err(f"{up}.id", "repetido")
            else:
                uids.add(uid)
            num = u.get("number")
            if num != n or isinstance(num, bool):
                err(f"{up}.number", f"debe ser {n}")
            tt = u.get("title")
            if not (_text(tt) and len(tt) <= MAX_TITLE):
                err(f"{up}.title", f"debe tener entre 1 y {MAX_TITLE} caracteres")
            for f in ("grammar", "vocabulary"):
                if not (isinstance(u.get(f), str) and len(u[f]) <= MAX_FIELD):
                    err(f"{up}.{f}", f"debe ser un texto de hasta {MAX_FIELD} caracteres")
    if not 1 <= n <= MAX_UNITS:
        err("modules", f"el temario debe tener entre 1 y {MAX_UNITS} unidades (tiene {n})")
    return errors


def _plain(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s.lower()) if not unicodedata.combining(c))


def _head_text(src: Path) -> tuple[str, str]:
    """(subtítulo, intro) según las primeras líneas útiles del documento."""
    from engine import outline as ol
    lines = [ol._clean(l) for l in ol._lines(src) if l.strip() and not ol._SEP.match(l.strip())]
    sub = intro = ""
    start = None
    for i, l in enumerate(lines[:6]):
        t = " — ".join(x for x in ol._cells(l) if x) if l.startswith("|") else l
        if t and not ol._UNIT.match(t):
            start = i
            break
    if start is None:
        return "", ""
    for j, l in enumerate(lines[start + 1:]):
        if l.startswith("|") or ol._GROUP.match(l) or ol._UNIT.match(l) or ol._BULLET.match(l):
            break
        if j == 0 and len(l) < 80:
            sub = l
        elif not intro and len(l) >= 80:
            intro = l
    return sub, intro


def import_temario(src: Path, name: str, level: str | None) -> dict:
    """Word/PDF/texto -> temario (sin guardar). Módulo = grupo del esquema; columnas gram/vocab."""
    from engine.outline import parse_outline
    out = parse_outline(Path(src))
    lv = level or out["level"]
    if lv not in LEVELS:
        raise EngineError("No sé el nivel: indícalo")
    title, (sub, intro) = out["title"], _head_text(Path(src))
    if not sub and " — " in title:
        title, sub = (x.strip() for x in title.split(" — ", 1))
    mods: list[dict] = []
    by_group: dict = {}
    n = 0
    for it in out["items"]:
        g = it["group"]
        if g not in by_group:
            by_group[g] = {"id": f"m{len(mods) + 1}", "title": g or f"Módulo {len(mods) + 1}", "units": []}
            mods.append(by_group[g])
        n += 1
        gram = voc = ""
        for h, c in (it.get("cols") or {}).items():
            k = _plain(h)
            if "gram" in k and not gram:
                gram = c
            elif "vocab" in k and not voc:
                voc = c
        if not gram and not voc:
            gram = it["notes"]
        by_group[g]["units"].append({"id": f"u{n}", "number": n, "title": it["topic"][:MAX_TITLE],
                                     "grammar": gram[:MAX_FIELD], "vocabulary": voc[:MAX_FIELD]})
    return {"version": 1, "name": name, "level": lv, "base": [], "title": title[:MAX_TITLE] or f"Temario {lv}",
            "subtitle": sub[:MAX_TITLE] or f"Nivel {lv}", "intro": intro, "modules": mods,
            "updated": datetime.now().astimezone().isoformat(timespec="seconds"),
            "idsUsados": [m["id"] for m in mods] + [u["id"] for m in mods for u in m["units"]]}
