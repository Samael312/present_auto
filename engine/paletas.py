"""Paletas de color por nivel (assets/paletas.json) y la elección de cada nivel (assets/estilos.json).

Algoritmo de derivación (web/estilos.js lo repite igual; los vectores de
engine/tests/fixtures/paletas_vectores.json obligan a que den lo mismo):

1. Color: "#RRGGBB" (se acepta en minúsculas; la salida va siempre en MAYÚSCULAS).
2. mezclar(color, destino, p) con p entero en %, destino 0 (negro) o 255 (blanco), por canal c:
       (c * (100 - p) + destino * p + 50) // 100        (aritmética ENTERA)
   Es redondear al entero más cercano con los empates hacia arriba (round-half-up).
3. Contraste con texto blanco (WCAG 2.x):
       s = c / 255;  lin = s / 12.92 si s <= 0.04045, si no ((s + 0.055) / 1.055) ** 2.4
       L = 0.2126 * linR + 0.7152 * linG + 0.0722 * linB
       contraste = 1.05 / (L + 0.05)
4. corregir_contraste(h): si contraste(h) >= 4.5 devuelve h. Si no, prueba k = 1, 2, …, 20 y
   devuelve el primer mezclar(h, negro, 5 * k) con contraste >= 4.5 (siempre desde el color
   ORIGINAL, no acumulado; k = 20 es negro, que siempre pasa).
5. derivados(principal) = {oscuro: mezclar(principal, negro, 25), claro: mezclar(principal, blanco, 30),
                           tinte50: mezclar(principal, blanco, 92), tinte100: mezclar(principal, blanco, 80)}
6. derivar(paleta, principal):
   - el principal se pasa a MAYÚSCULAS antes de comparar y derivar;
   - principal ausente, no válido (no es un string "#RRGGBB") o igual al de la paleta: copia de la
     paleta tal cual, sin corregir (así «original», cuyo rosa no llega a 4.5:1, queda igual que hoy);
   - si no: P = corregir_contraste(principal); el resultado es la paleta con principal = P y los
     derivados de P; fondo y acentos no cambian y se quita el bloque `word` (el Word se calcula).
7. colores_word(p) = p.word si existe; si no {banda: oscuro, titulo: tinte100, zebra: tinte50,
   borde: tinte100}, sin "#". Los vectores llevan `esperado.colores_word`.
8. paleta_de_nivel: cualquier entrada mal formada de estilos.json (niveles no objeto, nivel no
   objeto, `paleta` que no es string o no existe) da «original»; un `principal` malo se ignora.
"""
import json
import re
from pathlib import Path

LEVELS = ("A1", "A2", "B1", "B2", "C1", "C2")
ORIGINAL = "original"
_BUNDLED = Path(__file__).resolve().parent.parent / "assets" / "paletas.json"
_HEX = re.compile(r"#[0-9A-Fa-f]{6}")


def es_color(v) -> bool:
    return isinstance(v, str) and bool(_HEX.fullmatch(v))


def _rgb(h: str) -> tuple[int, int, int]:
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def _hex(rgb) -> str:
    return "#" + "".join(f"{c:02X}" for c in rgb)


def mezclar(h: str, destino: int, p: int) -> str:
    return _hex((c * (100 - p) + destino * p + 50) // 100 for c in _rgb(h))


def _lin(c: int) -> float:
    s = c / 255
    return s / 12.92 if s <= 0.04045 else ((s + 0.055) / 1.055) ** 2.4


def contraste_blanco(h: str) -> float:
    r, g, b = _rgb(h)
    lum = 0.2126 * _lin(r) + 0.7152 * _lin(g) + 0.0722 * _lin(b)
    return 1.05 / (lum + 0.05)


def corregir_contraste(h: str) -> str:
    h = h.upper()
    if contraste_blanco(h) >= 4.5:
        return h
    for k in range(1, 21):
        d = mezclar(h, 0, 5 * k)
        if contraste_blanco(d) >= 4.5:
            return d
    return "#000000"


def derivados(principal: str) -> dict:
    return {"oscuro": mezclar(principal, 0, 25), "claro": mezclar(principal, 255, 30),
            "tinte50": mezclar(principal, 255, 92), "tinte100": mezclar(principal, 255, 80)}


def derivar(paleta: dict, principal: str | None) -> dict:
    p = json.loads(json.dumps(paleta))  # copia profunda
    if not es_color(principal):
        return p
    principal = principal.upper()
    if principal == paleta["principal"].upper():
        return p
    fixed = corregir_contraste(principal)
    p["principal"] = fixed
    p.update(derivados(fixed))
    p.pop("word", None)
    return p


def _read_json(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


_WORD_HEX = re.compile(r"[0-9A-Fa-f]{6}")
_WORD_KEYS = ("banda", "titulo", "zebra", "borde")


def _colores(v, n: int) -> bool:
    return isinstance(v, list) and len(v) == n and all(es_color(c) for c in v)


def paleta_valida(p) -> bool:
    """Tiene todos los campos que usan el tema y el Word, con colores válidos."""
    if not (isinstance(p, dict) and isinstance(p.get("id"), str) and p["id"]
            and isinstance(p.get("nombre"), str) and p["nombre"]):
        return False
    if not all(es_color(p.get(k)) for k in ("principal", "oscuro", "claro", "tinte50", "tinte100")):
        return False
    if not (_colores(p.get("fondo"), 3) and _colores(p.get("acentos"), 5)):
        return False
    if "rosa" in p and not es_color(p["rosa"]):
        return False
    w = p.get("word")
    if w is not None and not (isinstance(w, dict) and all(
            isinstance(w.get(k), str) and _WORD_HEX.fullmatch(w[k]) for k in _WORD_KEYS)):
        return False
    return True


def _parse_paletas(data) -> dict:
    out = {}
    items = data.get("paletas") if isinstance(data, dict) else None
    for p in items if isinstance(items, list) else []:
        if paleta_valida(p):
            out[p["id"]] = p
    return out if ORIGINAL in out else {}


def cargar_paletas(root: Path) -> dict:
    """{id: paleta} de <root>/assets/paletas.json; si falta o está dañado, el del motor."""
    pals = _parse_paletas(_read_json(Path(root) / "assets" / "paletas.json"))
    return pals or _parse_paletas(_read_json(_BUNDLED))


def leer_estilos(root: Path) -> dict:
    """<root>/assets/estilos.json, o {} si no existe o está dañado."""
    data = _read_json(Path(root) / "assets" / "estilos.json")
    return data if isinstance(data, dict) else {}


def paleta_de_nivel(root: Path, nivel) -> dict:
    """Paleta del nivel ya derivada y corregida; «original» si no hay elección válida."""
    pals = cargar_paletas(root)
    elegido = None
    if nivel in LEVELS:
        niveles = leer_estilos(root).get("niveles")
        e = niveles.get(nivel) if isinstance(niveles, dict) else None
        if isinstance(e, dict) and isinstance(e.get("paleta"), str) and e["paleta"] in pals:
            elegido = e
    if elegido is None:
        return derivar(pals[ORIGINAL], None)
    return derivar(pals[elegido["paleta"]], elegido.get("principal"))


def colores_word(p: dict) -> dict:
    """{banda, titulo, zebra, borde} (hex sin #) para build_docx."""
    if isinstance(p.get("word"), dict):
        return dict(p["word"])
    return {"banda": p["oscuro"][1:], "titulo": p["tinte100"][1:],
            "zebra": p["tinte50"][1:], "borde": p["tinte100"][1:]}
