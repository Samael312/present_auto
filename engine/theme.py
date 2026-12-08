"""Tema visual de la plataforma y resolución de archivos de fuente."""
from dataclasses import dataclass, field
from pathlib import Path

from engine.paths import FONTS_DIR

_COLORS = {
    "primary": "#E91E8C", "light": "#F06DB3", "dark": "#C0166F", "rose": "#FB7185",
    "ink": "#1a1a2e", "muted": "#6B7280", "subtle": "#9CA3AF", "surface": "#FFFFFF",
    "soft": "#F8F9FA", "surfaceMuted": "#F1F3F5", "pink50": "#FDF2F8", "pink100": "#FCE7F3",
    "green": "#22C55E", "purple": "#9333EA", "blue": "#3B82F6", "amber": "#F59E0B",
}

_FONT_FILES: dict[str, dict[int, str]] = {
    "Poppins": {600: "Poppins-SemiBold.ttf", 700: "Poppins-Bold.ttf", 800: "Poppins-ExtraBold.ttf"},
    "DM Sans": {400: "DMSans-Regular.ttf", 500: "DMSans-Medium.ttf", 600: "DMSans-SemiBold.ttf"},
}


@dataclass
class Theme:
    colors: dict[str, str]
    display_font: str = "Poppins"
    body_font: str = "DM Sans"
    bg_gradient: tuple[str, str, str] = ("#FFF5FA", "#FDF2F8", "#F5F3FF")
    accents: list[str] = field(default_factory=list)

    @classmethod
    def platform(cls) -> "Theme":
        colors = dict(_COLORS)
        accents = [colors[k] for k in ("primary", "purple", "blue", "green", "amber")]
        return cls(colors=colors, accents=accents)

    @classmethod
    def from_paleta(cls, p: dict) -> "Theme":
        """Tema de una paleta de assets/paletas.json (ver engine/paletas.py).

        `rose` es el segundo acento, salvo que la paleta traiga `rosa` («original»).
        """
        t = cls.platform()
        t.colors.update(primary=p["principal"], dark=p["oscuro"], light=p["claro"],
                        pink50=p["tinte50"], pink100=p["tinte100"],
                        rose=p.get("rosa") or p["acentos"][1])
        t.bg_gradient = tuple(p["fondo"])
        t.accents = list(p["acentos"])
        return t


def font_file(family: str, weight: int) -> Path:
    """Archivo TTF de la familia con el peso disponible más cercano.

    Una familia sin TTF (fuente de la plantilla del usuario) se mide con Poppins (peso >= 600)
    o DM Sans.
    """
    # fuente de plantilla sin TTF: medir con la de la plataforma de rol parecido
    # (Poppins es la más ancha, así que la medición es conservadora)
    files = _FONT_FILES.get(family) or _FONT_FILES["Poppins" if weight >= 600 else "DM Sans"]
    best = min(files, key=lambda w: (abs(w - weight), w))
    return FONTS_DIR / files[best]
