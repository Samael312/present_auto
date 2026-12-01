"""Errores del motor. Los mensajes van en español."""


class EngineError(Exception):
    """Error base del motor."""


class ConfigError(EngineError):
    """Configuración inválida."""


class DeckError(EngineError):
    """Plan de presentación (deck.json) inválido."""


class BuildError(EngineError):
    """Fallo al construir la presentación."""


class OfficeUnavailable(EngineError):
    """PowerPoint no está disponible."""


class OfficeError(EngineError):
    """Fallo al automatizar PowerPoint."""
