import pytest
from lxml import etree
from pptx import Presentation
from pptx.util import Inches

from engine import animate

NS = {
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
    "mc": "http://schemas.openxmlformats.org/markup-compatibility/2006",
    "p159": "http://schemas.microsoft.com/office/powerpoint/2015/09/main",
}


def xp(el, path: str):
    return etree._Element.xpath(el, path, namespaces=NS)


def new_slide():
    prs = Presentation()
    prs.slide_width, prs.slide_height = 12192000, 6858000
    return prs.slides.add_slide(prs.slide_layouts[6])


def boxes(slide, n):
    return [slide.shapes.add_textbox(Inches(1), Inches(1 + j * 0.5), Inches(3), Inches(0.4))
            for j in range(n)]


def child_names(slide) -> list[str]:
    return [etree.QName(el).localname for el in slide._element]


def main_seq_pars(slide):
    return xp(slide._element, 
        "./p:timing/p:tnLst/p:par/p:cTn[@nodeType='tmRoot']/p:childTnLst/p:seq"
        "/p:cTn[@nodeType='mainSeq']/p:childTnLst/p:par")


def test_click_sequence_fade():
    slide = new_slide()
    shapes = boxes(slide, 3)
    animate.add_click_sequence(slide, shapes)
    pars = main_seq_pars(slide)
    assert len(pars) == 3
    for par, sh in zip(pars, shapes):
        assert xp(par, "./p:cTn/p:stCondLst/p:cond/@delay") == ["indefinite"]
        eff = xp(par, ".//p:cTn[@nodeType='clickEffect']")
        assert len(eff) == 1
        assert eff[0].get("presetID") == "10" and eff[0].get("presetClass") == "entr"
        assert xp(par, ".//p:set//p:attrName/text()") == ["style.visibility"]
        assert xp(par, ".//p:animEffect/@filter") == ["fade"]
        spids = set(xp(par, ".//p:spTgt/@spid"))
        assert spids == {str(sh.shape_id)}
    ids = [int(i) for i in xp(slide._element, "./p:timing//p:cTn/@id")]
    assert ids == list(range(1, len(ids) + 1))
    seq = xp(slide._element, "./p:timing//p:seq")[0]
    assert xp(seq, "./p:prevCondLst/p:cond/@evt") == ["onPrev"]
    assert xp(seq, "./p:nextCondLst/p:cond/@evt") == ["onNext"]
    assert xp(seq, "./p:nextCondLst/p:cond/p:tgtEl/p:sldTgt")


def test_click_sequence_appear():
    slide = new_slide()
    animate.add_click_sequence(slide, boxes(slide, 2), effect="appear")
    effs = xp(slide._element, ".//p:cTn[@nodeType='clickEffect']")
    assert [e.get("presetID") for e in effs] == ["1", "1"]
    assert not xp(slide._element, ".//p:animEffect")


def test_click_sequence_bad_effect():
    slide = new_slide()
    with pytest.raises(ValueError):
        animate.add_click_sequence(slide, boxes(slide, 1), effect="spin")


def test_one_sequence_per_slide():
    slide = new_slide()
    shapes = boxes(slide, 2)
    animate.add_click_sequence(slide, shapes[:1])
    with pytest.raises(ValueError):
        animate.add_click_sequence(slide, shapes[1:])


def test_empty_sequence_is_noop():
    slide = new_slide()
    animate.add_click_sequence(slide, [])
    assert "timing" not in child_names(slide)


def test_transition_xml():
    slide = new_slide()
    animate.add_click_sequence(slide, boxes(slide, 1))
    animate.set_transition(slide, "fade")
    names = child_names(slide)
    assert names.index("clrMapOvr") < names.index("transition") < names.index("timing")
    tr = xp(slide._element, "./p:transition")[0]
    assert xp(tr, "./p:fade")


def test_transition_morph():
    slide = new_slide()
    animate.add_click_sequence(slide, boxes(slide, 1))
    animate.set_transition(slide, "morph")
    names = child_names(slide)
    assert names.index("clrMapOvr") < names.index("AlternateContent") < names.index("timing")
    ac = xp(slide._element, "./mc:AlternateContent")[0]
    choice = xp(ac, "./mc:Choice")[0]
    assert choice.get("Requires") == "p159"
    assert xp(choice, "./p:transition/p159:morph/@option") == ["byObject"]
    assert xp(ac, "./mc:Fallback/p:transition/p:fade")


def test_transition_before_existing_extlst_and_replaced():
    slide = new_slide()
    etree.SubElement(slide._element, f"{{{NS['p']}}}extLst")
    animate.set_transition(slide, "morph")
    animate.set_transition(slide, "fade")
    names = child_names(slide)
    assert names.count("transition") == 1 and "AlternateContent" not in names
    assert names.index("transition") < names.index("extLst")
    animate.set_transition(slide, "none")
    assert "transition" not in child_names(slide)


def test_transition_bad_kind():
    with pytest.raises(ValueError):
        animate.set_transition(new_slide(), "zoom")


def test_build_list_and_group_ids():
    slide = new_slide()
    shapes = boxes(slide, 2)
    grp = slide.shapes.add_group_shape()
    grp.shapes.add_textbox(Inches(5), Inches(1), Inches(2), Inches(0.5))
    animate.add_click_sequence(slide, shapes + [grp])
    effs = xp(slide._element, ".//p:cTn[@nodeType='clickEffect']")
    assert [e.get("grpId") for e in effs] == ["0", "0", "0"]
    timing = xp(slide._element, "./p:timing")[0]
    assert [etree.QName(c).localname for c in timing] == ["tnLst", "bldLst"]
    bld = xp(timing, "./p:bldLst/p:bldP")
    # bldP solo para formas con texto (p:sp); los grupos no llevan bldP
    assert [(b.get("spid"), b.get("grpId"), b.get("animBg")) for b in bld] == [
        (str(sh.shape_id), "0", "1") for sh in shapes]
