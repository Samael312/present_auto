"""CLI del motor: python -m engine <comando>."""
import argparse
import json
import os
import sys
from pathlib import Path

from engine import build as build_mod
from engine import office, paths
from engine.config import load_config
from engine.errors import EngineError
from engine.images import resolve_deck_images
from engine.schema import load_deck, validate_deck

_FONT_DIRS = (
    lambda: Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts",
    lambda: Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "Windows" / "Fonts",
)
_REG_FONTS = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts"


class StepError(EngineError):
    """Error con el nombre del paso que falló."""

    def __init__(self, step: str, message: str):
        super().__init__(message)
        self.step = step


def _step(name: str) -> None:
    print(f"== {name} ==")


def _run(step: str, fn, *args, **kw):
    try:
        return fn(*args, **kw)
    except StepError:
        raise
    except EngineError as e:
        raise StepError(step, str(e)) from e


# ------------------------------------------------------------------ verify
def _installed_font_files() -> set[str]:
    """Nombres de archivo (minúsculas) de las fuentes instaladas, sistema y usuario."""
    found: set[str] = set()
    for d in _FONT_DIRS:
        base = d()
        if base.is_dir():
            found.update(p.name.lower() for p in base.iterdir())
    try:
        import winreg
        for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            try:
                with winreg.OpenKey(hive, _REG_FONTS) as k:
                    i = 0
                    while True:
                        try:
                            _, val, _ = winreg.EnumValue(k, i)
                        except OSError:
                            break
                        i += 1
                        if isinstance(val, str):
                            found.add(Path(val).name.lower())
            except OSError:
                continue
    except ImportError:
        pass
    return found


def _verify() -> None:
    ok = True
    _step("verificar")
    venv = paths.ROOT / ".venv"
    in_venv = Path(sys.prefix).resolve() == venv.resolve()
    if in_venv:
        print("OK    .venv")
    else:
        print("FALTA .venv activo (usa .venv\\Scripts\\python -m engine ...)")
        ok = False
    try:
        import win32com.client  # noqa: F401
        print("OK    win32com (pywin32)")
    except ImportError:
        print("FALTA win32com: instala pywin32 en el .venv")
        ok = False
    if office.powerpoint_available():
        print("OK    PowerPoint COM")
    else:
        print("FALTA PowerPoint COM: sin él no hay PDF ni preview")
        ok = False
    wanted = sorted(p.name for p in paths.FONTS_DIR.glob("*.ttf"))
    have = _installed_font_files()
    missing = [f for f in wanted if f.lower() not in have]
    if wanted and not missing:
        print(f"OK    fuentes Poppins / DM Sans ({len(wanted)} archivos)")
    else:
        print("FALTA fuentes: " + (", ".join(missing) or f"no hay TTF en {paths.FONTS_DIR}"))
        print(f"      Instala los TTF de {paths.FONTS_DIR} "
              "(selecciónalos, clic derecho → Instalar) y repite.")
        ok = False
    try:
        load_config()
        print("OK    deck.config.json válido")
    except EngineError as e:
        print(f"FALTA configuración: {e}")
        ok = False
    from dotenv import dotenv_values
    key = (dotenv_values(paths.ROOT / ".env").get("OPENAI_API_KEY") or "").strip()
    if key and key != "tu_api_key_de_openai":
        print("OK    .env: OPENAI_API_KEY presente")
    else:
        print("FALTA .env: OPENAI_API_KEY (sin ella las imágenes usan Openverse)")
    if not ok:
        raise StepError("verificar", "faltan requisitos (ver arriba)")


# ---------------------------------------------------------------- commands
def _source_terms(name: str) -> list[str] | None:
    f = paths.work_dir(name) / "content.json"
    if not f.is_file():
        return None
    try:
        return json.loads(f.read_text(encoding="utf-8")).get("keyTerms")
    except (OSError, ValueError):
        return None


def _validate(name: str, config=None) -> dict:
    _step("validar")
    config = config or load_config()
    deck = _run("validar", load_deck, name)
    errors = validate_deck(deck, config, root=paths.ROOT, source_terms=_source_terms(name))
    if errors:
        raise StepError("validar",
                        "El plan tiene errores:\n" + "\n".join(f"- {e}" for e in errors))
    print("OK")
    return deck


def _images(deck: dict, config) -> dict:
    _step("imágenes")
    images = _run("imágenes", resolve_deck_images, deck, config, cache_dir=paths.IMAGE_CACHE)
    new = sum(1 for r in images.values() if r.source in ("openai", "openverse"))
    cached = sum(1 for r in images.values() if r.source == "cache")
    warns = [r.warning for r in images.values() if r.warning]
    print(f"{new} nuevas, {cached} de caché, {len(warns)} avisos")
    for w in warns:
        print(f"Aviso: {w}")
    return images


def _build(name: str) -> Path:
    config = load_config()
    deck = _validate(name, config)
    images = _images(deck, config)
    _step("construir")
    out = _run("construir", build_mod.build_deck, name, config=config, images=images,
                warn=False)  # _images ya mostró los avisos
    print(f"OK: {out}")
    return out


def _preview(name: str) -> None:
    pptx = _build(name)
    _step("preview")
    from engine.preview import contact_sheet
    pngs = _run("preview", office.export_pngs, pptx, pptx.parent / "preview")
    sheet = contact_sheet(pngs, pptx.parent / f"{name}_preview.png")
    print(f"OK: {len(pngs)} diapositivas en {pptx.parent / 'preview'}")
    print(f"Hoja de contacto: {sheet}")


def _pdf_pages(pdf: Path) -> int:
    import pymupdf
    try:
        with pymupdf.open(pdf) as d:
            return len(d)
    except Exception as e:  # noqa: BLE001
        raise StepError("exportar", f"no se pudo leer el PDF generado: {e}") from e


def _export(name: str) -> None:
    pptx = _build(name)
    _step("exportar")
    pdf = pptx.with_suffix(".pdf")
    from pptx import Presentation
    n_slides = len(Presentation(str(pptx)).slides)

    def check(tmp: Path) -> None:  # antes de reemplazar el PDF previo
        n_pages = _pdf_pages(tmp)
        if n_pages != n_slides:
            raise StepError(
                "exportar",
                f"el PDF tiene {n_pages} páginas y el PPTX {n_slides} diapositivas")

    _run("exportar", office.export_pdf, pptx, pdf, check=check)
    print(f"OK: {pdf} ({n_slides} páginas)")


def _extract(file: str, name: str | None) -> None:
    from engine.extract import extract
    _step("extraer")
    data = _run("extraer", extract, Path(file), name)
    print(f"OK: {len(data['pages'])} páginas, {len(data['keyTerms'])} términos clave "
          f"en {paths.work_dir(data['name'])}")


def _utf8_console() -> None:
    """UTF-8 en stdout/stderr: con tubería, Windows usa cp1252 y los acentos salen rotos."""
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")


def main(argv: list[str] | None = None) -> int:
    _utf8_console()
    parser = argparse.ArgumentParser(prog="engine", description="Motor de presentaciones")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("verify", help="Revisa .venv, PowerPoint, fuentes y .env")
    p = sub.add_parser("extract", help="Extrae un .pptx/.pdf a media/work/")
    p.add_argument("file")
    p.add_argument("--name", default=None)
    for cmd, h in (("validate", "Valida decks/N.deck.json"),
                   ("images", "Resuelve las imágenes (caché)"),
                   ("build", "validate + images + .pptx"),
                   ("preview", "build + PNG por diapositiva + hoja de contacto"),
                   ("export", "build + .pdf junto al .pptx")):
        sub.add_parser(cmd, help=h).add_argument("name")
    args = parser.parse_args(argv)
    try:
        if args.command == "verify":
            _verify()
        elif args.command == "extract":
            _extract(args.file, args.name)
        elif args.command == "validate":
            _validate(args.name)
        elif args.command == "images":
            config = load_config()
            _images(_validate(args.name, config), config)
        elif args.command == "build":
            _build(args.name)
        elif args.command == "preview":
            _preview(args.name)
        else:
            _export(args.name)
    except StepError as e:
        print(str(e))
        print(f"FALLO en el paso: {e.step}")
        return 1
    except EngineError as e:  # config u otro error fuera de un paso
        print(str(e))
        print(f"FALLO en el paso: {args.command}")
        return 1
    return 0
