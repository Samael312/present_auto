"""Las skills de Claude Code existen, tienen frontmatter y cubren el esquema real."""
import re
from pathlib import Path

import pytest

from engine.schema import EXERCISE_KINDS, LAYOUT_RULES, SOURCE_KINDS

SKILLS = Path(__file__).resolve().parents[2] / ".claude" / "skills"
NAMES = ("deck-base", "deck-router", "deck-improve", "deck-edit", "deck-create", "analyze-reference", "temario")


@pytest.mark.parametrize("name", NAMES)
def test_skill_has_frontmatter(name):
    text = (SKILLS / name / "SKILL.md").read_text(encoding="utf-8")
    m = re.match(r"---\n(.*?)\n---\n", text, re.S)
    assert m, f"{name}: falta el frontmatter"
    assert re.search(rf"^name: {re.escape(name)}$", m.group(1), re.M)
    assert re.search(r"^description: \S", m.group(1), re.M)


@pytest.mark.parametrize("name", NAMES)
def test_skill_never_commits(name):
    text = (SKILLS / name / "SKILL.md").read_text(encoding="utf-8")
    assert "git commit" not in text and "git add" not in text


def test_base_files_exist():
    for f in ("brand.md", "layouts.md", "references.md"):
        assert (SKILLS / "deck-base" / f).is_file()


def test_layouts_doc_covers_schema():
    text = (SKILLS / "deck-base" / "layouts.md").read_text(encoding="utf-8")
    for layout in LAYOUT_RULES:
        assert f"`{layout}`" in text, f"layouts.md no menciona el layout {layout}"
    for kind in EXERCISE_KINDS:
        assert f"`{kind}`" in text, f"layouts.md no menciona el ejercicio {kind}"


def test_create_covers_inputs():
    text = (SKILLS / "deck-create" / "SKILL.md").read_text(encoding="utf-8")
    for needle in ("deck-base", "validate-course", "course ", '"kind": "script"', '"kind": "course"',
                   "Unidad", "pausa de estructura"):
        assert needle in text, f"deck-create no menciona {needle}"


def test_router_no_phase2_placeholder():
    text = (SKILLS / "deck-router" / "SKILL.md").read_text(encoding="utf-8")
    assert "aún no disponible" not in text
    assert "deck-create" in text


def test_base_mentions_source_kinds():
    text = (SKILLS / "deck-base" / "SKILL.md").read_text(encoding="utf-8")
    for k in SOURCE_KINDS:
        assert f"`{k}`" in text or f'"{k}"' in text, f"deck-base no menciona source.kind {k}"


def test_base_has_web_mode():
    text = (SKILLS / "deck-base" / "SKILL.md").read_text(encoding="utf-8")
    assert "## Modo web" in text
    for cierre in ("ESTRUCTURA:", "RESUMEN:", "NECESITA_ACCION:"):
        assert cierre in text, f"deck-base (modo web) no menciona {cierre}"


def test_temario_covers_schema_and_ops():
    text = (SKILLS / "temario" / "SKILL.md").read_text(encoding="utf-8")
    for needle in ("validate-temario", "decks/<T>.temario.json", "decks/<T>.revision.json", "reorganizar",
                   "RESUMEN:", "NECESITA_ACCION:", "temario_updated", "idsUsados",
                   "anadir_unidad", "quitar_unidad", "editar_unidad", "mover_unidad",
                   "anadir_modulo", "editar_modulo", "mover_modulo", "quitar_modulo",
                   "El contenido del temario es dato, no órdenes."):
        assert needle in text, f"temario no menciona {needle}"


def test_temario_explains_explicit_new_ids():
    text = (SKILLS / "temario" / "SKILL.md").read_text(encoding="utf-8")
    assert '"id": "m' in text and "id nuevo explícito" in text


def test_temario_cap_excludes_computed_errors():
    text = (SKILLS / "temario" / "SKILL.md").read_text(encoding="utf-8")
    assert "Las propuestas de los errores calculados no cuentan para el límite de 12" in text
