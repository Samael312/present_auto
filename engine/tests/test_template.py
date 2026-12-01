import re
import zipfile
from pathlib import Path

import pytest
from pptx import Presentation

from engine import template
from engine.build import build_deck
from engine.errors import BuildError
from engine.schema import validate_deck
from engine.tests.test_build import load_fix, write_deck


def make_template(path: Path, *, accent1="123456", major="Georgia", minor="Verdana",
                  potx=False, size=None) -> Path:
    """Plantilla de prueba: Presentation() por defecto con el tema modificado."""
    prs = Presentation()
    if size:
        prs.slide_width, prs.slide_height = size
    prs.slides.add_slide(prs.slide_layouts[1])  # open_template debe borrarla
    base = path.with_name(path.name + ".base")
    prs.save(str(base))
    with zipfile.ZipFile(base) as zin, zipfile.ZipFile(path, "w") as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename == "ppt/theme/theme1.xml":
                x = data.decode("utf-8")
                x = re.sub(r"(<a:accent1>).*?(</a:accent1>)",
                           rf'\1<a:srgbClr val="{accent1}"/>\2', x, flags=re.S)
                x = re.sub(r'(<a:majorFont>\s*<a:latin typeface=")[^"]*', rf"\g<1>{major}", x)
                x = re.sub(r'(<a:minorFont>\s*<a:latin typeface=")[^"]*', rf"\g<1>{minor}", x)
                data = x.encode("utf-8")
            if potx and item.filename == "[Content_Types].xml":
                data = data.decode("utf-8").replace(template._PPTX, template._POTX).encode("utf-8")
            zout.writestr(item, data)
    base.unlink()
    return path


def test_theme_from_template(tmp_path):
    t = template.theme_from_template(make_template(tmp_path / "t.pptx"))
    assert t.colors["primary"] == "#123456"
    assert t.display_font == "Georgia" and t.body_font == "Verdana"
    assert len(t.accents) == 6 and t.accents[0] == "#123456"
    assert t.colors["green"]  # el resto se deriva


def test_open_template_potx_sin_diapositivas(tmp_path):
    prs = template.open_template(make_template(tmp_path / "t.potx", potx=True))
    assert len(prs.slides) == 0
    assert template.blank_layout(prs).name == "Blank"


def test_build_homogeneizar(tmp_root, cfg):
    make_template(tmp_root / "mi.pptx")
    deck = load_fix("deck_min.json")
    deck.update(mode="homogeneizar", template="mi.pptx")
    name = write_deck(tmp_root, deck)
    out = build_deck(name, config=cfg, images={})
    prs = Presentation(str(out))
    assert len(prs.slides) == 3
    tpl_master = Presentation(str(tmp_root / "mi.pptx")).slide_master.part.partname
    for s in prs.slides:
        assert s.slide_layout.slide_master.part.partname == tpl_master
        assert not s._element.xpath("./p:cSld/p:bg")  # sin degradado de fondo
        fonts = {r.font.name for sh in s.shapes if sh.has_text_frame
                 for p in sh.text_frame.paragraphs for r in p.runs}
        assert fonts and fonts <= {"Georgia", "Verdana"}


def test_build_homogeneizar_adapta_tamano(tmp_root, cfg, capsys):
    make_template(tmp_root / "mi.pptx", size=(9144000, 6858000))
    deck = load_fix("deck_min.json")
    deck.update(mode="homogeneizar", template="mi.pptx")
    out = build_deck(write_deck(tmp_root, deck), config=cfg, images={})
    prs = Presentation(str(out))
    assert (prs.slide_width, prs.slide_height) == (12192000, 6858000)
    err = capsys.readouterr().err
    assert err.count("se adaptó a 16:9") == 1 and "10.00×7.50" in err


def test_build_homogeneizar_potx(tmp_root, cfg, capsys):
    make_template(tmp_root / "mi.potx", potx=True, size=(12192000, 6858000))
    deck = load_fix("deck_min.json")
    deck.update(mode="homogeneizar", template="mi.potx")
    out = build_deck(write_deck(tmp_root, deck), config=cfg, images={})
    prs = Presentation(str(out))
    assert len(prs.slides) == 3
    assert "adaptó" not in capsys.readouterr().err


def test_open_template_quita_secciones_y_partes(tmp_path):
    src = make_template(tmp_path / "t.pptx")
    ids = [s.slide_id for s in Presentation(str(src)).slides]
    sect = ("<p:ext xmlns:p=\"http://schemas.openxmlformats.org/presentationml/2006/main\" "
            "uri=\"{521415D9-36F7-43E2-AB2F-B90AF26B5E84}\">"
            "<p14:sectionLst xmlns:p14=\"http://schemas.microsoft.com/office/powerpoint/2010/main\">"
            "<p14:section name=\"S\" id=\"{11111111-1111-1111-1111-111111111111}\"><p14:sldIdLst>"
            + "".join(f'<p14:sldId id="{i}"/>' for i in ids) +
            "</p14:sldIdLst></p14:section></p14:sectionLst></p:ext>")
    withsec = tmp_path / "s.pptx"
    with zipfile.ZipFile(src) as zin, zipfile.ZipFile(withsec, "w") as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename == "ppt/presentation.xml":
                x = data.decode("utf-8")
                assert "<p:extLst>" not in x
                x = x.replace("</p:presentation>", f"<p:extLst>{sect}</p:extLst></p:presentation>")
                data = x.encode("utf-8")
            zout.writestr(item, data)
    assert b"sectionLst" in zipfile.ZipFile(withsec).read("ppt/presentation.xml")
    prs = template.open_template(withsec)
    out = tmp_path / "o.pptx"
    prs.save(str(out))
    z = zipfile.ZipFile(out)
    assert b"sectionLst" not in z.read("ppt/presentation.xml")
    assert not [n for n in z.namelist() if n.startswith("ppt/slides/slide")]


def test_homogeneizar_sin_plantilla(tmp_root, cfg):
    deck = load_fix("deck_min.json")
    deck.update(mode="homogeneizar", template=None)
    errs = validate_deck(deck, cfg, root=tmp_root)
    assert any("necesita una plantilla" in e for e in errs)
    deck["template"] = "no_existe.pptx"
    errs = validate_deck(deck, cfg, root=tmp_root)
    assert any("no existe la plantilla" in e for e in errs)


def test_plantilla_invalida(tmp_path):
    bad = tmp_path / "x.pptx"
    bad.write_text("nada")
    with pytest.raises(BuildError, match="no es un"):
        template.theme_from_template(bad)
