"""Candidatos a limpiar (se mandan a la Papelera con engine.papelera). No borra nada por sí solo."""
import hashlib
import json
import time
from pathlib import Path

from engine.config import Config
from engine.images import cache_keys, image_specs

EN_MARCHA_S = 600  # un progress.json más reciente que esto = trabajo en marcha

G_WORK = "temporales (media/work)"
G_CACHE = "imágenes sin uso (media/cache/images)"
G_ESTADO = "estado y registro sin presentación (decks)"
G_COPIAS = "copias en media/input"

FASES_LIBRES = ("listo", "error", "interrumpido")  # con estas, media/work/<N> ya no se usa
EXT_COPIAS = (".docx", ".pdf", ".md", ".txt")


def _bytes(p: Path) -> int:
    try:
        if p.is_file():
            return p.stat().st_size
        return sum(f.stat().st_size for f in p.rglob("*") if f.is_file())
    except OSError:
        return 0


def _en_marcha(d: Path) -> bool:
    try:
        t = json.loads((d / "progress.json").read_text(encoding="utf-8")).get("t")
        return isinstance(t, (int, float)) and time.time() - t < EN_MARCHA_S
    except (OSError, ValueError, AttributeError):
        return False


def _leer_estado(f: Path) -> dict | None:
    """Estado de decks/<N>.estado.json, o None si no se puede leer."""
    try:
        e = json.loads(f.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return e if isinstance(e, dict) else None


def _ocupada(root: Path, n: str) -> bool:
    """¿La web aún puede usar media/work/<N>? (su estado no está en listo/error/interrumpido)."""
    f = root / "decks" / f"{n}.estado.json"
    e = _leer_estado(f) if f.is_file() else None
    return e is not None and e.get("fase") not in FASES_LIBRES


def _work(root: Path, avisos: list[str]) -> list[Path]:
    base = root / "media" / "work"
    if not base.is_dir():
        return []
    rutas = []
    for p in sorted(base.iterdir()):
        if p.name == ".gitkeep":
            continue
        if p.is_dir() and (_en_marcha(p) or _ocupada(root, p.name)):
            avisos.append(f"Hay una presentación en marcha o recién terminada ({p.name}): no toco su carpeta temporal.")
            continue
        rutas.append(p)
    return rutas


def _cache(root: Path, config: Config, avisos: list[str]) -> list[Path]:
    base = root / "media" / "cache" / "images"
    if not base.is_dir():
        return []
    usadas: set[str] = set()
    for deck in sorted((root / "decks").glob("*.deck.json")):
        try:
            data = json.loads(deck.read_text(encoding="utf-8"))
            for spec in image_specs(data):
                usadas |= cache_keys(spec, config)
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            avisos.append(f"No pude leer {deck.name}: no toco la caché.")
            return []
    return [p for p in sorted(base.iterdir()) if p.is_file() and p.name != ".gitkeep" and p.stem not in usadas]


def _estado(root: Path) -> list[Path]:
    """Estado/log sin plan: solo si el estado no se lee o ya estaba en listo (la web crea el estado antes del plan)."""
    base = root / "decks"
    if not base.is_dir():
        return []
    rutas = []
    for p in sorted(base.iterdir()):
        for suf in (".estado.json", ".log"):
            if p.is_file() and p.name.endswith(suf):
                n = p.name[: -len(suf)]
                if (base / f"{n}.deck.json").exists() or (base / f"{n}.course.json").exists():
                    break
                f = base / f"{n}.estado.json"
                if not f.is_file():
                    huerfano = True  # log suelto, sin estado
                else:
                    e = _leer_estado(f)
                    huerfano = e is None or e.get("fase") == "listo"
                if huerfano:
                    rutas.append(p)
                break
    return rutas


def _usados(root: Path) -> set[Path]:
    """Archivos que algún estado usa como entrada (entrada.archivo / entrada.plantilla)."""
    out: set[Path] = set()
    base = root / "decks"
    for f in sorted(base.glob("*.estado.json")) if base.is_dir() else []:
        e = (_leer_estado(f) or {}).get("entrada")
        for k in ("archivo", "plantilla"):
            v = e.get(k) if isinstance(e, dict) else None
            if isinstance(v, str) and v.strip():
                try:
                    out.add((root / v).resolve())
                except (OSError, ValueError):
                    pass
    return out


def _sha1(p: Path) -> str:
    h = hashlib.sha1()
    with open(p, "rb") as f:
        for trozo in iter(lambda: f.read(1024 * 1024), b""):
            h.update(trozo)
    return h.hexdigest()


def _copias(root: Path, avisos: list[str]) -> list[Path]:
    base = root / "media" / "input"
    if not base.is_dir():
        return []
    usados = _usados(root)
    grupos: dict[tuple[str, str], list[Path]] = {}
    for p in sorted(base.iterdir()):
        if p.is_file() and p.suffix.lower() in EXT_COPIAS:
            try:
                h = _sha1(p)
            except OSError:
                avisos.append(f"No pude leer media/input/{p.name} (¿está abierto?): no lo comparo.")
                continue
            grupos.setdefault((h, p.suffix.lower()), []).append(p)
    rutas = []
    for g in grupos.values():
        # se queda la que usa un estado; si no, la de nombre más corto. Las usadas nunca se van.
        g.sort(key=lambda p: (p.resolve() not in usados, len(p.name), p.name))
        rutas += [p for p in g[1:] if p.resolve() not in usados]
    return sorted(rutas)


def candidatos(root: Path, config: Config) -> tuple[list[dict], list[str]]:
    """(grupos no vacíos {grupo, rutas, bytes}, avisos)."""
    root = Path(root)
    avisos: list[str] = []
    todos = [
        (G_WORK, _work(root, avisos)),
        (G_CACHE, _cache(root, config, avisos)),
        (G_ESTADO, _estado(root)),
        (G_COPIAS, _copias(root, avisos)),
    ]
    return [{"grupo": g, "rutas": r, "bytes": sum(_bytes(p) for p in r)} for g, r in todos if r], avisos
