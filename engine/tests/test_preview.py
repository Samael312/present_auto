from PIL import Image

from engine.preview import contact_sheet


def test_contact_sheet(tmp_path):
    pngs = []
    for i in range(6):
        p = tmp_path / f"s{i}.png"
        Image.new("RGB", (1280, 720), (i * 40, 100, 200)).save(p)
        pngs.append(p)
    out = contact_sheet(pngs, tmp_path / "sheet.png", cols=4)
    with Image.open(out) as im:
        w, h = im.size
    assert out.is_file()
    cell_w, cell_h = 480, 270
    gap = 12
    assert w == 4 * cell_w + 5 * gap
    assert h == 2 * cell_h + 3 * gap
