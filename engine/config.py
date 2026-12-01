"""Carga y validación de deck.config.json."""
import json
from dataclasses import dataclass
from pathlib import Path

from engine import paths
from engine.errors import ConfigError


@dataclass(frozen=True)
class ImagesConfig:
    provider: str
    fallback: str
    model: str
    style: str


@dataclass(frozen=True)
class AnimConfig:
    max_sequences_per_slide: int
    transition: str
    section_transition: str


@dataclass(frozen=True)
class Config:
    teacher: str
    max_slides: int
    max_images: int
    language: dict[str, list[str]]
    images: ImagesConfig
    animations: AnimConfig
    answers: str

    def language_for(self, level: str) -> str:
        for lang, levels in self.language.items():
            if level in levels:
                return lang
        raise ConfigError(f"Nivel desconocido en 'language': '{level}'.")


def _int_in(data: dict, key: str, lo: int, hi: int) -> int:
    v = data.get(key)
    if isinstance(v, bool) or not isinstance(v, int):
        raise ConfigError(f"El campo '{key}' debe ser un número entero.")
    if not lo <= v <= hi:
        raise ConfigError(f"El campo '{key}' debe estar entre {lo} y {hi} (valor: {v}).")
    return v


def _str(data: dict, key: str, ctx: str = "") -> str:
    v = data.get(key)
    if not isinstance(v, str) or not v.strip():
        raise ConfigError(f"El campo '{ctx}{key}' debe ser un texto no vacío.")
    return v


def _obj(data: dict, key: str) -> dict:
    v = data.get(key)
    if not isinstance(v, dict):
        raise ConfigError(f"El campo '{key}' debe ser un objeto.")
    return v


def load_config(path: Path | None = None) -> Config:
    path = Path(path) if path else paths.ROOT / "deck.config.json"
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise ConfigError(f"No existe el archivo de configuración: {path}") from None
    except json.JSONDecodeError as e:
        raise ConfigError(f"JSON inválido en {path.name}: {e}") from None
    if not isinstance(raw, dict):
        raise ConfigError(f"JSON inválido en {path.name}: se esperaba un objeto.")

    lang_raw = _obj(raw, "language")
    language: dict[str, list[str]] = {}
    seen: set[str] = set()
    for lang in ("es", "en"):
        lv = lang_raw.get(lang)
        if not isinstance(lv, list) or not all(isinstance(x, str) for x in lv):
            raise ConfigError(f"El campo 'language.{lang}' debe ser una lista de niveles.")
        for x in lv:
            if x in seen:
                raise ConfigError(f"Campo 'language': el nivel '{x}' está repetido.")
            seen.add(x)
        language[lang] = list(lv)

    im = _obj(raw, "images")
    an = _obj(raw, "animations")
    return Config(
        teacher=_str(raw, "teacher"),
        max_slides=_int_in(raw, "maxSlides", 1, 40),
        max_images=_int_in(raw, "maxImages", 0, 30),
        language=language,
        images=ImagesConfig(
            provider=_str(im, "provider", "images."),
            fallback=_str(im, "fallback", "images."),
            model=_str(im, "model", "images."),
            style=_str(im, "style", "images."),
        ),
        animations=AnimConfig(
            max_sequences_per_slide=_int_in(an, "maxSequencesPerSlide", 0, 1),
            transition=_str(an, "transition", "animations."),
            section_transition=_str(an, "sectionTransition", "animations."),
        ),
        answers=_str(raw, "answers"),
    )
