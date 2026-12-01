"""Registro de layouts: nombre -> render(slide, data, ctx, idx) -> LayoutResult."""
from typing import Callable

from engine.layouts import (
    answers, closing, cover, credits, examples, exercise, grammar, quiz, section, table,
    text, vocab,
)

REGISTRY: dict[str, Callable] = {
    "cover": cover.render,
    "section": section.render,
    "text": text.render,
    "vocab": vocab.render,
    "grammar": grammar.render,
    "table": table.render,
    "examples": examples.render,
    "exercise": exercise.render,
    "quiz": quiz.render,
    "answers": answers.render,
    "closing": closing.render,
    "credits": credits.render,
}
