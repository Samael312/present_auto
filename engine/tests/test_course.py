"""Cursos (decks/<curso>.course.json): validación y estado por archivos."""
import copy
import json
import os

import pytest

from engine import course, paths
from engine.errors import EngineError


def _course():
    return {
        "version": 1,
        "name": "C",
        "source": {"file": "media/input/esquema.md", "kind": "outline"},
        "meta": {"module": "Módulo 2", "level": "A1", "teacher": "Maria Farias"},
        "items": [
            {"class": 1, "topic": "To have", "notes": "afirmativas", "deck": "C_01", "module": "Unidad 10"},
            {"class": 2, "topic": "La casa", "notes": "", "deck": "C_02"},
        ],
    }


@pytest.fixture
def root(tmp_root):
    (tmp_root / "media" / "input").mkdir(parents=True, exist_ok=True)
    (tmp_root / "media" / "input" / "esquema.md").write_text("- a\n- b\n", encoding="utf-8")
    return tmp_root


def _errs(c, cfg, root):
    return course.validate_course(c, cfg, root=root, name="C")


def test_valid_course(cfg, root):
    assert _errs(_course(), cfg, root) == []
    c = _course()
    c["source"] = None
    assert _errs(c, cfg, root) == []


def _set(c, path, value):
    *head, last = path
    obj = c
    for k in head:
        obj = obj[k]
    if value is _DEL:
        del obj[last]
    else:
        obj[last] = value
    return c


_DEL = object()


@pytest.mark.parametrize("path,value,msg", [
    (("version",), 2, "version: debe ser 1"),
    (("name",), "Otro", "name: debe ser 'C' (nombre del archivo)"),
    (("source",), {"file": "media/input/no.md", "kind": "outline"}, "source.file: no existe 'media/input/no.md'"),
    (("source", "kind"), "pdf", "source.kind: debe ser 'outline' o 'temario'"),
    (("meta", "level"), "Z9", "meta.level: el nivel debe ser uno de: A1, A2, B1, B2, C1, C2"),
    (("meta", "module"), 3, "meta.module: debe ser un texto"),
    (("items",), [], "items: debe tener entre 1 y 40 clases"),
    (("items", 0, "topic"), "", "items[0].topic: falta el tema"),
    (("items", 0, "notes"), _DEL, "items[0].notes: debe ser un texto (puede ser vacío)"),
    (("items", 1, "deck"), "C_01", "items[1].deck: repetido"),
    (("items", 1, "class"), 1, "items[1].class: repetido"),
    (("items", 0, "deck"), "Clase ñ 1", "items[0].deck: nombre no válido (usa Clase_n_1)"),
    (("items", 0, "deck"), "C", "items[0].deck: no puede llamarse igual que el curso"),
    (("items", 0, "module"), 5, "items[0].module: debe ser un texto"),
])
def test_rules(cfg, root, path, value, msg):
    c = _set(copy.deepcopy(_course()), path, value)
    assert msg in _errs(c, cfg, root)


def _temario_course():
    c = _course()
    c["source"] = {"kind": "temario", "temario": "T", "synced": "2026-12-07T10:00:00Z"}
    c["items"][0]["unit_id"] = "u1"
    c["items"][1]["unit_id"] = "u2"
    return c


def _write_temario(root, name="T"):
    (root / "decks").mkdir(parents=True, exist_ok=True)
    (root / "decks" / f"{name}.temario.json").write_text("{}", encoding="utf-8")


def test_temario_course_valid(cfg, root):
    _write_temario(root)
    assert _errs(_temario_course(), cfg, root) == []


def test_temario_course_missing_temario_is_ok(cfg, root):
    # si se elimina el temario, el curso queda como hoy: no es un error
    assert _errs(_temario_course(), cfg, root) == []


@pytest.mark.parametrize("bad", ["", "a/b", "../x", 3, None])
def test_temario_course_bad_name(cfg, root, bad):
    c = _temario_course()
    c["source"]["temario"] = bad
    assert "source.temario: debe ser el nombre de un temario" in _errs(c, cfg, root)


def test_course_version_true_rejected(cfg, root):
    c = _course()
    c["version"] = True
    assert "version: debe ser 1" in _errs(c, cfg, root)


def test_temario_course_rejects_file_and_bad_synced(cfg, root):
    _write_temario(root)
    c = _temario_course()
    c["source"]["file"] = "media/input/esquema.md"
    c["source"]["synced"] = "ayer"
    errs = _errs(c, cfg, root)
    assert "source.file: no se usa con un temario" in errs
    assert "source.synced: debe ser una fecha ISO" in errs


@pytest.mark.parametrize("uid", ["1", "U1", "u", "u1 ", 3, [], {}])
def test_unit_id_format(cfg, root, uid):
    _write_temario(root)
    c = _temario_course()
    c["items"][0]["unit_id"] = uid
    assert "items[0].unit_id: debe tener la forma u<n> (p. ej. u1)" in _errs(c, cfg, root)


def test_unit_id_repeated(cfg, root):
    _write_temario(root)
    c = _temario_course()
    c["items"][1]["unit_id"] = "u1"
    assert "items[1].unit_id: repetido" in _errs(c, cfg, root)


def test_unit_id_optional_on_outline(cfg, root):
    c = _course()
    c["items"][0]["unit_id"] = None
    assert _errs(c, cfg, root) == []


def test_too_many_items(cfg, root):
    c = _course()
    c["items"] = [{"class": i, "topic": "t", "notes": "", "deck": f"D_{i}"} for i in range(1, 42)]
    assert "items: debe tener entre 1 y 40 clases" in _errs(c, cfg, root)


@pytest.mark.parametrize("arg", ["A", "A.course.json", "decks/A.course.json", "decks\\A.course.json"])
def test_course_name(arg):
    assert course.course_name(arg) == "A"


def test_load_course_missing(tmp_root):
    with pytest.raises(EngineError, match=r"no existe el curso decks/X\.course\.json"):
        course.load_course("X")


def test_load_course_bad_json(tmp_root):
    paths.course_path("B").write_text("{nope", encoding="utf-8")
    with pytest.raises(EngineError, match="el curso no es JSON válido"):
        course.load_course("B")


def test_load_course_ok(tmp_root):
    paths.course_path("C").write_text(json.dumps(_course()), encoding="utf-8")
    assert course.load_course("C")["name"] == "C"


def _touch(p, t):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text("x", encoding="utf-8")
    os.utime(p, (t, t))


def _status_of(deck):
    c = {"items": [{"class": 1, "topic": "t", "notes": "", "deck": deck}]}
    return course.course_status(c)[0]["state"]


def test_status_states(tmp_root):
    assert _status_of("D") == "pendiente"
    _touch(paths.deck_path("D"), 1000)
    assert _status_of("D") == "plan"
    _touch(paths.output_dir("D") / "D.pptx", 1100)
    assert _status_of("D") == "preview"
    _touch(paths.output_dir("D") / "D.pdf", 900)  # plan más nuevo que el pdf
    assert _status_of("D") == "preview"
    _touch(paths.output_dir("D") / "D.pdf", 1200)
    assert _status_of("D") == "exportado"
    st = course.course_status({"items": [{"class": 1, "topic": "t", "notes": "", "deck": "D"}]})[0]
    assert st == {"class": 1, "topic": "t", "deck": "D", "state": "exportado"}


def test_next_item():
    s = [{"deck": "a", "state": "exportado"}, {"deck": "b", "state": "preview"}, {"deck": "c", "state": "pendiente"}]
    assert course.next_item(s)["deck"] == "b"
    assert course.next_item([{"deck": "a", "state": "exportado"}]) is None


def test_deck_name_hint_keeps_dots(cfg, root):
    c = _set(copy.deepcopy(_course()), ("items", 0, "deck"), "A.B")
    assert "items[0].deck: nombre no válido (usa A_B)" in _errs(c, cfg, root)
