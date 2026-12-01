import json
import re
from pathlib import Path

import pytest
from lxml import etree
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

from engine import layouts, schema
from engine.build import build_deck
from engine.layouts import exercise
from engine.layouts.common import BuildContext
from engine.layouts.exercise import answer_lines
from engine.theme import Theme

FIX = Path(__file__).parent / "fixtures"
NS = {
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
    "mc": "http://schemas.openxmlformats.org/markup-compatibility/2006",
}


def xp(el, path: str):
    return etree._Element.xpath(el, path, namespaces=NS)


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


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


def slide_text(slide) -> str:
    return norm("\n".join(sh.text_frame.text for sh in walk(slide.shapes) if sh.has_text_frame))


def main_seq_pars(slide):
    return xp(slide._element, 
        "./p:timing/p:tnLst/p:par/p:cTn/p:childTnLst/p:seq"
        "/p:cTn[@nodeType='mainSeq']/p:childTnLst/p:par")


@pytest.fixture
def full(tmp_root, cfg):
    deck = load_fix("deck_full.json")
    name = write_deck(tmp_root, deck)
    return deck, Presentation(str(build_deck(name, config=cfg, images={})))


def test_registry_has_exercise_layouts():
    assert {"exercise", "quiz", "answers"} <= set(layouts.REGISTRY)
    assert set(schema.LAYOUT_RULES) <= set(layouts.REGISTRY)


def test_exercise_kinds_render(full):
    deck, prs = full
    kinds = set()
    for data, slide in zip(deck["slides"], prs.slides):
        if data["layout"] != "exercise":
            continue
        kinds.add(data["kind"])
        text = slide_text(slide)
        assert norm(data["title"]) in text
        if data.get("instructions"):
            assert norm(data["instructions"]) in text
        kind = data["kind"]
        if kind in ("gap", "translate", "truefalse"):
            for it in data["items"]:
                assert norm(it["q"]) in text, (kind, it["q"])
                if kind != "truefalse":
                    assert norm(it["a"]) not in text, (kind, it["a"])
        elif kind == "choice":
            for it in data["items"]:
                assert norm(it["q"]) in text
                for o in it["options"]:
                    assert o in text
        elif kind == "match":
            for p in data["pairs"]:
                assert p["left"] in text and p["right"] in text
        elif kind == "order":
            for it in data["items"]:
                for w in it["words"]:
                    assert w in text
                assert " ".join(it["words"]) not in text
        elif kind == "speak":
            for p in data["prompts"]:
                assert norm(p) in text
        assert not main_seq_pars(slide), kind  # los ejercicios no esconden nada
    assert kinds == set(schema.EXERCISE_KINDS)
    assert answer_lines(deck["slides"][13]) == []


def test_answer_lines():
    assert answer_lines({"id": "a", "kind": "gap", "items": [
        {"q": "I ___ (play).", "a": "played"}, {"q": "She ___ (walk).", "a": "walked"}]}) == [
        "1. played", "2. walked"]
    assert answer_lines({"id": "a", "kind": "translate", "items": [
        {"q": "Caminé.", "a": "I walked."}]}) == ["1. I walked."]
    assert answer_lines({"id": "a", "kind": "choice", "items": [
        {"q": "I ___ home.", "options": ["go", "went"], "a": 1},
        {"q": "He ___.", "options": ["ran", "run", "runs"], "a": 0}]}) == ["1. b) went", "2. a) ran"]
    assert answer_lines({"id": "a", "kind": "order", "items": [
        {"words": ["I", "walked", "home"]}]}) == ["1. I walked home"]
    tf = {"id": "a", "kind": "truefalse", "items": [{"q": "x", "a": True}, {"q": "y", "a": False}]}
    assert answer_lines(tf) == ["1. True", "2. False"]
    assert answer_lines(tf, language="es") == ["1. Verdadero", "2. Falso"]
    assert answer_lines({"id": "a", "kind": "speak", "prompts": ["Talk."]}) == []
    assert answer_lines({"id": "q1", "question": "Which?", "options": ["walk", "walked"],
                         "a": 1}) == ["Quiz: b) walked"]


def test_answer_lines_match_uses_shuffled_letters():
    ex = {"id": "ex3", "kind": "match", "pairs": [
        {"left": "walk", "right": "walked"}, {"left": "play", "right": "played"},
        {"left": "go", "right": "went"}, {"left": "see", "right": "saw"}]}
    order = exercise.match_order(ex)
    right = [ex["pairs"][k]["right"] for k in order]
    lines = answer_lines(ex)
    assert len(lines) == 4
    for i, line in enumerate(lines):
        n, letter = re.fullmatch(r"(\d+) → ([a-z])", line).groups()
        assert int(n) == i + 1
        assert right["abcdefgh".index(letter)] == ex["pairs"][i]["right"]


@pytest.mark.parametrize("n", [2, 3, 5, 8])
def test_shuffle_never_original(n):
    for seed in ("ex1", "ex2", "ex3", "abc", "q", "z9"):
        ex = {"id": seed, "kind": "match",
              "pairs": [{"left": f"l{k}", "right": f"r{k}"} for k in range(n)]}
        assert exercise.match_order(ex) != list(range(n))
        assert sorted(exercise.match_order(ex)) == list(range(n))
        words = [f"w{k}" for k in range(n)]
        o = {"id": seed, "kind": "order", "items": [{"words": words}, {"words": ["a", "b"]}]}
        shuffled = exercise.order_words(o)
        assert shuffled[0] != words and sorted(shuffled[0]) == sorted(words)
        assert shuffled[1] == ["b", "a"]


def _match_right_column(prs, idx: int) -> list[str]:
    slide = prs.slides[idx]
    rights = [sh for sh in walk(slide.shapes) if sh.has_text_frame
              and sh.text_frame.text in ("walked", "played")]
    rights.sort(key=lambda s: s.top)
    return [s.text_frame.text for s in rights]


def test_match_shuffle_deterministic(tmp_root, cfg):
    deck = load_fix("deck_full.json")
    name = write_deck(tmp_root, deck)
    first = _match_right_column(Presentation(str(build_deck(name, config=cfg, images={}))), 9)
    second = _match_right_column(Presentation(str(build_deck(name, config=cfg, images={}))), 9)
    assert first == second == ["played", "walked"]  # orden original: walked, played


def test_quiz_emoji(full):
    deck, prs = full
    slide = prs.slides[14]
    text = slide_text(slide)
    assert "Which one is past?" in text and "walk" in text and "walked" in text
    emoji = [sh for sh in walk(slide.shapes) if sh.has_text_frame and sh.text_frame.text == "🎯"]
    assert len(emoji) == 1
    assert {r.font.name for p in emoji[0].text_frame.paragraphs for r in p.runs} == {
        "Segoe UI Emoji"}


def test_answers_full(full):
    deck, prs = full
    slide = prs.slides[15]
    text = slide_text(slide)
    expected = []
    exs = {s["id"]: s for s in deck["slides"] if "id" in s}
    for r in deck["slides"][15]["refs"]:
        expected += answer_lines(exs[r], language="es")
    assert len(expected) == 9
    for line in expected:
        assert norm(line) in text
    assert len(main_seq_pars(slide)) == len(expected)


def answers_deck(n: int, anim: bool = True) -> dict:
    deck = load_fix("deck_min.json")
    deck["name"] = f"ANS{n}"
    ans = {"layout": "answers", "refs": ["g"]}
    if not anim:
        ans["anim"] = False
    deck["slides"][2:2] = [
        {"layout": "exercise", "kind": "gap", "id": "g", "title": "Complete",
         "items": [{"q": f"I ___ (walk) {k}.", "a": "walked"} for k in range(n)]},
        ans,
    ]
    return deck


def test_answers_click_each(tmp_root, cfg):
    name = write_deck(tmp_root, answers_deck(5))
    prs = Presentation(str(build_deck(name, config=cfg, images={})))
    pars = main_seq_pars(prs.slides[3])
    assert len(pars) == 5
    spids = [xp(par, ".//p:spTgt/@spid")[0] for par in pars]
    texts = {str(sh.shape_id): sh.text_frame.text for sh in walk(prs.slides[3].shapes)
             if sh.has_text_frame}
    assert [texts[s] for s in spids] == [f"{k}. walked" for k in range(1, 6)]


def test_anim_false_skips_sequence(tmp_root, cfg):
    name = write_deck(tmp_root, answers_deck(3, anim=False))
    prs = Presentation(str(build_deck(name, config=cfg, images={})))
    assert not xp(prs.slides[3]._element, "./p:timing")
    assert "1. walked" in slide_text(prs.slides[3])


def _transition(slide) -> str:
    el = slide._element
    if xp(el, "./mc:AlternateContent/mc:Choice/p:transition"):
        return "morph"
    tr = xp(el, "./p:transition")
    if not tr:
        return "none"
    return etree.QName(tr[0][0]).localname


def test_build_transitions_and_clicks(full):
    deck, prs = full
    for data, slide in zip(deck["slides"], prs.slides):
        want = "morph" if data["layout"] in ("cover", "section") else "fade"
        assert _transition(slide) == want, data["layout"]
    vocab = prs.slides[3]
    assert len(main_seq_pars(vocab)) == 3


def test_slide_transition_override(tmp_root, cfg):
    deck = load_fix("deck_min.json")
    deck["slides"][0]["transition"] = "fade"
    deck["slides"][1]["transition"] = "none"
    name = write_deck(tmp_root, deck)
    prs = Presentation(str(build_deck(name, config=cfg, images={})))
    assert [_transition(s) for s in prs.slides] == ["fade", "none", "fade"]


# --- render directo ---

@pytest.fixture
def ctx(cfg):
    return BuildContext(theme=Theme.platform(), config=cfg,
                        meta={"topic": "Past simple", "class": 3, "level": "A2",
                              "teacher": "Maria Farias"},
                        language="en", images={}, exercises={})


def new_slide():
    prs = Presentation()
    prs.slide_width, prs.slide_height = 12192000, 6858000
    return prs.slides.add_slide(prs.slide_layouts[6])


@pytest.mark.parametrize("kind,body", [
    ("gap", [{"q": f"Sentence number {k} with a ___ (gap) to fill in.", "a": "x"}
             for k in range(6)]),
    ("choice", [{"q": f"Question {k}: she ___ to school.", "options": ["go", "went", "goes",
                                                                       "gone"], "a": 1}
                for k in range(6)]),
    ("match", [{"left": f"left phrase {k}", "right": f"right meaning {k}"} for k in range(8)]),
    ("order", [{"words": ["yesterday", "I", "walked", "to", "the", "park", "with", "friends"]}
               for _ in range(6)]),
    ("truefalse", [{"q": f"Statement number {k} is a past form.", "a": k % 2 == 0}
                   for k in range(6)]),
    ("speak", [f"Tell your partner about thing {k} you did yesterday." for k in range(4)]),
])
def test_exercise_max_items_fit(ctx, kind, body):
    field = schema.EXERCISE_BODY[kind]
    data = {"layout": "exercise", "kind": kind, "id": "x", "title": "Practice",
            "instructions": "Read carefully and answer.", field: body}
    res = layouts.REGISTRY["exercise"](new_slide(), data, ctx, 1)
    assert res.click_shapes == []


def test_answers_many_lines_fit(ctx):
    ctx.exercises = {
        f"e{j}": {"layout": "exercise", "kind": "gap", "id": f"e{j}", "title": f"Exercise {j}",
                  "items": [{"q": "q", "a": "a longer answer here"} for _ in range(6)]}
        for j in range(5)
    }
    data = {"layout": "answers", "refs": list(ctx.exercises)}
    res = layouts.REGISTRY["answers"](new_slide(), data, ctx, 1)
    assert len(res.click_shapes) == 30


def _sizes(slide, text: str) -> set[float]:
    return {r.font.size.pt for sh in walk(slide.shapes) if sh.has_text_frame
            for p in sh.text_frame.paragraphs for r in p.runs
            if r.text.strip() and r.text.strip() in text and r.font.size}


@pytest.mark.parametrize("kind,item", [
    ("gap", {"q": "I ___ (play) tennis.", "a": "played"}),
    ("choice", {"q": "He ___ the door.", "options": ["open", "opened", "opens"], "a": 1}),
])
def test_sparse_exercise_large_text(ctx, kind, item):
    slide = new_slide()
    data = {"layout": "exercise", "kind": kind, "id": "x", "title": "Practice", "items": [item]}
    layouts.REGISTRY["exercise"](slide, data, ctx, 1)
    assert min(_sizes(slide, item["q"])) >= 24
    if kind == "choice":
        assert min(_sizes(slide, "a) open b) opened c) opens")) >= 24


def test_answers_continued_header(ctx):
    ctx.exercises = {"e": {"layout": "exercise", "kind": "gap", "id": "e", "title": "Complete",
                           "items": [{"q": "q", "a": "x"}] * 6}}
    data = {"layout": "answers", "refs": ["e"] * 6}  # 36 líneas: un bloque pasa de columna
    slide = new_slide()
    res = layouts.REGISTRY["answers"](slide, data, ctx, 1)
    assert len(res.click_shapes) == 36
    texts = [sh.text_frame.text for sh in walk(slide.shapes) if sh.has_text_frame]
    cont = [t for t in texts if t == "Complete (cont.)"]
    assert cont, texts
    tops = {}
    for sh in walk(slide.shapes):
        if sh.has_text_frame and sh.text_frame.text.startswith("Complete"):
            tops.setdefault(sh.left, []).append(sh.top)
    assert len(tops) >= 2  # cabeceras en más de una columna
