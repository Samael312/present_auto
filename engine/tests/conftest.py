import json
import shutil
from pathlib import Path

import pytest

from engine.config import AnimConfig, Config, ImagesConfig, load_config
from engine import paths


@pytest.fixture
def cfg() -> Config:
    """Config por defecto en memoria."""
    return Config(
        teacher="Maria Farias",
        max_slides=20,
        max_images=8,
        language={"es": ["A1", "A2", "B1"], "en": ["B2", "C1", "C2"]},
        images=ImagesConfig(
            provider="openai",
            fallback="openverse",
            model="gpt-image-1",
            style="colorful school-textbook illustration",
        ),
        animations=AnimConfig(
            max_sequences_per_slide=1, transition="fade", section_transition="morph"
        ),
        answers="end",
    )


@pytest.fixture
def tmp_root(tmp_path: Path, monkeypatch) -> Path:
    """Copia mínima de la estructura del proyecto en tmp_path."""
    for d in ("decks", "media/output", "media/work", "media/cache/images", "assets/fonts"):
        (tmp_path / d).mkdir(parents=True, exist_ok=True)
    shutil.copy(paths.ROOT / "deck.config.json", tmp_path / "deck.config.json")
    monkeypatch.setattr(paths, "ROOT", tmp_path)
    return tmp_path
