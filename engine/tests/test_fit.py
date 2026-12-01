from engine.fit import fit_size, measure_lines


def test_measure_lines_wraps():
    text = " ".join(["palabra"] * 40)
    assert measure_lines(text, "DM Sans", 400, 24, 300) > 1
    assert measure_lines("Hi", "DM Sans", 400, 24, 300) == 1


def test_fit_size_shrinks():
    assert fit_size("Hola", "Poppins", 700, 600, 300, 40, 14) == 40
    long = " ".join(["palabra"] * 120)
    assert fit_size(long, "DM Sans", 400, 400, 100, 40, 14) is None
    mid = " ".join(["palabra"] * 30)
    s = fit_size(mid, "DM Sans", 400, 400, 150, 40, 14)
    assert s is not None and 14 <= s < 40


def test_fit_handles_special_chars():
    assert measure_lines("“It’s raining cats and dogs” 🐱🐶", "DM Sans", 400, 20, 200) >= 1
    assert measure_lines("a" * 80, "DM Sans", 400, 20, 100) > 1
    assert measure_lines("uno\ndos\ntres", "DM Sans", 400, 20, 500) == 3
    assert fit_size("a" * 80, "DM Sans", 400, 200, 200, 30, 10) is not None
