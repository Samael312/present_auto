"""Construye el .pptx a partir de decks/<name>.deck.json."""
import os
import sys
from pathlib import Path

from pptx import Presentation

from engine import animate, paletas, paths, template
from engine.config import Config, load_config
from engine.errors import BuildError, OfficeError
from engine.images import needs_attribution, resolve_deck_images
from engine.layouts import REGISTRY
from engine.layouts.common import SLIDE_H, SLIDE_W, BuildContext, TextOverflow, add_background
from engine.schema import load_deck, validate_deck
from engine.theme import Theme

_BLANK = 6  # diseño "en blanco" del Presentation() por defecto
_MORPH_OK = ("cover", "section")


def _context(deck: dict, config: Config, theme: Theme, images: dict) -> BuildContext:
    meta = dict(deck["meta"])
    if not meta.get("teacher"):
        meta["teacher"] = config.teacher
    exercises = {s["id"]: s for s in deck["slides"]
                 if s.get("layout") in ("exercise", "quiz") and "id" in s}
    return BuildContext(theme=theme, config=config, meta=meta, language=deck["language"],
                        images=images, exercises=exercises)


def _use_template(deck: dict) -> bool:
    return deck.get("mode") == "homogeneizar" and bool(deck.get("template"))


def _render(deck: dict, ctx: BuildContext) -> Presentation:
    custom = _use_template(deck)
    if custom:
        prs = template.open_template(paths.ROOT / deck["template"])
        blank = template.blank_layout(prs)
        msg = template.adapt_size(prs)
        if msg:  # no depende de `warn` (el CLI lo apaga)
            print(f"Aviso: {msg}", file=sys.stderr)
    else:
        prs = Presentation()
        prs.slide_width, prs.slide_height = SLIDE_W, SLIDE_H
        blank = prs.slide_layouts[_BLANK]
    for i, data in enumerate(deck["slides"]):
        layout = data["layout"]
        render = REGISTRY.get(layout)
        if render is None:
            raise BuildError(f"layout '{layout}' aún no implementado")
        slide = prs.slides.add_slide(blank)
        if not custom:  # con plantilla manda el patrón del usuario
            add_background(slide, ctx)
        try:
            result = render(slide, data, ctx, i)
        except TextOverflow as e:
            raise BuildError(f"diapositiva {i + 1}: {e}") from None
        _animate(slide, data, result, ctx.config)
    return prs


def _transition(data: dict, config: Config) -> str:
    """Transición de la slide, o la de config (section_transition en cover/section)."""
    layout = data["layout"]
    if "transition" in data:
        return data["transition"]
    an = config.animations
    kind = an.section_transition if layout in _MORPH_OK else an.transition
    if kind == "morph" and layout not in _MORPH_OK:
        kind = "fade"  # morph solo en cover y section
    if kind not in animate.TRANSITIONS:
        raise BuildError(f"transición desconocida '{kind}' en deck.config.json "
                         f"(válidas: {', '.join(animate.TRANSITIONS)})")
    return kind


def _animate(slide, data: dict, result, config: Config) -> None:
    animate.set_transition(slide, _transition(data, config))
    if (data.get("anim", True) and result is not None and result.click_shapes
            and config.animations.max_sequences_per_slide > 0):
        animate.add_click_sequence(slide, result.click_shapes)


def _add_credits(deck: dict, images: dict) -> dict:
    """Inserta `credits` justo antes de `closing` si alguna licencia exige atribución.

    Desplaza en sitio las claves de `images` de la slide `closing` (siempre la última).
    """
    credits: list[str] = []
    for res in images.values():
        if needs_attribution(res.credit) and res.credit not in credits:
            credits.append(res.credit)
    if not credits:
        return deck
    slides = list(deck["slides"])
    at = len(slides) - 1
    slides.insert(at, {"layout": "credits", "items": credits})
    shifted = {(i + 1 if i >= at else i, j): r for (i, j), r in images.items()}
    images.clear()
    images.update(shifted)
    return {**deck, "slides": slides}


def build_deck(name: str, *, config: Config | None = None, theme: Theme | None = None,
               images: dict | None = None, warn: bool = True) -> Path:
    """Valida el plan y escribe media/output/<name>/<name>.pptx.

    Se guarda primero en <name>.tmp.pptx; si algo falla, la salida previa queda intacta.
    """
    config = config or load_config()
    deck = load_deck(name)
    errors = validate_deck(deck, config, root=paths.ROOT)
    if errors:
        raise BuildError("El plan tiene errores:\n" + "\n".join(f"- {e}" for e in errors))
    if theme is None:
        if _use_template(deck):
            tpl = paths.ROOT / deck["template"]
            theme = template.theme_from_template(tpl)
        else:
            level = deck["meta"].get("level")
            theme = Theme.from_paleta(paletas.paleta_de_nivel(paths.ROOT, level))

    if images is None:
        images = resolve_deck_images(deck, config, cache_dir=paths.IMAGE_CACHE)
    if warn:
        for res in images.values():
            if res.warning:
                print(f"Aviso: {res.warning}", file=sys.stderr)
    images = dict(images)
    deck = _add_credits(deck, images)
    ctx = _context(deck, config, theme, images)
    prs = _render(deck, ctx)

    out = paths.ensure_dir(paths.output_dir(name))
    tmp, final = out / f"{name}.tmp.pptx", out / f"{name}.pptx"
    try:
        prs.save(str(tmp))
        try:
            os.replace(tmp, final)
        except PermissionError:
            raise OfficeError(f"cierra {final.name} en PowerPoint y repite") from None
    finally:
        if tmp.exists():
            tmp.unlink()
    return final
