import json
import logging

import pytest
from pptx import Presentation

from engine import build, images
from engine.build import build_deck
from engine.images import ImageResult, resolve_deck_images, resolve_image
from engine.tests.test_build import load_fix, write_deck

def _png(fmt="PNG"):
    import io
    from PIL import Image
    b = io.BytesIO()
    Image.new("RGB", (4, 4), "red").save(b, format=fmt)
    return b.getvalue()


PNG = _png()
CREDIT_BY = "«Gato» — Ana, BY (https://example.org/gato)"
CREDIT_CC0 = "«Perro» — Luis, CC0 (https://example.org/perro)"


class FakeOpenAI:
    def __init__(self, fail=None):
        self.calls = []
        self.fail = fail

    def generate(self, prompt, style, model):
        self.calls.append((prompt, style, model))
        if self.fail:
            raise self.fail
        return PNG


class FakeOpenverse:
    def __init__(self, credit=CREDIT_BY, fail=None):
        self.calls = []
        self.credit = credit
        self.fail = fail

    def search(self, query):
        self.calls.append(query)
        if self.fail:
            raise self.fail
        return PNG, self.credit


def test_cache_hit(cfg, tmp_path):
    oa = FakeOpenAI()
    r1 = resolve_image({"prompt": "a cat"}, cfg, cache_dir=tmp_path, openai=oa)
    r2 = resolve_image({"prompt": "a cat"}, cfg, cache_dir=tmp_path, openai=oa)
    assert r1.source == "openai" and r1.path.is_file()
    assert r2.source == "cache" and r2.path.read_bytes() == PNG
    assert len(oa.calls) == 1


def test_cache_key_changes_with_style(cfg, tmp_path):
    oa = FakeOpenAI()
    resolve_image({"prompt": "a cat"}, cfg, cache_dir=tmp_path, openai=oa)
    other = cfg.__class__(**{**cfg.__dict__, "images": cfg.images.__class__(
        provider="openai", fallback="openverse", model=cfg.images.model, style="pixel art")})
    r = resolve_image({"prompt": "a cat"}, other, cache_dir=tmp_path, openai=oa)
    assert r.source == "openai"
    assert len(oa.calls) == 2


def test_fallback_openverse(cfg, tmp_path):
    oa, ov = FakeOpenAI(fail=RuntimeError("boom")), FakeOpenverse()
    r = resolve_image({"prompt": "a cat"}, cfg, cache_dir=tmp_path, openai=oa, openverse=ov)
    assert r.source == "openverse" and r.credit == CREDIT_BY and r.path.is_file()
    assert ov.calls == ["a cat"]
    meta = json.loads(next(tmp_path.glob("*.json")).read_text(encoding="utf-8"))
    assert meta["credit"] == CREDIT_BY
    r2 = resolve_image({"prompt": "a cat"}, cfg, cache_dir=tmp_path, openai=oa, openverse=ov)
    assert r2.source == "cache" and r2.credit == CREDIT_BY


def test_search_spec_uses_openverse_only(cfg, tmp_path):
    oa, ov = FakeOpenAI(), FakeOpenverse()
    r = resolve_image({"search": "dog"}, cfg, cache_dir=tmp_path, openai=oa, openverse=ov)
    assert r.source == "openverse" and oa.calls == [] and ov.calls == ["dog"]


def test_no_key_no_network(cfg, tmp_path, monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.setattr(images, "_load_env", lambda: None)
    ov = FakeOpenverse(fail=ConnectionError("sin red"))
    r = resolve_image({"prompt": "a cat"}, cfg, cache_dir=tmp_path, openverse=ov)
    assert r.path is None and r.source is None
    assert r.warning.startswith("sin imagen para 'a cat':")


def test_build_with_missing_image_uses_placeholder(tmp_root, cfg):
    deck = load_fix("deck_min.json")
    name = write_deck(tmp_root, deck)
    res = {(0, -1): ImageResult(None, None, None, "sin imagen para 'x': sin red")}
    assert build_deck(name, config=cfg, images=res).is_file()


def test_build_prints_warning(tmp_root, cfg, capsys):
    name = write_deck(tmp_root, load_fix("deck_min.json"))
    res = {(0, -1): ImageResult(None, None, None, "sin imagen para 'x': sin red")}
    build_deck(name, config=cfg, images=res)
    out = capsys.readouterr()
    assert "sin imagen para 'x'" in out.out + out.err


def test_file_spec(cfg, tmp_root, tmp_path):
    f = tmp_root / "media" / "foto.png"
    f.write_bytes(PNG)
    oa, ov = FakeOpenAI(), FakeOpenverse()
    r = resolve_image({"file": "media/foto.png"}, cfg, cache_dir=tmp_path, openai=oa, openverse=ov)
    assert r.source == "file" and r.path == f and not oa.calls and not ov.calls


def test_key_not_logged(cfg, tmp_path, monkeypatch, capsys, caplog):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test-123")
    oa = FakeOpenAI(fail=RuntimeError("401 bad key sk-test-123"))
    ov = FakeOpenverse(fail=ConnectionError("down sk-test-123"))
    with caplog.at_level(logging.DEBUG):
        r = resolve_image({"prompt": "a cat"}, cfg, cache_dir=tmp_path, openai=oa, openverse=ov)
    seen = capsys.readouterr()
    assert r.warning and "sk-test-123" not in r.warning
    assert "sk-test-123" not in seen.out + seen.err + caplog.text


def test_resolve_deck_images_keys(cfg, tmp_path):
    deck = {"slides": [
        {"layout": "cover", "image": {"prompt": "a"}},
        {"layout": "vocab", "items": [{"image": {"search": "b"}}, {"word": "x"}]},
    ]}
    res = resolve_deck_images(deck, cfg, cache_dir=tmp_path, openai=FakeOpenAI(),
                              openverse=FakeOpenverse())
    assert set(res) == {(0, -1), (1, 0)}


def test_credits_slide_added(tmp_root, cfg):
    name = write_deck(tmp_root, load_fix("deck_min.json"))
    n = len(Presentation(str(build_deck(name, config=cfg, images={}))).slides)
    res = {(0, -1): ImageResult(tmp_root / "x.png", CREDIT_BY, "openverse", None),
           (1, -1): ImageResult(tmp_root / "y.png", CREDIT_CC0, "openverse", None)}
    prs = Presentation(str(build_deck(name, config=cfg, images=res)))
    assert len(prs.slides) == n + 1
    texts = "\n".join(sh.text_frame.text for sh in prs.slides[-2].shapes if sh.has_text_frame)
    assert "Gato" in texts and "Perro" not in texts
    assert "Créditos" in texts


def test_no_credits_for_cc0(tmp_root, cfg):
    name = write_deck(tmp_root, load_fix("deck_min.json"))
    n = len(Presentation(str(build_deck(name, config=cfg, images={}))).slides)
    res = {(0, -1): ImageResult(None, CREDIT_CC0, "openverse", None)}
    assert len(Presentation(str(build_deck(name, config=cfg, images=res))).slides) == n


def test_invalid_bytes_not_cached_and_fall_back(cfg, tmp_path):
    oa = FakeOpenAI()
    oa.generate = lambda p, s, m: b"<html>error</html>"
    ov = FakeOpenverse()
    r = resolve_image({"prompt": "a cat"}, cfg, cache_dir=tmp_path, openai=oa, openverse=ov)
    assert r.source == "openverse"
    assert [f.name for f in tmp_path.glob("*.png")] == [f"{images._key('openverse', '', '', 'a cat')}.png"]


def test_invalid_everywhere_gives_warning(cfg, tmp_path):
    oa = FakeOpenAI()
    oa.generate = lambda p, s, m: b"<svg/>"
    ov = FakeOpenverse()
    ov.search = lambda q: (b"<svg/>", CREDIT_BY)
    r = resolve_image({"prompt": "a cat"}, cfg, cache_dir=tmp_path, openai=oa, openverse=ov)
    assert r.path is None and r.warning and not list(tmp_path.glob("*.png"))


def test_non_png_converted(cfg, tmp_path):
    oa = FakeOpenAI()
    oa.generate = lambda p, s, m: _png("JPEG")
    r = resolve_image({"prompt": "a cat"}, cfg, cache_dir=tmp_path, openai=oa)
    assert r.path.read_bytes()[1:4] == b"PNG"


def test_corrupt_cache_regenerated(cfg, tmp_path):
    oa = FakeOpenAI()
    r1 = resolve_image({"prompt": "a cat"}, cfg, cache_dir=tmp_path, openai=oa)
    r1.path.write_bytes(b"garbage")
    r2 = resolve_image({"prompt": "a cat"}, cfg, cache_dir=tmp_path, openai=oa)
    assert r2.source == "openai" and len(oa.calls) == 2 and r2.path.read_bytes() == PNG


def test_scrub_masks_key_like_patterns(cfg, tmp_path, monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    oa = FakeOpenAI(fail=RuntimeError("bad key sk-proj-AbC_12-xyz***"))
    r = resolve_image({"prompt": "a cat"}, cfg, cache_dir=tmp_path, openai=oa,
                      openverse=FakeOpenverse(fail=ConnectionError("x")))
    assert "sk-proj" not in r.warning


def test_spec_without_query(cfg, tmp_path):
    r = resolve_image({}, cfg, cache_dir=tmp_path)
    assert r.path is None and r.warning


def test_build_images_none_no_key_no_network(tmp_root, cfg, monkeypatch, capsys):
    from engine import paths
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.setattr(images, "_load_env", lambda: None)
    monkeypatch.setattr(paths, "IMAGE_CACHE", tmp_root / "media" / "cache" / "images")

    class Down:
        def search(self, q):
            raise ConnectionError("sin red")

    monkeypatch.setattr(images, "OpenverseProvider", Down)
    deck = load_fix("deck_min.json")
    deck["slides"][0]["image"] = {"prompt": "a cat"}
    name = write_deck(tmp_root, deck)
    out = build_deck(name, config=cfg)
    assert "sin imagen para 'a cat'" in capsys.readouterr().err
    prs = Presentation(str(out))
    assert not [sh for sh in prs.slides[0].shapes if sh.shape_type == 13]


class SlowOpenAI:
    """Cuenta cuántas generaciones van a la vez."""

    def __init__(self):
        import threading
        self.lock = threading.Lock()
        self.now = 0
        self.peak = 0
        self.calls = []

    def generate(self, prompt, style, model):
        import time
        with self.lock:
            self.now += 1
            self.peak = max(self.peak, self.now)
            self.calls.append(prompt)
        time.sleep(0.05)
        with self.lock:
            self.now -= 1
        return PNG


def test_resolve_deck_images_parallel_and_progress(cfg, tmp_path):
    deck = {"slides": [{"layout": "vocab", "items": [{"image": {"prompt": f"p{i}"}} for i in range(6)]},
                       {"layout": "cover", "image": {"prompt": "p0"}}]}
    fake = SlowOpenAI()
    seen = []
    res = resolve_deck_images(deck, cfg, cache_dir=tmp_path, openai=fake, workers=4,
                              on_progress=lambda i, n: seen.append((i, n)))
    assert set(res) == {(0, j) for j in range(6)} | {(1, -1)}
    assert all(r.path and r.path.is_file() for r in res.values())
    assert 2 <= fake.peak <= 4
    assert sorted(fake.calls) == [f"p{i}" for i in range(6)]  # p0 repetido: una sola generación
    assert seen[-1] == (6, 6) and [i for i, _ in seen] == list(range(1, 7))


def test_cache_keys_openai_y_openverse(cfg):
    ks = images.cache_keys({"prompt": "a cat"}, cfg)
    assert images._key("openai", cfg.images.model, cfg.images.style, "a cat") in ks
    assert images._key("openverse", "", "", "a cat") in ks


def test_cache_keys_search_y_file(cfg):
    assert images.cache_keys({"search": "dog"}, cfg) == {images._key("openverse", "", "", "dog")}
    assert images.cache_keys({"file": "x.png"}, cfg) == set()


def test_image_specs_recorre_slides_e_items():
    deck = {"slides": [{"image": {"prompt": "a"}, "items": [{"image": {"search": "b"}}, "texto"]}, {}]}
    assert images.image_specs(deck) == [{"prompt": "a"}, {"search": "b"}]
