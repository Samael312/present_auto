import json
import re
from pathlib import Path

import pytest
from PIL import Image
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

from engine import layouts, schema
from engine.build import build_deck
from engine.errors import BuildError
from engine.images import ImageResult
from engine.layouts import common
from engine.layouts.common import BuildContext, LayoutResult
from engine.theme import Theme

FIX = Path(__file__).parent / "fixtures"
THEORY = ("cover", "section", "text", "vocab", "grammar", "table", "examples", "closing", "credits")


def load_fix(name: str) -> dict:
    return json.loads((FIX / name).read_text(encoding="utf-8"))


def write_deck(root: Path, deck: dict) -> str:
    (root / "decks" / f"{deck['name']}.deck.json").write_text(
        json.dumps(deck, ensure_ascii=False), encoding="utf-8"
    )
    return deck["name"]


def walk(shapes):
    for sh in shapes:
        if sh.shape_type == MSO_SHAPE_TYPE.GROUP:
            yield from walk(sh.shapes)
        else:
            yield sh


def shape_texts(slide) -> list[str]:
    out = []
    for sh in walk(slide.shapes):
        if sh.has_text_frame:
            out.append(sh.text_frame.text)
        elif getattr(sh, "has_table", False) and sh.has_table:
            out.extend(c.text_frame.text for r in sh.table.rows for c in r.cells)
    return out


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


def make_png(path: Path) -> Path:
    Image.new("RGB", (64, 48), (233, 30, 140)).save(path)
    return path


@pytest.fixture
def theory_pptx(tmp_root, cfg):
    deck = load_fix("deck_theory.json")
    png = make_png(tmp_root / "img.png")
    images = {
        (0, -1): ImageResult(path=png, credit=None, source="file", warning=None),
        (2, -1): ImageResult(path=png, credit=None, source="file", warning=None),
        (4, 0): ImageResult(path=png, credit=None, source="cache", warning=None),
        (4, 1): ImageResult(path=None, credit=None, source=None, warning="sin imagen"),
    }
    name = write_deck(tmp_root, deck)
    prs = Presentation(str(build_deck(name, config=cfg, images=images)))
    return deck, prs


def test_registry_has_theory_layouts():
    assert set(THEORY) <= set(layouts.REGISTRY)
    assert set(THEORY) <= set(schema.LAYOUT_RULES)


def test_theory_fixture_is_valid(cfg):
    assert schema.validate_deck(load_fix("deck_theory.json"), cfg, root=FIX) == []
    assert set(THEORY) == {s["layout"] for s in load_fix("deck_theory.json")["slides"]}


def test_layouts_native_text(theory_pptx):
    deck, prs = theory_pptx
    assert len(prs.slides) == len(deck["slides"])
    pictures_expected = {0: 1, 2: 1, 4: 1}
    for i, (data, slide) in enumerate(zip(deck["slides"], prs.slides)):
        joined = norm("\n".join(shape_texts(slide)))
        wanted = [t for t in schema.slide_text(data).split("\n") if t.strip()]
        if data["layout"] == "cover":
            m = deck["meta"]
            wanted = [m["topic"], f"Clase {m['class']}", m["module"], m["level"], "Maria Farias"]
        assert wanted, data["layout"]
        for t in wanted:
            assert norm(t) in joined, (i, data["layout"], t)
        pics = [sh for sh in walk(slide.shapes) if sh.shape_type == MSO_SHAPE_TYPE.PICTURE]
        assert len(pics) == pictures_expected.get(i, 0), (i, data["layout"])
        for p in pics:
            assert not p.has_text_frame


def test_fonts_are_theme_fonts(theory_pptx):
    _, prs = theory_pptx
    names = set()
    for slide in prs.slides:
        for sh in walk(slide.shapes):
            if sh.has_text_frame:
                for p in sh.text_frame.paragraphs:
                    names.update(r.font.name for r in p.runs if r.text.strip())
    assert names and all(n.startswith(("Poppins", "DM Sans")) for n in names), names


def test_examples_language(tmp_root, cfg):
    deck = load_fix("deck_min.json")
    deck["name"] = "EN"
    deck["meta"]["level"] = "B2"
    deck["language"] = "en"
    deck["slides"].insert(1, {"layout": "examples", "title": "Examples", "items": [
        {"en": "I walked home.", "es": "Caminé a casa."},
        {"en": "She played tennis.", "es": "Ella jugó tenis."},
    ]})
    name = write_deck(tmp_root, deck)
    prs = Presentation(str(build_deck(name, config=cfg, images={})))
    text = "\n".join(shape_texts(prs.slides[1]))
    assert "I walked home." in text and "She played tennis." in text
    assert "Caminé" not in text and "Ella jugó" not in text


# --- render directo de layouts ---

@pytest.fixture
def ctx(cfg):
    return BuildContext(theme=Theme.platform(), config=cfg,
                        meta={"topic": "Past simple", "class": 3, "level": "A2",
                              "teacher": "Maria Farias"},
                        language="es", images={}, exercises={})


def new_slide():
    prs = Presentation()
    prs.slide_width, prs.slide_height = 12192000, 6858000
    return prs.slides.add_slide(prs.slide_layouts[6])


@pytest.mark.parametrize("n", [2, 4, 6])
def test_vocab_click_shapes(ctx, n):
    data = {"layout": "vocab", "title": "Vocabulary",
            "items": [{"word": f"word{j}", "hint": f"pista {j}"} for j in range(n)]}
    res = layouts.REGISTRY["vocab"](new_slide(), data, ctx, 1)
    assert isinstance(res, LayoutResult)
    assert len(res.click_shapes) == n
    for j, sh in enumerate(res.click_shapes):
        texts = [s.text_frame.text for s in walk([sh]) if s.has_text_frame]
        assert f"word{j}" in texts


def test_examples_click_shapes(ctx):
    data = {"layout": "examples", "title": "Examples",
            "items": [{"en": f"Sentence {j}.", "es": f"Frase {j}."} for j in range(4)]}
    res = layouts.REGISTRY["examples"](new_slide(), data, ctx, 1)
    assert len(res.click_shapes) == 4


def test_static_layouts_no_clicks(ctx):
    res = layouts.REGISTRY["section"](new_slide(), {"layout": "section", "title": "Hi"}, ctx, 1)
    assert res.click_shapes == []


def test_add_textbox_overflow(ctx):
    with pytest.raises(BuildError, match="el texto no cabe en 'rule'; parte la diapositiva en dos"):
        common.add_textbox(new_slide(), "word " * 500, 0, 0, 914400, 914400,
                           family="DM Sans", weight=400, max_pt=24, min_pt=16,
                           color="#1a1a2e", field="rule")


def test_placeholder_without_image(ctx):
    slide = new_slide()
    sh = common.add_picture_or_placeholder(slide, None, 0, 0, 914400, 914400, "yesterday", ctx)
    assert sh.shape_type != MSO_SHAPE_TYPE.PICTURE
    assert sh.text_frame.text == "Y"
