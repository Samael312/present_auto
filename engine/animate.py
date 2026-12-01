"""Animaciones de entrada al clic y transiciones (XML p:timing / p:transition en cada slide)."""
from lxml import etree
from pptx.oxml.ns import qn

_P = "http://schemas.openxmlformats.org/presentationml/2006/main"
_MC = "http://schemas.openxmlformats.org/markup-compatibility/2006"
EFFECTS = ("fade", "appear")
TRANSITIONS = ("fade", "morph", "none")

_FADE = f'<p:transition xmlns:p="{_P}" spd="med"><p:fade/></p:transition>'
_MORPH = (
    f'<mc:AlternateContent xmlns:mc="{_MC}" xmlns:p="{_P}">'
    '<mc:Choice xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main" '
    'Requires="p159">'
    '<p:transition spd="slow" '
    'xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" p14:dur="1500">'
    '<p159:morph option="byObject"/></p:transition>'
    '</mc:Choice>'
    '<mc:Fallback><p:transition spd="slow"><p:fade/></p:transition></mc:Fallback>'
    '</mc:AlternateContent>'
)


def _sub(parent, tag: str, **attrs):
    return etree.SubElement(parent, qn(tag), {k: str(v) for k, v in attrs.items()})


def _cond(parent, delay="0"):
    _sub(_sub(parent, "p:stCondLst"), "p:cond", delay=delay)


def _target(cbhvr, spid: int) -> None:
    _sub(_sub(cbhvr, "p:tgtEl"), "p:spTgt", spid=spid)


def _insert_before(sld, el, follow: tuple[str, ...]) -> None:
    """Inserta `el` antes del primer hijo cuyo tag esté en `follow`; si no hay, al final."""
    for child in sld:
        if child.tag in follow:
            child.addprevious(el)
            return
    sld.append(el)


def add_click_sequence(slide, shapes: list, effect: str = "fade") -> None:
    """Un clic por forma (en orden): entrada `fade` o `appear`. Máximo una secuencia por slide."""
    if effect not in EFFECTS:
        raise ValueError(f"efecto desconocido '{effect}' (válidos: {', '.join(EFFECTS)})")
    sld = slide._element
    if sld.find(qn("p:timing")) is not None:
        raise ValueError("la diapositiva ya tiene una secuencia de animación")
    if not shapes:
        return

    ids = iter(range(1, 10 ** 6))
    timing = etree.Element(qn("p:timing"))
    root = _sub(_sub(_sub(timing, "p:tnLst"), "p:par"), "p:cTn", id=next(ids), dur="indefinite",
                restart="never", nodeType="tmRoot")
    seq = _sub(_sub(root, "p:childTnLst"), "p:seq", concurrent="1", nextAc="seek")
    main = _sub(seq, "p:cTn", id=next(ids), dur="indefinite", nodeType="mainSeq")
    lst = _sub(main, "p:childTnLst")
    for sh in shapes:
        spid = sh.shape_id
        click = _sub(_sub(lst, "p:par"), "p:cTn", id=next(ids), fill="hold")
        _cond(click, "indefinite")
        step = _sub(_sub(_sub(click, "p:childTnLst"), "p:par"), "p:cTn", id=next(ids),
                    fill="hold")
        _cond(step)
        eff = _sub(_sub(_sub(step, "p:childTnLst"), "p:par"), "p:cTn", id=next(ids),
                   presetID="10" if effect == "fade" else "1", presetClass="entr",
                   presetSubtype="0", fill="hold", grpId="0", nodeType="clickEffect")
        _cond(eff)
        behaviours = _sub(eff, "p:childTnLst")
        cb = _sub(_sub(behaviours, "p:set"), "p:cBhvr")
        _cond(_sub(cb, "p:cTn", id=next(ids), dur="1", fill="hold"))
        _target(cb, spid)
        _sub(_sub(cb, "p:attrNameLst"), "p:attrName").text = "style.visibility"
        _sub(_sub(cb.getparent(), "p:to"), "p:strVal", val="visible")
        if effect == "fade":
            cb = _sub(_sub(behaviours, "p:animEffect", transition="in", filter="fade"),
                      "p:cBhvr")
            _sub(cb, "p:cTn", id=next(ids), dur="500")
            _target(cb, spid)
    for lst_tag, evt in (("p:prevCondLst", "onPrev"), ("p:nextCondLst", "onNext")):
        cond = _sub(_sub(seq, lst_tag), "p:cond", evt=evt, delay="0")
        _sub(_sub(cond, "p:tgtEl"), "p:sldTgt")
    # como PowerPoint: bldP para las formas con texto (p:sp); grupos e imágenes no llevan
    text_shapes = [sh for sh in shapes if sh._element.tag == qn("p:sp")]
    if text_shapes:
        bld = _sub(timing, "p:bldLst")
        for sh in text_shapes:
            _sub(bld, "p:bldP", spid=sh.shape_id, grpId="0", animBg="1")
    _insert_before(sld, timing, (qn("p:extLst"),))


def _remove_transition(sld) -> None:
    for el in sld.findall(qn("p:transition")):
        sld.remove(el)
    for ac in sld.findall(f"{{{_MC}}}AlternateContent"):
        if ac.find(f".//{qn('p:transition')}") is not None:
            sld.remove(ac)


def set_transition(slide, kind: str) -> None:
    """Transición de entrada de la diapositiva: `fade`, `morph` (con respaldo fade) o `none`."""
    if kind not in TRANSITIONS:
        raise ValueError(f"transición desconocida '{kind}' (válidas: {', '.join(TRANSITIONS)})")
    sld = slide._element
    _remove_transition(sld)
    if kind == "none":
        return
    el = etree.fromstring(_FADE if kind == "fade" else _MORPH)
    _insert_before(sld, el, (qn("p:timing"), qn("p:extLst")))
