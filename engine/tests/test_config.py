import json

import pytest

from engine.config import load_config
from engine.errors import ConfigError


def test_load_default_config():
    c = load_config()
    assert c.max_slides == 20
    assert c.teacher == "Maria Farias"
    assert c.language_for("B1") == "es"
    assert c.language_for("C1") == "en"
    assert c.images.model == "gpt-image-2"
    assert c.animations.transition == "fade"


def _write(tmp_path, **over):
    base = json.loads(
        (load_config.__globals__["paths"].ROOT / "deck.config.json").read_text("utf-8")
    )
    base.update(over)
    p = tmp_path / "c.json"
    p.write_text(json.dumps(base), "utf-8")
    return p


@pytest.mark.parametrize(
    "over,field",
    [
        ({"maxSlides": 0}, "maxSlides"),
        ({"maxSlides": 41}, "maxSlides"),
        ({"maxImages": -1}, "maxImages"),
        ({"language": {"es": ["A1", "B2"], "en": ["B2", "C1"]}}, "language"),
    ],
)
def test_config_errors(tmp_path, over, field):
    with pytest.raises(ConfigError) as e:
        load_config(_write(tmp_path, **over))
    assert field in str(e.value)


def test_config_invalid_json(tmp_path):
    p = tmp_path / "bad.json"
    p.write_text("{no", "utf-8")
    with pytest.raises(ConfigError) as e:
        load_config(p)
    assert "JSON" in str(e.value)


def test_language_for_unknown_level():
    with pytest.raises(ConfigError):
        load_config().language_for("Z9")
