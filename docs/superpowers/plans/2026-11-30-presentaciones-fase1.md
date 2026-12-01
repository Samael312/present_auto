# Presentaciones Fase 1 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Motor Python que convierte un plan `decks/<N>.deck.json` en `.pptx` editable con animaciones + `.pdf`, y skills de Claude Code para mejorar presentaciones `.pptx`/`.pdf` existentes.

**Architecture:** La IA (skills) escribe `deck.json`; `engine/` lo valida, resuelve imágenes, construye el PPTX con python-pptx (layouts nativos + XML de animaciones), y PowerPoint por COM exporta PDF y PNG de preview. `extract.py` convierte entradas existentes en `content.json` + PNG por página para que la skill las lea.

**Tech Stack:** Python 3.13 (`.venv`), python-pptx, lxml, PyMuPDF, Pillow, pywin32, openai, requests, python-dotenv, pytest.

**Spec:** `docs/superpowers/specs/2026-11-30-presentaciones-fase1-design.md`

## Global Constraints

- **Nunca `git commit`/`merge`/`push`** (regla del usuario). El paso final de cada tarea es: dejar archivos listos sin `git add`, listar archivos cambiados y proponer mensaje de commit (terminado en `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`).
- Todo mensaje al usuario (errores, avisos, CLI) en **español**; código e identificadores en inglés.
- Lienzo 16:9: 13.333 × 7.5 in (`12192000 × 6858000` EMU).
- Colores: primary `#E91E8C`, light `#F06DB3`, dark `#C0166F`, rose `#FB7185`, ink `#1a1a2e`, muted `#6B7280`, subtle `#9CA3AF`, surface `#FFFFFF`, soft `#F8F9FA`, surfaceMuted `#F1F3F5`, pink50 `#FDF2F8`, pink100 `#FCE7F3`, green `#22C55E`, purple `#9333EA`, blue `#3B82F6`, amber `#F59E0B`; fondo suave `#FFF5FA → #FDF2F8 → #F5F3FF`.
- Fuentes: Poppins 600–800 (títulos), DM Sans 400–600 (texto).
- Todo contenido es forma/texto nativo de PowerPoint (nada de texto dentro de imágenes).
- `maxSlides` por defecto 20 (rango 1–40), `maxImages` 8 (0–30); primera diapositiva `cover`, última `closing`.
- Idioma: A1–B1 `es` (explica en español, ejemplos en inglés), B2–C2 `en`.
- Animaciones: ≤ 1 secuencia de clic por diapositiva; transición `fade`; `morph` solo en `cover` y `section`.
- Salidas se escriben a `.tmp` y se renombran solo al terminar bien; la salida anterior queda intacta si falla.
- `OPENAI_API_KEY` nunca se imprime ni se escribe en logs.
- Ejecutar tests con `.venv\Scripts\python -m pytest engine/tests -q` (marca `office` excluida por defecto).

## Review Focus

1. Nombres de entrada con espacios/acentos (`English Idioms.pdf`) → nombre seguro `English_Idioms` en todas las rutas (test en Task 1).
2. Archivo de salida abierto en PowerPoint (bloqueado) → error en español "cierra NOMBRE.pptx en PowerPoint", la salida anterior intacta (test en Task 8).
3. Texto con comillas tipográficas, emojis o palabras larguísimas → `fit` no revienta; emoji medido con fuente de reserva (test en Task 2).
4. Sin `OPENAI_API_KEY` y sin red → build termina con tarjetas sin imagen y un aviso, no falla (test en Task 7).
5. `deck.json` con JSON inválido → error en español con línea y columna, no traceback (test en Task 3).

---

### Task 1: Entorno, rutas y configuración

**Files:**
- Create: `engine/paths.py`, `engine/config.py`, `engine/errors.py`, `engine/__main__.py` (stub que llama `cli.main`), `engine/cli.py` (solo `verify` mínimo por ahora: imprime `OK` de config), `pytest.ini`, `engine/tests/__init__.py`, `engine/tests/conftest.py`
- Test: `engine/tests/test_config.py`, `engine/tests/test_paths.py`
- Modify: `engine/requirements.txt` (fijar versiones instaladas con `pip freeze` de esas libs)

**Interfaces:**
- Produces:
  - `engine.errors.EngineError(Exception)` — mensaje en español; subclases `ConfigError`, `DeckError`, `BuildError`, `OfficeUnavailable`, `OfficeError`.
  - `engine.paths`: `ROOT: Path`, `safe_name(s: str) -> str`, `deck_path(name) -> Path` (`decks/<name>.deck.json`), `output_dir(name) -> Path` (`media/output/<name>/`), `work_dir(name) -> Path` (`media/work/<name>/`), `IMAGE_CACHE: Path` (`media/cache/images`), `FONTS_DIR: Path` (`assets/fonts`). Ninguna función crea carpetas salvo `ensure_dir(p) -> Path`.
  - `engine.config.Config` (dataclass frozen): `teacher: str, max_slides: int, max_images: int, language: dict[str, list[str]], images: ImagesConfig(provider, fallback, model, style), animations: AnimConfig(max_sequences_per_slide, transition, section_transition), answers: str`; `Config.language_for(level: str) -> "es"|"en"`.
  - `engine.config.load_config(path: Path | None = None) -> Config` (por defecto `ROOT/deck.config.json`).
  - `conftest.py`: fixture `cfg` (Config por defecto en memoria) y `tmp_root` (copia mínima de estructura en `tmp_path`).

- [ ] **Step 1: Crear entorno**
  Run: `py -3.13 -m venv .venv` y `.venv\Scripts\python -m pip install -r engine/requirements.txt`
  Expected: instala sin errores; `.venv\Scripts\python -c "import pptx, pymupdf, PIL, win32com.client, openai"` no imprime nada.

- [ ] **Step 2: Tests que fallan**
  - `test_safe_name`: `safe_name("English Idioms.pdf") == "English_Idioms"`; `safe_name("Clase 3: Pasado ñandú") == "Clase_3_Pasado_nandu"`; resultado cumple `^[A-Za-z0-9_-]{1,120}$`; `safe_name("") ` lanza `EngineError`.
  - `test_load_default_config`: carga `deck.config.json` real → `max_slides == 20`, `teacher == "Maria Farias"`, `language_for("B1") == "es"`, `language_for("C1") == "en"`.
  - `test_config_errors`: `maxSlides: 0`, `maxSlides: 41`, `maxImages: -1`, nivel repetido en `es` y `en`, JSON inválido → `ConfigError` cuyo mensaje contiene el campo (`"maxSlides"`) y está en español.
  - `test_language_for_unknown_level`: `language_for("Z9")` lanza `ConfigError`.

- [ ] **Step 3: Run** `.venv\Scripts\python -m pytest engine/tests -q` → FAIL (módulos no existen).
- [ ] **Step 4: Implementar** `paths.py`, `errors.py`, `config.py` según Interfaces (`safe_name`: quitar extensión, `unicodedata` NFKD sin diacríticos, no alfanumérico → `_`, colapsar `_`, recortar a 120). `pytest.ini`: `testpaths = engine/tests`, `markers = office: requiere PowerPoint`, `addopts = -m "not office"`.
- [ ] **Step 5: Run** tests → PASS.
- [ ] **Step 6: Dejar listo y proponer commit** `chore: entorno Python, rutas y configuración del motor`.

---

### Task 2: Tema, fuentes y ajuste de texto

**Files:**
- Create: `engine/theme.py`, `engine/fit.py`, `assets/fonts/*.ttf` (+ `assets/fonts/OFL.txt`)
- Test: `engine/tests/test_theme.py`, `engine/tests/test_fit.py`

**Interfaces:**
- Consumes: `paths.FONTS_DIR`.
- Produces:
  - `engine.theme.Theme` (dataclass): `colors: dict[str, str]` (claves de Global Constraints: `primary, light, dark, rose, ink, muted, subtle, surface, soft, surfaceMuted, pink50, pink100, green, purple, blue, amber`), `display_font: str` ("Poppins"), `body_font: str` ("DM Sans"), `bg_gradient: tuple[str, str, str]`, `accents: list[str]` (orden para rotar en tarjetas: primary, purple, blue, green, amber).
  - `Theme.platform() -> Theme`.
  - `engine.theme.font_file(family: str, weight: int) -> Path` (peso más cercano disponible).
  - `engine.fit.measure_lines(text: str, family: str, weight: int, size_pt: float, width_pt: float) -> int`
  - `engine.fit.fit_size(text: str, family: str, weight: int, box_w_pt: float, box_h_pt: float, max_pt: float, min_pt: float, line_spacing: float = 1.2) -> float | None` — mayor tamaño (pasos de 1 pt) que cabe; `None` si ni `min_pt` cabe.

- [ ] **Step 1: Fuentes.** Descargar TTF estáticos: Poppins SemiBold/Bold/ExtraBold (`https://github.com/google/fonts/raw/main/ofl/poppins/Poppins-SemiBold.ttf`, `-Bold`, `-ExtraBold`) y DM Sans Regular/Medium/SemiBold estáticos (repositorio `googlefonts/dm-fonts`; si no hay estáticos, el variable `ofl/dmsans/DMSans[opsz,wght].ttf` se usa solo para medir). Copiar `OFL.txt`. Comprobar: `PIL.ImageFont.truetype(f, 20)` abre cada archivo.
- [ ] **Step 2: Tests que fallan**
  - `test_platform_colors`: `Theme.platform().colors["primary"] == "#E91E8C"` y `["ink"] == "#1a1a2e"`.
  - `test_measure_lines_wraps`: texto de 40 palabras a 24 pt en 300 pt de ancho → > 1 línea; `"Hi"` → 1.
  - `test_fit_size_shrinks`: texto corto en caja grande → `max_pt`; texto de 120 palabras en caja 400×100 pt con `min_pt=14` → `None`; caso intermedio devuelve valor entre min y max.
  - `test_fit_handles_special_chars` (Review Focus 3): `"“It’s raining cats and dogs” 🐱🐶"` y una palabra de 80 letras sin espacios → no lanza; la palabra larga se parte por carácter al medir.
- [ ] **Step 3: Run** → FAIL.
- [ ] **Step 4: Implementar.** Medición con `ImageFont.getlength`; envoltura greedy por palabras; palabra más ancha que la caja se parte por caracteres; caracteres sin glifo (emoji) se miden como `size_pt` de ancho cada uno. Respetar `\n`. 1 pt = 1 px a efectos de medida.
- [ ] **Step 5: Run** → PASS.
- [ ] **Step 6: Dejar listo y proponer commit** `feat: tema de la plataforma, fuentes y medición de texto`.

---

### Task 3: Esquema y validador de `deck.json`

**Files:**
- Create: `engine/schema.py`, `engine/tests/fixtures/deck_min.json` (cover + text + closing), `engine/tests/fixtures/deck_full.json` (un ejemplo de cada layout y cada `exercise.kind`)
- Test: `engine/tests/test_schema.py`

**Interfaces:**
- Consumes: `Config`, `paths.deck_path`, `DeckError`.
- Produces:
  - `engine.schema.LAYOUT_RULES: dict[str, dict]` — por layout: campos obligatorios y límites. Layouts: `cover, section, text, vocab, grammar, table, examples, exercise, quiz, answers, closing, credits`. (`text` = título + viñetas + imagen opcional; añadido para diapositivas explicativas como "What are idioms?". `credits` lo añade el build, no la IA.)
  - Límites: `text.bullets` 1–6 (≤ 20 palabras c/u); `vocab.items` 2–6; `grammar.notes` 0–4, `formula` 1–5 bloques; `table.header` 2–4 cols, `rows` 1–12; `examples.items` 1–6; `exercise.items` 1–6 (`match.pairs` 2–8, `speak.prompts` 1–4); `quiz.options` 2–4; `answers.refs` ≥ 1.
  - Formas de `exercise` por `kind`: `gap`/`translate`: `items[{q, a}]`; `choice`: `items[{q, options[2–4], a:int}]`; `match`: `pairs[{left, right}]`; `order`: `items[{words[]}]` (orden correcto; la respuesta es la unión); `truefalse`: `items[{q, a:bool}]`; `speak`: `prompts[str]`. `quiz`: `{id, question, options, a:int, emoji?: str}`.
  - `engine.schema.load_deck(name: str) -> dict` — `DeckError` en español si falta el archivo o el JSON es inválido (con línea y columna).
  - `engine.schema.validate_deck(deck: dict, config: Config, *, root: Path, source_terms: list[str] | None = None) -> list[str]` — lista de errores `"<ruta>: <mensaje>"` (vacía = OK).
  - `engine.schema.slide_text(slide: dict) -> str` — todo el texto visible de una diapositiva (para comprobar keyTerms).

- [ ] **Step 1: Tests que fallan**
  - `test_valid_fixtures`: `deck_min` y `deck_full` → `[]`.
  - `test_first_last`: sin `cover` al inicio → error `"slides[0]: la primera diapositiva debe ser cover"`; idem `closing` al final.
  - `test_max_slides`: 21 diapositivas con config por defecto → error que menciona `20`.
  - `test_unknown_layout` y `test_missing_field`: `slides[3].items[2].a: falta la respuesta`.
  - `test_limits`: `vocab` con 7 ítems → error con `vocab` y `6`.
  - `test_answers_refs`: ref a id inexistente → error; ejercicio (no `speak`) sin aparecer en ningún `answers` → error.
  - `test_images`: más de `maxImages` imágenes → error; `image.file` inexistente → error.
  - `test_level_language`: `level: "C1"` con `language: "es"` → error; `level` fuera de A1–C2 → error.
  - `test_key_terms`: `source_terms=["break the ice"]` y deck sin ese término en `keyTerms` → error `"keyTerms: falta 'break the ice' del original"`; término en `keyTerms` pero ausente en todo `slide_text` → error. Comparación sin mayúsculas y normalizando comillas/apóstrofos.
  - `test_invalid_json` (Review Focus 5): archivo con coma colgante → `DeckError` con `"línea"` y `"columna"`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implementar** validador a mano (sin dependencias de jsonschema), recorriendo `LAYOUT_RULES`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Dejar listo y proponer commit** `feat: validador de deck.json con mensajes en español`.

---

### Task 4: Extracción de `.pdf` y `.pptx`

**Files:**
- Create: `engine/extract.py`
- Test: `engine/tests/test_extract.py` (los PDF/PPTX de prueba se generan dentro del test con PyMuPDF y python-pptx)

**Interfaces:**
- Consumes: `paths.work_dir`, `paths.safe_name`, `EngineError`. (PNG de `.pptx` usa `office.export_pngs` de Task 8 si está disponible; hasta entonces el campo `png` queda `null` y `extract` lo avisa.)
- Produces:
  - `engine.extract.extract(src: Path, name: str | None = None) -> dict` — escribe `media/work/<name>/content.json`, `page_NN.png` (PDF: PyMuPDF a 110 dpi) e imágenes `img_NN_k.png`; devuelve el dict.
  - Forma de `content.json`: `{"source": str, "kind": "pdf"|"pptx", "name": str, "size": [w, h], "pages": [{"n": int, "texts": [{"text": str, "size": float, "bold": bool, "level": int}], "tables": [[[str]]], "images": [str], "imageOnly": bool, "png": str|null}], "keyTerms": [str]}`.
  - `level`: 0 = título (tamaño máximo de la página), 1 = subtítulo, 2 = cuerpo (por rangos de tamaño relativos).
  - `imageOnly`: < 20 caracteres de texto y al menos una imagen que cubra ≥ 25 % de la página.
  - `keyTerms`: fragmentos en negrita de 2–60 caracteres antes de `-`/`:` + celdas de la primera columna de tablas + texto entre comillas de ≤ 8 palabras; sin duplicados (case-insensitive), en orden de aparición.

- [ ] **Step 1: Tests que fallan**
  - `test_extract_pdf_text_levels`: PDF con título 40 pt y cuerpo 14 pt → `level` 0 y 2.
  - `test_extract_pdf_image_only`: página con solo una imagen grande → `imageOnly: true`, `png` existe.
  - `test_extract_key_terms`: línea con `Break the ice` en negrita seguida de `- To make...` → `"Break the ice"` en `keyTerms`.
  - `test_extract_pptx`: PPTX con título, viñetas con `level` 1 y una tabla 2×2 → `tables[0] == [["a","b"],["c","d"]]`, viñeta con `level` ≥ 1, `kind == "pptx"`.
  - `test_name_from_file` (Review Focus 1): `extract(Path("…/English Idioms.pdf"))` → `name == "English_Idioms"` y carpeta `media/work/English_Idioms/` (usar `tmp_root`).
  - `test_unsupported`: `.docx` → `EngineError("formato no soportado: .docx (usa .pptx o .pdf)")`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implementar.** PDF: `page.get_text("dict")` (flag negrita `span["flags"] & 16`), `page.get_images` + `extract_image`, `find_tables()`. PPTX: recorrer shapes (`has_text_frame`, `paragraph.level`, `has_table`, `shape_type == PICTURE`).
- [ ] **Step 4: Run** → PASS. Además: `.venv\Scripts\python -m engine extract "media/input/English Idioms.pdf"` (cuando Task 8 tenga el CLI; aquí vale `python -c`) → 10 páginas, páginas 6, 8, 10 `imageOnly: true`, `keyTerms` contiene los 7 idioms de la página 5.
- [ ] **Step 5: Dejar listo y proponer commit** `feat: extracción de pdf y pptx a content.json`.

---

### Task 5: Build — base y layouts de estructura y teoría

**Files:**
- Create: `engine/build.py`, `engine/layouts/__init__.py`, `engine/layouts/common.py`, `engine/layouts/cover.py`, `section.py`, `text.py`, `vocab.py`, `grammar.py`, `table.py`, `examples.py`, `closing.py`, `credits.py`
- Test: `engine/tests/test_build.py`, `engine/tests/test_layouts_theory.py`

**Interfaces:**
- Consumes: `Theme`, `fit.fit_size`, `Config`, `schema.load_deck/validate_deck`, `paths.output_dir`, `BuildError`.
- Produces:
  - `engine.layouts.common.BuildContext` (dataclass): `theme: Theme, config: Config, meta: dict, language: str, images: dict[int, ImageResult]` (por índice de diapositiva+ítem; clave `(slide_idx, item_idx)`), `exercises: dict[str, dict]` (por `id`, para `answers`).
  - `engine.layouts.common.LayoutResult` (dataclass): `click_shapes: list` (formas que aparecen al clic, en orden; vacía = sin animación).
  - Helpers en `common.py`: `add_background(slide, ctx)`, `add_title(slide, text, ctx) -> Shape`, `add_textbox(slide, text, x, y, w, h, *, family, weight, max_pt, min_pt, color, align="left") -> Shape` (usa `fit_size`; si `None` → `BuildError("diapositiva {n}: el texto no cabe en '{campo}'; parte la diapositiva en dos")`), `add_card(slide, x, y, w, h, fill, radius=True) -> Shape`, `add_chip(slide, text, x, y, color) -> Shape`, `add_picture_or_placeholder(slide, img: ImageResult|None, x, y, w, h, label: str, ctx) -> Shape` (sin imagen: tarjeta de color con la inicial).
  - Cada layout: `render(slide, data: dict, ctx: BuildContext, idx: int) -> LayoutResult`. Registro `engine.layouts.REGISTRY: dict[str, Callable]`.
  - `engine.build.build_deck(name: str, *, config: Config | None = None, theme: Theme | None = None, images: dict | None = None) -> Path` — carga y valida (errores → `BuildError` con la lista), construye en `media/output/<name>/<name>.tmp.pptx`, renombra a `<name>.pptx`, devuelve la ruta. Usa el layout en blanco del `Presentation()` por defecto con tamaño 16:9. Si se pasa `images`, no llama a `images.py` (para tests).
  - `cover` muestra: `meta.topic` (título), `Clase {class}`, `module` solo si existe, chip MCER con `level`, `teacher` (de config si `meta.teacher` falta).
  - `vocab`/`examples`: `click_shapes` = una tarjeta por ítem. `examples` muestra `es` solo si `ctx.language == "es"`.

- [ ] **Step 1: Tests que fallan**
  - `test_build_min`: `deck_min` → archivo existe, 3 diapositivas, ancho `12192000`, alto `6858000`.
  - `test_cover_fields`: portada contiene topic, `"Clase 3"`, `"A2"`, `"Maria Farias"`; sin `module` → ningún texto `"Módulo"`.
  - `test_layouts_native_text`: por cada layout de esta tarea, todo texto de los datos aparece en `shape.text_frame.text` de alguna forma; ninguna `PICTURE` contiene texto de datos (solo imágenes de `image`).
  - `test_examples_language`: `language: "en"` → la traducción `es` no aparece.
  - `test_overflow_error`: `text` con viñeta de 400 palabras → `BuildError` con `"parte la diapositiva"` y el número de diapositiva.
  - `test_build_keeps_previous_on_error`: existe `X.pptx` previo; build con error → `X.pptx` igual (mtime y bytes) y no queda `X.tmp.pptx`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implementar** `common.py`, los layouts y `build.py`. Geometría: márgenes 0.6 in; título 32–44 pt Poppins 700 ink; cuerpo 16–24 pt DM Sans; tarjetas con colores de `theme.accents` rotando; fondo con `bg_gradient`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Dejar listo y proponer commit** `feat: build de pptx con layouts de estructura y teoría`.

---

### Task 6: Layouts de ejercicios, quiz y respuestas + animaciones

**Files:**
- Create: `engine/layouts/exercise.py`, `engine/layouts/quiz.py`, `engine/layouts/answers.py`, `engine/animate.py`
- Modify: `engine/build.py` (aplicar `LayoutResult.click_shapes` y transiciones), `engine/layouts/__init__.py`
- Test: `engine/tests/test_layouts_exercises.py`, `engine/tests/test_animate.py`

**Interfaces:**
- Consumes: `BuildContext`, `LayoutResult`, helpers de `common.py`.
- Produces:
  - `engine.layouts.exercise.answer_lines(ex: dict) -> list[str]` — texto de cada respuesta (`gap`/`translate`: `"1. played"`; `choice`: `"1. b) went"`; `match`: `"1 → c"` con letras de la columna derecha barajada; `order`: frase unida; `truefalse`: `"1. True"`/`"1. False"` (o `Verdadero/Falso` si `es`); `speak`: `[]`). Mismo formato para `quiz` (`"Quiz: b) …"`).
  - `match` baraja la columna derecha de forma determinista con `random.Random(ex["id"])`; `order` baraja `words` igual. Garantizar que el barajado no deja el orden original (si coincide, rotar 1).
  - `answers.render`: una forma por línea de `answer_lines` de cada `ref` → todas en `click_shapes` (cada respuesta aparece con un clic).
  - `quiz` con `emoji`: el emoji va en un cuadro de texto con fuente `Segoe UI Emoji` (editable).
  - `engine.animate.add_click_sequence(slide, shapes: list, effect: str = "fade") -> None` — un clic por forma, efecto `fade` o `appear`.
  - `engine.animate.set_transition(slide, kind: str) -> None` — `kind` ∈ `fade, morph, none`.
  - Reglas en `build`: `transition` de la diapositiva o `config.animations.transition`; `cover`/`section` usan `section_transition`; `"anim": false` omite `add_click_sequence`.

- [ ] **Step 1: Tests que fallan**
  - `test_exercise_kinds_render`: cada `kind` de `deck_full` produce texto nativo con todas sus preguntas; `speak` sin respuestas.
  - `test_answer_lines`: valores exactos por kind (p. ej. `choice` con `a: 1` y opciones `["go","went"]` → `"1. b) went"`).
  - `test_match_shuffle_deterministic`: mismo `id` → mismo orden en dos builds; orden ≠ original.
  - `test_answers_click_each`: diapositiva `answers` con 5 líneas → XML de timing con 5 clics (contar `p:par` hijos del `mainSeq`).
  - `test_transition_xml`: `fade` → `p:transition/p:fade`; `morph` → `mc:AlternateContent` con `p159:morph` y fallback `p:fade`; `p:transition` queda antes de `p:timing` y después de `p:clrMapOvr` en el XML de la slide.
  - `test_one_sequence_per_slide`: llamar `add_click_sequence` dos veces sobre una slide → `ValueError`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implementar.** XML (insertar con lxml en `slide._element`):
  - Transición fade: `<p:transition spd="med"><p:fade/></p:transition>`.
  - Morph:
    ```xml
    <mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">
      <mc:Choice xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main" Requires="p159">
        <p:transition spd="slow" xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" p14:dur="1500"><p159:morph option="byObject"/></p:transition>
      </mc:Choice>
      <mc:Fallback><p:transition spd="slow"><p:fade/></p:transition></mc:Fallback>
    </mc:AlternateContent>
    ```
  - Timing: `p:timing/p:tnLst/p:par/p:cTn[id=1,dur=indefinite,restart=never,nodeType=tmRoot]/p:childTnLst/p:seq[concurrent=1,nextAc=seek]/p:cTn[id=2,dur=indefinite,nodeType=mainSeq]/p:childTnLst`, y por cada forma un `p:par` con `cTn fill=hold` + `stCondLst/cond[delay=indefinite]` → `p:par/cTn fill=hold delay=0` → `p:par/cTn presetID=10 presetClass=entr presetSubtype=0 fill=hold nodeType=clickEffect` con hijos `p:set` (`style.visibility` = `visible`, dur 1) y `p:animEffect transition="in" filter="fade"` (dur 500) apuntando a `p:spTgt spid=<shape_id>`; `appear` usa `presetID=1` sin `animEffect`. Cerrar `p:seq` con `prevCondLst` (`evt=onPrev`) y `nextCondLst` (`evt=onNext`) sobre `tgtEl/sldTgt`. ids de `cTn` únicos y crecientes.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Dejar listo y proponer commit** `feat: ejercicios, quiz, respuestas al clic y animaciones`.

---

### Task 7: Imágenes (OpenAI → Openverse, caché)

**Files:**
- Create: `engine/images.py`
- Modify: `engine/build.py` (resolver imágenes antes de construir; añadir `credits` antes de `closing` si hay créditos que lo exigen)
- Test: `engine/tests/test_images.py`

**Interfaces:**
- Consumes: `Config.images`, `paths.IMAGE_CACHE`, `python-dotenv` (`.env` en `ROOT`).
- Produces:
  - `engine.images.ImageResult` (dataclass): `path: Path | None, credit: str | None, source: "openai"|"openverse"|"file"|"cache"|None, warning: str | None`.
  - `engine.images.Provider` (Protocol): `generate(prompt: str, style: str, model: str) -> bytes` (OpenAI) / `search(query: str) -> tuple[bytes, str]` (Openverse, devuelve credit `"«título» — autor, LICENCIA (url)"`).
  - `engine.images.resolve_image(spec: dict, config: Config, *, cache_dir: Path, openai=None, openverse=None) -> ImageResult`.
  - `engine.images.resolve_deck_images(deck: dict, config: Config, **kw) -> dict[tuple[int,int], ImageResult]` — recorre `slides[i].image` (item_idx -1) y `slides[i].items[j].image`.
  - Caché: `<sha1(provider|model|style|prompt)>.png` + `.json` (credit, source). Hit → `source="cache"`.
  - OpenAI: `client.images.generate(model, prompt=f"{prompt}. Style: {style}", size="1024x1024")`, decodificar `b64_json`. Openverse: `GET https://api.openverse.org/v1/images/?q=<q>&category=illustration&license=cc0,pdm,by,by-sa&page_size=5`, primera que descargue; credit requerido si licencia `by`/`by-sa`.
  - `credits` slide: se añade solo si algún credit es `by`/`by-sa`.

- [ ] **Step 1: Tests que fallan** (proveedores falsos, sin red)
  - `test_cache_hit`: segunda llamada con el mismo prompt no llama al proveedor; `source == "cache"`.
  - `test_cache_key_changes_with_style`: cambiar `style` → nueva generación.
  - `test_fallback_openverse`: OpenAI lanza excepción → Openverse usado, credit guardado.
  - `test_no_key_no_network` (Review Focus 4): sin `OPENAI_API_KEY` y Openverse que lanza `ConnectionError` → `ImageResult(path=None, warning="sin imagen para '<prompt>': …")`, no lanza; build del deck termina y la tarjeta usa placeholder.
  - `test_file_spec`: `{"file": ...}` existente → `source == "file"`, sin proveedores.
  - `test_key_not_logged`: con `OPENAI_API_KEY="sk-test-123"` y proveedor que falla, ningún `warning`/log contiene `sk-test-123` (capsys + caplog).
  - `test_credits_slide_added`: deck con imagen `by` → penúltima diapositiva `credits`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implementar** según Interfaces; límite `maxImages` ya lo valida `schema`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Dejar listo y proponer commit** `feat: imágenes con OpenAI, Openverse de reserva y caché`.

---

### Task 8: PowerPoint COM, preview, export y CLI completo

**Files:**
- Create: `engine/office.py`, `engine/preview.py`
- Modify: `engine/cli.py`, `engine/extract.py` (PNG de `.pptx` vía `office.export_pngs` si hay PowerPoint)
- Test: `engine/tests/test_preview.py`, `engine/tests/test_cli.py`, `engine/tests/test_office.py` (marca `office`)

**Interfaces:**
- Consumes: todo lo anterior.
- Produces:
  - `engine.office.powerpoint_available() -> bool`
  - `engine.office.export_pdf(pptx: Path, pdf: Path) -> int` — nº de páginas; escribe `.tmp.pdf` y renombra. `SaveAs(path, 32)`.
  - `engine.office.export_pngs(pptx: Path, out_dir: Path, width: int = 1280) -> list[Path]` — `Slide.Export(path, "PNG", 1280, 720)`.
  - Abrir con `Presentations.Open(abs, ReadOnly=True, Untitled=False, WithWindow=False)`; cerrar siempre; `Quit()` solo si `Presentations.Count == 0` y la app la arrancamos nosotros. Sin PowerPoint → `OfficeUnavailable("PowerPoint no está disponible: se generó el .pptx pero no el PDF ni el preview")`. Archivo bloqueado (`PermissionError` al renombrar / error COM de acceso) → `OfficeError("cierra {archivo} en PowerPoint y repite")`.
  - `engine.preview.contact_sheet(pngs: list[Path], out: Path, cols: int = 4) -> Path` — rejilla con número de diapositiva en cada casilla.
  - `engine.cli.main(argv: list[str]) -> int` — comandos de la spec §11: `verify`, `extract <archivo> [--name N]`, `validate <N>`, `images <N>`, `build <N>`, `preview <N>`, `export <N>`. Cada paso imprime `== paso ==`; error → causa en español + `FALLO en el paso: <paso>`, código 1. `verify` revisa: `.venv`, `import win32com`, PowerPoint COM, fuentes Poppins/DM Sans instaladas (`C:\Windows\Fonts` y `%LOCALAPPDATA%\Microsoft\Windows\Fonts`), `.env` con key (solo dice "presente"/"falta").
  - `export` comprueba páginas del PDF == diapositivas del PPTX; si no → error.

- [ ] **Step 1: Tests que fallan**
  - `test_contact_sheet`: 6 PNG falsos → imagen de 4 columnas × 2 filas.
  - `test_cli_validate_ok_and_fail`: `main(["validate","X"])` con deck válido → 0 y `"OK"` en stdout; inválido → 1, errores y `"FALLO en el paso: validar"`.
  - `test_cli_no_powerpoint`: `powerpoint_available` parcheado a `False` → `preview` construye el `.pptx`, devuelve 1 con el mensaje de `OfficeUnavailable`.
  - `test_locked_output` (Review Focus 2): `os.replace` parcheado para lanzar `PermissionError` → mensaje `"cierra X.pptx en PowerPoint"`, `X.pptx` previo intacto.
  - `test_office_roundtrip` (`@pytest.mark.office`): build de `deck_full` → `export_pdf` devuelve nº de diapositivas; PowerPoint abre sin diálogo de reparación (se abre y cierra sin excepción).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Run** `.venv\Scripts\python -m pytest engine/tests -q` → PASS; y `.venv\Scripts\python -m pytest engine/tests -m office -q` → PASS (con PowerPoint).
- [ ] **Step 5: Verificación manual:** `python -m engine verify` muestra el estado de cada requisito; si faltan fuentes instaladas, indica instalar los TTF de `assets/fonts/` (clic derecho → Instalar).
- [ ] **Step 6: Dejar listo y proponer commit** `feat: export pdf/preview con PowerPoint y CLI completo`.

---

### Task 9: Plantillas — modo homogeneizar

**Files:**
- Create: `engine/template.py`
- Modify: `engine/build.py` (si `deck.template` y `deck.mode == "homogeneizar"`: usar plantilla)
- Test: `engine/tests/test_template.py`

**Interfaces:**
- Produces:
  - `engine.template.theme_from_template(path: Path) -> Theme` — lee `ppt/theme/theme1.xml`: `dk1`→ink, `lt1`→surface, `accent1`→primary, `accent2..6`→accents, `majorFont/latin`→display_font, `minorFont/latin`→body_font; resto de colores derivados de la plataforma.
  - `engine.template.open_template(path: Path) -> Presentation` — abre `.pptx`/`.potx` (para `.potx`, copiar a `.pptx` temporal cambiando el content type), borra sus diapositivas, devuelve la presentación; `build` usa su layout "Blank" (o el de menos placeholders) y no pinta `add_background` (respeta el patrón).
  - `schema`: `mode` ∈ `retocar, homogeneizar`; `homogeneizar` exige `template` existente.

- [ ] **Step 1: Tests que fallan**
  - `test_theme_from_template`: plantilla de prueba (PPTX con theme XML modificado en el test: accent1 `#123456`, fuente mayor `Georgia`) → `primary == "#123456"`, `display_font == "Georgia"`.
  - `test_build_homogeneizar`: build con plantilla → diapositivas usan el patrón de la plantilla (mismo `slide_master` part name) y no tienen la forma de fondo degradado.
  - `test_homogeneizar_sin_plantilla`: error de validación en español.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Dejar listo y proponer commit** `feat: modo homogeneizar con plantilla del usuario`.

---

### Task 10: Skills de Claude Code

**Files:**
- Create: `.claude/skills/deck-base/SKILL.md`, `.claude/skills/deck-base/brand.md`, `.claude/skills/deck-base/layouts.md`, `.claude/skills/deck-base/references.md`, `.claude/skills/deck-router/SKILL.md`, `.claude/skills/deck-improve/SKILL.md`, `.claude/skills/deck-edit/SKILL.md`, `.claude/skills/analyze-reference/SKILL.md`
- Modify: `README.md` (uso rápido con skills y comandos)
- Test: `engine/tests/test_skills_docs.py`

**Interfaces:**
- Consumes: comandos de Task 8, `LAYOUT_RULES` de Task 3.
- Produces (contenido, siguiendo el estilo de `video-automation/.claude/skills/video-base/SKILL.md`):
  - `deck-base`: flujo `validate → build → preview → (mirar N_preview.png con Read) → resumen (formato spec §12) → PARA y espera "sí" → export`; si el usuario pide cambios: editar plan, volver a validar, preview nuevo. Reglas: idioma por nivel, ≤ 6 viñetas, ≤ 12 palabras por viñeta (recomendado; el validador corta en 20), ≥ 1 ejercicio cada ~4 diapositivas de teoría, respuestas al final con clic, estructura base, prompts de imagen en inglés describiendo la escena (el estilo lo pone la config), `keyTerms`. Checklist.
  - `brand.md`: público (alumnos de la profe, hispanohablantes), tono, estilo visual de la plataforma, "si contradice una skill, gana este archivo".
  - `layouts.md`: cada layout con su `data` exacto y límites (copiados de `LAYOUT_RULES`) y un ejemplo.
  - `deck-router`: entrada `.pptx`/`.pdf` → `deck-improve`; `.md`/`.txt`/tema/esquema → "fase 2, aún no disponible"; tabla temática → estructura (vocabulario, gramática, idioms/expresiones, conversación, lectura).
  - `deck-improve`: pasos spec §10 incluyendo páginas `imageOnly` (mirar el PNG, transcribir, recrear como nativo, avisar de vídeos sin enlace), modos retocar/homogeneizar (preguntar si hay plantilla y no se indicó modo), nivel si falta, omitir módulo si falta, `keyTerms` ⊇ los de `content.json` más los transcritos de páginas imagen.
  - `deck-edit`: `/deck-edit N "<cambio>"` → tocar solo las diapositivas afectadas; no cambiar prompts de imagen salvo que se pida (caché).
  - `analyze-reference`: como en video-automation pero sobre `media/reference/` usando `extract`; propone cambios a `theme.py`/`brand.md`; registra en `references.md`; nada sin "sí".
- [ ] **Step 1: Test que falla** `test_skills_docs`: cada `SKILL.md` tiene frontmatter `name`/`description`; `layouts.md` menciona cada clave de `LAYOUT_RULES` y cada `exercise.kind`; ningún SKILL.md menciona `git commit`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Escribir** las skills.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Dejar listo y proponer commit** `feat: skills deck-base, router, improve, edit y analyze-reference`.

---

### Task 11: Caso real — `English Idioms.pdf`

**Files:**
- Create: `decks/English_Idioms.deck.json` (lo escribe la skill), salidas en `media/output/English_Idioms/`

- [ ] **Step 1:** Ejecutar `/deck-improve "media/input/English Idioms.pdf"` siguiendo la skill hasta el preview.
- [ ] **Step 2: Verificar criterios de spec §15:**
  - `python -m engine validate English_Idioms` → `OK`.
  - ≤ 20 diapositivas; primera `cover` sin módulo y con nivel asignado; última `closing`.
  - `keyTerms` incluye los 7 idioms de la página 5, los 11 de la tabla (página 6), los de las dos fichas de matching (página 8) y *raining cats and dogs*; todos aparecen en el texto del deck.
  - Tabla de la página 6 como `table` editable; fichas como `exercise` `match`; "Let's Play" como `quiz` con `emoji`; respuestas al clic en `answers`.
  - Mirar `media/output/English_Idioms/English_Idioms_preview.png`: nada se sale, nada se solapa, imágenes coherentes.
- [ ] **Step 3:** Mostrar el resumen al usuario y **esperar "sí"**; luego `python -m engine export English_Idioms` → PDF con el mismo nº de páginas que diapositivas.
- [ ] **Step 4:** Anotar en el README cualquier ajuste aprendido; dejar listo y proponer commit `feat: primera presentación mejorada (English Idioms)` (sin `media/`, que está en `.gitignore`; sí `decks/English_Idioms.deck.json`).
