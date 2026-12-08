import ctypes
import faulthandler
import json
from pathlib import Path

import pytest
from pptx import Presentation

from engine import office
from engine.build import build_deck

pytestmark = pytest.mark.office
FIX = Path(__file__).parent / "fixtures"
FR_PRIVATE = 0


@pytest.fixture
def fonts_loaded():
    # PowerPoint desconecta proxies COM al cerrar; faulthandler lo imprime aunque sea benigno
    faulthandler.disable()
    gdi = ctypes.windll.gdi32
    files = [str(p) for p in sorted((Path(__file__).resolve().parents[2] / "assets" / "fonts").glob("*.ttf"))]
    for f in files:
        gdi.AddFontResourceExW(f, FR_PRIVATE, 0)
    yield
    for f in files:
        gdi.RemoveFontResourceExW(f, FR_PRIVATE, 0)
    faulthandler.enable()


def test_office_roundtrip(tmp_root, cfg, fonts_loaded):
    deck = json.loads((FIX / "deck_full.json").read_text(encoding="utf-8"))
    (tmp_root / "decks" / f"{deck['name']}.deck.json").write_text(
        json.dumps(deck, ensure_ascii=False), encoding="utf-8")
    pptx = build_deck(deck["name"], config=cfg, images={})
    n = len(Presentation(str(pptx)).slides)

    pdf = pptx.with_suffix(".pdf")
    assert office.export_pdf(pptx, pdf) == n
    assert pdf.is_file() and not pdf.with_name(pdf.stem + ".tmp.pdf").exists()
    import pymupdf
    with pymupdf.open(pdf) as d:
        assert len(d) == n

    pngs = office.export_pngs(pptx, pptx.parent / "png")
    assert len(pngs) == n and all(p.is_file() for p in pngs)

    # la secuencia de clic sobrevive al viaje por PowerPoint
    counts = office.click_counts(pptx)
    slides = list(Presentation(str(pptx)).slides)

    def text(sl):
        return " ".join(sh.text_frame.text.lower() for sh in sl.shapes if sh.has_text_frame)

    ans = [i for i, sl in enumerate(slides) if "respuestas" in text(sl) or "answers" in text(sl)]
    assert ans, "no se encontró la diapositiva de respuestas"
    assert any(counts[i] > 0 for i in ans)


def test_docx_a_pdf(tmp_path):
    import json

    import pymupdf
    from engine.temario_docx import build_docx
    t = json.loads((FIX / "temario_min.json").read_text(encoding="utf-8"))
    docx = build_docx(t, tmp_path / "T.docx")
    pdf = tmp_path / "T.pdf"
    office.export_docx_pdf(docx, pdf)
    assert pdf.is_file() and not pdf.with_name("T.tmp.pdf").exists()
    with pymupdf.open(pdf) as d:
        assert len(d) >= 1
