"""Extracción de guiones .md/.txt a content.json."""
import json

import pytest

from engine import paths
from engine.errors import EngineError
from engine.extract import extract


def _write(root, name, text, encoding="utf-8"):
    p = root / name
    p.write_bytes(text.encode(encoding))
    return p


def _tl(page):
    return [(t["text"], t["level"], t["bold"]) for t in page["texts"]]


MD = """# Have got
Usamos **have got** para posesión.
- I have got a **kitchen**.
  - She has got a "big sofa".
## Vocabulary
| Word | Meaning |
|---|---|
| fridge | nevera |
"""


def test_md_sections_and_levels(tmp_root):
    data = extract(_write(tmp_root, "g.md", MD))
    assert data["kind"] == "script"
    assert data["size"] is None
    assert len(data["pages"]) == 2
    assert _tl(data["pages"][0]) == [
        ("Have got", 0, False),
        ("Usamos have got para posesión.", 1, False),
        ("I have got a kitchen.", 1, False),
        ('She has got a "big sofa".', 2, False),
    ]
    p2 = data["pages"][1]
    assert p2["tables"] == [[["Word", "Meaning"], ["fridge", "nevera"]]]
    assert p2["images"] == [] and p2["imageOnly"] is False and p2["png"] is None
    for t in ("have got", "kitchen", "big sofa", "fridge"):
        assert t in data["keyTerms"]
    assert "Word" not in data["keyTerms"]
    saved = json.loads((paths.work_dir("g") / "content.json").read_text(encoding="utf-8"))
    assert saved == data


def test_md_bold_line(tmp_root):
    data = extract(_write(tmp_root, "b.md", "# T\n**Present perfect**\n"))
    assert _tl(data["pages"][0])[1] == ("Present perfect", 1, True)


def test_md_numbered_and_star_bullets(tmp_root):
    data = extract(_write(tmp_root, "n.md", "# T\n1. one\n* two\n"))
    assert _tl(data["pages"][0])[1:] == [("one", 1, False), ("two", 1, False)]


def test_md_text_before_first_heading(tmp_root):
    data = extract(_write(tmp_root, "p.md", "intro line\n# Next\nbody\n"))
    assert len(data["pages"]) == 2
    assert _tl(data["pages"][0]) == [("intro line", 1, False)]
    assert data["pages"][1]["n"] == 2


def test_txt_sections_uppercase_and_colon(tmp_root):
    data = extract(_write(tmp_root, "s.txt", "INTRODUCCION\nhola\nEjemplos:\nI have got a cat.\n"))
    assert len(data["pages"]) == 2
    assert _tl(data["pages"][0])[0] == ("INTRODUCCION", 0, False)
    assert _tl(data["pages"][1])[0] == ("Ejemplos:", 0, False)


def test_txt_without_sections(tmp_root):
    data = extract(_write(tmp_root, "w.txt", "uno\ndos\ntres\n"))
    assert len(data["pages"]) == 1
    assert [t["level"] for t in data["pages"][0]["texts"]] == [1, 1, 1]


def test_txt_cp1252(tmp_root):
    data = extract(_write(tmp_root, "c.txt", "canción\n", encoding="cp1252"))
    assert data["pages"][0]["texts"][0]["text"] == "canción"


def test_crlf(tmp_root):
    data = extract(_write(tmp_root, "r.md", '# T\r\n- a **word**\r\n- "quoted thing"\r\n'))
    for p in data["pages"]:
        for t in p["texts"]:
            assert "\r" not in t["text"]
    assert all("\r" not in k for k in data["keyTerms"])
    assert "word" in data["keyTerms"]


def test_utf8_bom(tmp_root):
    data = extract(_write(tmp_root, "bom.md", "﻿# Title\nbody\n"))
    assert _tl(data["pages"][0])[0] == ("Title", 0, False)


def test_empty_script(tmp_root):
    with pytest.raises(EngineError, match="el guion está vacío"):
        extract(_write(tmp_root, "e.md", "  \n\n"))
    assert not paths.work_dir("e").with_name("e.tmp").exists()


def test_unsupported_ext(tmp_root):
    p = _write(tmp_root, "x.doc", "hola")
    with pytest.raises(EngineError, match=r"formato no soportado: \.doc \(usa \.pptx, \.pdf, \.md, \.txt o \.docx\)"):
        extract(p)


# ---- revisión final
@pytest.mark.parametrize("sep", ["|--|--|", "| :-- | :-- |", "|:-:|---:|"])
def test_short_table_separator(tmp_root, sep):
    data = extract(_write(tmp_root, "t.md", f"# T\n| Word | Meaning |\n{sep}\n| cat | gato |\n"))
    assert data["pages"][0]["tables"] == [[["Word", "Meaning"], ["cat", "gato"]]]
    assert data["keyTerms"] == ["cat"]


def test_utf16_script(tmp_root):
    p = tmp_root / "u.txt"
    p.write_bytes("VOCABULARIO\nkitchen\n".encode("utf-16"))
    data = extract(p)
    assert data["pages"][0]["texts"][0]["text"] == "VOCABULARIO"


def test_binary_garbage_rejected(tmp_root):
    p = tmp_root / "g.txt"
    p.write_bytes(b"a\x00b\x00c\x00")
    with pytest.raises(EngineError, match=r"no puedo leer el guion \(codificación\)"):
        extract(p)


def test_bold_labels_not_terms(tmp_root):
    data = extract(_write(tmp_root, "l.md", "## **Vocabulary**\n**Remember:** use the **past simple**\n"))
    assert data["keyTerms"] == ["past simple"]


# ---- menores de la revisión
def test_bold_two_runs_line_not_bold(tmp_root):
    data = extract(_write(tmp_root, "b2.md", "# T\n**cat** and **dog**\n"))
    t = data["pages"][0]["texts"][1]
    assert t["text"] == "cat and dog" and t["bold"] is False
    assert {"cat", "dog"} <= set(data["keyTerms"])


def test_levels_four_space_indent(tmp_root):
    data = extract(_write(tmp_root, "i.md", "# T\n- a\n    - b\n        - c\n"))
    assert [t["level"] for t in data["pages"][0]["texts"][1:]] == [1, 2, 3]


def test_heading_trailing_hashes(tmp_root):
    data = extract(_write(tmp_root, "h.md", "## Title ##\nbody\n"))
    assert data["pages"][0]["texts"][0]["text"] == "Title"


def test_escaped_pipe_in_table(tmp_root):
    data = extract(_write(tmp_root, "ep.md", "# T\n| a | b \| c |\n"))
    assert data["pages"][0]["tables"] == [[["a", "b | c"]]]


def test_table_without_header_keeps_first_row(tmp_root):
    data = extract(_write(tmp_root, "nh.md", "# T\n| cat | gato |\n| dog | perro |\n"))
    assert {"cat", "dog"} <= set(data["keyTerms"])


def test_txt_short_uppercase_not_heading(tmp_root):
    data = extract(_write(tmp_root, "s.txt", "I\nlike it\nTV\nwatch\n"))
    assert len(data["pages"]) == 1
