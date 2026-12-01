from engine.theme import Theme, font_file


def test_platform_colors():
    t = Theme.platform()
    assert t.colors["primary"] == "#E91E8C"
    assert t.colors["ink"] == "#1a1a2e"
    assert t.display_font == "Poppins" and t.body_font == "DM Sans"
    assert t.accents == [t.colors[k] for k in ("primary", "purple", "blue", "green", "amber")]


def test_font_file_nearest_weight():
    assert font_file("Poppins", 600).name == "Poppins-SemiBold.ttf"
    assert font_file("Poppins", 700).name == "Poppins-Bold.ttf"
    assert font_file("Poppins", 400).name == "Poppins-SemiBold.ttf"
    assert font_file("DM Sans", 400).name == "DMSans-Regular.ttf"
    assert font_file("DM Sans", 700).name == "DMSans-SemiBold.ttf"
    assert font_file("DM Sans", 500).exists()
