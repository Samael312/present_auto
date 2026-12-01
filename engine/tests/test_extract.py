import json
from pathlib import Path

import pymupdf
import pytest
from pptx import Presentation
from pptx.util import Inches

from engine import paths
from engine.errors import EngineError
from engine.extract import extract


def _png_bytes(w=400, h=300) -> bytes:
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, w, h), False)
    pix.set_rect(pix.irect, (200, 50, 120))
    return pix.tobytes("png")


def _make_pdf(path: Path) -> Path:
    doc = pymupdf.open()
    p1 = doc.new_page(width=800, height=450)
    p1.insert_text((40, 80), "Big Title", fontsize=40)
    p1.insert_text((40, 160), "Body text of the slide", fontsize=14)
    p2 = doc.new_page(width=800, height=450)
    p2.insert_image(pymupdf.Rect(0, 0, 800, 450), stream=_png_bytes())
    p3 = doc.new_page(width=800, height=450)
    p3.insert_text((40, 80), "Break the ice", fontsize=16, fontname="helv")
    p3.insert_htmlbox(
        pymupdf.Rect(40, 100, 700, 140),
        "<b>Break the ice</b> - To make people feel relaxed",
        css="* {font-size: 16px;}",
    )
    p3.insert_text((40, 160), 'He said "piece of cake" today', fontsize=14, fontname="helv")
    doc.save(path)
    doc.close()
    return path


def test_extract_pdf_text_levels(tmp_root):
    pdf = _make_pdf(tmp_root / "t.pdf")
    data = extract(pdf)
    assert data["kind"] == "pdf"
    texts = data["pages"][0]["texts"]
    by = {t["text"]: t["level"] for t in texts}
    assert by["Big Title"] == 0
    assert by["Body text of the slide"] == 2
    assert data["size"] == [800, 450]
    saved = json.loads((paths.work_dir("t") / "content.json").read_text(encoding="utf-8"))
    assert saved == data


def test_extract_pdf_image_only(tmp_root):
    data = extract(_make_pdf(tmp_root / "t.pdf"))
    page = data["pages"][1]
    assert page["imageOnly"] is True
    assert page["images"]
    assert (paths.work_dir("t") / page["png"]).exists()
    assert (paths.work_dir("t") / page["images"][0]).exists()
    assert data["pages"][0]["imageOnly"] is False


def test_extract_key_terms(tmp_root):
    data = extract(_make_pdf(tmp_root / "t.pdf"))
    terms = data["keyTerms"]
    assert "Break the ice" in terms
    assert "piece of cake" in terms
    assert len([t for t in terms if t.lower() == "break the ice"]) == 1


def test_extract_pptx(tmp_root, monkeypatch):
    monkeypatch.setattr("engine.office.powerpoint_available", lambda: False)
    prs = Presentation()
    s = prs.slides.add_slide(prs.slide_layouts[1])
    s.shapes.title.text = "Mi titulo"
    tf = s.placeholders[1].text_frame
    tf.text = "punto uno"
    p = tf.add_paragraph()
    p.text = "sub punto"
    p.level = 1
    tbl = s.shapes.add_table(2, 2, Inches(1), Inches(4), Inches(4), Inches(1.5)).table
    for (r, c), v in {(0, 0): "a", (0, 1): "b", (1, 0): "c", (1, 1): "d"}.items():
        tbl.cell(r, c).text = v
    src = tmp_root / "demo.pptx"
    prs.save(src)
    data = extract(src)
    assert data["kind"] == "pptx"
    page = data["pages"][0]
    assert page["tables"][0] == [["a", "b"], ["c", "d"]]
    assert page["png"] is None
    sub = [t for t in page["texts"] if t["text"] == "sub punto"][0]
    assert sub["level"] >= 1
    assert [t for t in page["texts"] if t["text"] == "Mi titulo"][0]["level"] == 0
    assert "a" in data["keyTerms"]


def test_name_from_file(tmp_root):
    src = _make_pdf(tmp_root / "English Idioms.pdf")
    data = extract(Path(src))
    assert data["name"] == "English_Idioms"
    assert (tmp_root / "media" / "work" / "English_Idioms" / "content.json").exists()


def test_unsupported(tmp_root):
    f = tmp_root / "x.doc"
    f.write_bytes(b"x")
    with pytest.raises(EngineError, match=r"formato no soportado: \.doc \(usa \.pptx, \.pdf, \.md, \.txt o \.docx\)"):
        extract(f)
