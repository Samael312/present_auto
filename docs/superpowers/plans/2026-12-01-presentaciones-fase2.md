# Presentaciones Fase 2 (crear desde guion, tema o esquema) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Crear presentaciones nuevas desde guion `.md`/`.txt`, tema libre (línea o bloque de unidad) o esquema (curso), reutilizando el motor de la fase 1.

**Architecture:** El motor gana `extract` de texto, `source.kind` `script|course`, un módulo `course.py` (validar curso y calcular estado por archivos) y dos comandos CLI. El contenido lo decide Claude Code con la skill nueva `deck-create`; el motor no llama a ningún LLM.

**Tech Stack:** Python 3 (`.venv`), pytest, skills de Claude Code en `.claude/skills/`.

**Spec:** `docs/superpowers/specs/2026-12-01-presentaciones-fase2-design.md`

## Global Constraints

- Todo mensaje al usuario (errores, avisos, CLI) en **español**; código e identificadores en inglés.
- Errores de validación con ruta: `items[3].deck: repetido`.
- Cada comando imprime `== paso ==`; si falla, causa + `FALLO en el paso: <paso>`.
- Sin `git commit` ni `git add`: al final de cada tarea, dejar listo y proponer el mensaje de commit (lo hace el usuario).
- Tests: `.venv\Scripts\python -m pytest -q` (marca `office` excluida por defecto). Usar el fixture `tmp_root` de `engine/tests/conftest.py` para todo lo que toca `decks/` o `media/`.
- No cambiar el comportamiento de `.pdf`/`.pptx` existente: los 151 tests actuales siguen pasando.

## Review Focus

- Guion con finales de línea CRLF → ningún texto ni término termina en `\r` (test en Task 1).
- Guion UTF-8 con BOM → el primer encabezado se reconoce como encabezado (test en Task 1).
- Guion con solo espacios/líneas vacías → error "el guion está vacío", sin dejar `media/work/<N>.tmp` (test en Task 1).
- `course <curso>` llamado con `Mi_Curso.course.json` o `decks/Mi_Curso.course.json` → se acepta como `Mi_Curso` (test en Task 4).
- `items[i].deck` con acentos o espacios (`Clase ñ 1`) → error `items[i].deck: nombre no válido (usa Clase_n_1)` (test en Task 3).

---

### Task 1: `extract` de guiones `.md`/`.txt`

**Files:**
- Modify: `engine/extract.py` (rama de texto en `extract`, nueva `_extract_text`)
- Modify: `engine/cli.py` (`help` de `extract`: "un .pptx/.pdf/.md/.txt")
- Test: `engine/tests/test_extract_text.py`

**Interfaces:**
- Consumes: `_quoted(text) -> list[str]`, `_table_terms(tables) -> list[str]`, `_dedupe(terms)` (ya en `extract.py`).
- Produces: `extract(src, name)` acepta `.md`/`.txt` y escribe `media/work/<N>/content.json` con `kind: "script"`, `size: null`, una página por sección `{n, texts, tables, images: [], imageOnly: false, png: null}`; `texts[i] = {text, size: None, bold, level}`; `keyTerms`.

- [ ] **Step 1: Tests que fallan** (todos con `tmp_root`, archivos escritos en `tmp_path`)
  - `test_md_sections_and_levels`: md
    ```
    # Have got
    Usamos **have got** para posesión.
    - I have got a **kitchen**.
      - She has got a "big sofa".
    ## Vocabulary
    | Word | Meaning |
    |---|---|
    | fridge | nevera |
    ```
    → 2 páginas; página 1 `texts` = `[("Have got",0,False), ("Usamos have got para posesión.",1,False), ("I have got a kitchen.",1,False), ("She has got a \"big sofa\".",2,False)]` (tuplas `text, level, bold`); página 2 `tables == [[["Word","Meaning"],["fridge","nevera"]]]`; `keyTerms` contiene `have got`, `kitchen`, `big sofa`, `fridge`; `data["kind"] == "script"`; `(work_dir/"content.json").is_file()`.
  - `test_md_bold_line`: línea `**Present perfect**` → `bold is True`, texto `Present perfect`.
  - `test_md_numbered_and_star_bullets`: `1. one` y `* two` → textos `one`, `two`, level 1.
  - `test_md_text_before_first_heading`: texto antes de `#` → es la página 1.
  - `test_txt_sections_uppercase_and_colon`: `INTRODUCCION\nhola\nEjemplos:\nI have got a cat.` → 2 páginas, encabezados level 0.
  - `test_txt_without_sections`: 3 líneas sin encabezado → 1 página.
  - `test_txt_cp1252`: bytes `"canción\n".encode("cp1252")` → texto `canción`.
  - `test_crlf`: md con `\r\n` → ningún `text` ni `keyTerm` contiene `\r`.
  - `test_utf8_bom`: md `"﻿# Title\nbody"` codificado utf-8 → página 1 `texts[0] == ("Title",0,False)`.
  - `test_empty_script`: archivo `"  \n\n"` → `EngineError` con "el guion está vacío"; no existe `work_dir(name).with_name(name+".tmp")`.
  - `test_unsupported_ext`: `.docx` → `EngineError` "formato no soportado: .docx (usa .pptx, .pdf, .md o .txt)".
- [ ] **Step 2: Run** `.venv\Scripts\python -m pytest engine/tests/test_extract_text.py -q` → FAIL.
- [ ] **Step 3: Implementar.** `_extract_text(src: Path, out: Path) -> dict` (devuelve el dict con `_terms`, como las otras ramas). Lectura: bytes → `decode("utf-8-sig")`, si `UnicodeDecodeError` → `decode("cp1252")`, si falla → `EngineError("no puedo leer el guion (codificación)")`; `splitlines()` elimina `\r`. Encabezado md: `^#{1,6}\s+`. Encabezado txt (solo en `.txt`): línea en mayúsculas con ≥ 1 letra o que termina en `:`, seguida de una línea no vacía. Level: encabezado 0; viñeta/párrafo 1 + `sangría // 2` (espacios iniciales; tab = 2). Marcas a quitar: `^[-*+]\s+`, `^\d+[.)]\s+`, `**`, `__`. Tablas: bloque de líneas que empiezan con `|`, celdas `strip`, se omite la fila `^\|?\s*:?-{3,}`. Términos: `**x**`/`__x__` (regex sobre la línea cruda), `_quoted(text)`, `_table_terms(tables)`, filtrados por `TERM_MIN..TERM_MAX`. Sin texto útil → `EngineError("el guion está vacío")`. Mensaje de formato no soportado actualizado.
- [ ] **Step 4: Run** → PASS, y `.venv\Scripts\python -m pytest -q` → todo PASS.
- [ ] **Step 5: Dejar listo y proponer commit** `feat: extract de guiones .md/.txt`.

### Task 2: `source.kind` en el esquema del deck

**Files:**
- Modify: `engine/schema.py` (`_check_top`, constante `SOURCE_KINDS`)
- Test: `engine/tests/test_schema.py` (ampliar)

**Interfaces:**
- Produces: `SOURCE_KINDS = ("pptx", "pdf", "script", "course")`.

- [ ] **Step 1: Tests que fallan** (usar el deck válido mínimo que ya usan los tests de `test_schema.py`)
  - `test_source_kind_script_ok`: `source = {"file": "media/input/g.md", "kind": "script"}` → sin errores.
  - `test_source_kind_course_ok`: crear `tmp_root/decks/C.course.json` (`{}`), `source = {"file": "decks/C.course.json", "kind": "course"}` → sin errores.
  - `test_source_kind_course_missing`: archivo inexistente → error `source.file: no existe el curso 'decks/X.course.json'`.
  - `test_source_kind_unknown`: `kind: "docx"` → error `source.kind: debe ser uno de: pptx, pdf, script, course`.
  - `test_source_null_ok`: `source: None` → sin errores.
- [ ] **Step 2: Run** `.venv\Scripts\python -m pytest engine/tests/test_schema.py -q` → FAIL.
- [ ] **Step 3: Implementar** en `_check_top`: si `source` es dict, `kind` ∈ `SOURCE_KINDS`; si `kind == "course"`, `(ctx.root / file).is_file()`. `source.file` texto obligatorio cuando hay `source` (`source.file: falta la ruta`).
- [ ] **Step 4: Run** → PASS; suite completa PASS (comprobar que `decks/English_Idioms.deck.json` sigue validando: `.venv\Scripts\python -m engine validate English_Idioms` → OK).
- [ ] **Step 5: Dejar listo y proponer commit** `feat: source.kind script y course en deck.json`.

### Task 3: `engine/course.py`

**Files:**
- Create: `engine/course.py`
- Modify: `engine/paths.py` (añadir `course_path`)
- Test: `engine/tests/test_course.py`

**Interfaces:**
- Consumes: `paths.safe_name`, `paths.deck_path`, `paths.output_dir`, `schema.LEVELS`, `config.Config`.
- Produces:
  - `paths.course_path(name: str) -> Path` = `ROOT/"decks"/f"{name}.course.json"`.
  - `course.course_name(arg: str) -> str`: quita carpeta y sufijo `.course.json` (`"decks/A.course.json"` → `"A"`).
  - `course.load_course(name: str) -> dict`: `EngineError("no existe el curso decks/<name>.course.json")` / `EngineError("el curso no es JSON válido: <detalle>")`.
  - `course.validate_course(course: dict, config: Config, *, root: Path, name: str) -> list[str]`.
  - `course.course_status(course: dict) -> list[dict]` con claves `class, topic, deck, state`; `state` ∈ `"pendiente" | "plan" | "preview" | "exportado"`.
  - `course.next_item(status: list[dict]) -> dict | None`: primer ítem con `state != "exportado"`.

- [ ] **Step 1: Tests que fallan**
  - `test_valid_course` (con un ítem con `module: "Unidad 10"` y otro sin él; probar `source` con archivo existente y `source: None`) → `[]`.
  - Reglas, cada una → lista que contiene el mensaje exacto:
    - `version: 2` → `version: debe ser 1`
    - `name: "Otro"` con `name="C"` → `name: debe ser 'C' (nombre del archivo)`
    - `source: {"file": "media/input/no.md", "kind": "outline"}` → `source.file: no existe 'media/input/no.md'`
    - `source.kind: "pdf"` → `source.kind: debe ser 'outline'`
    - `meta.level: "Z9"` → `meta.level: el nivel debe ser uno de: A1, A2, B1, B2, C1, C2`
    - `meta.module: 3` → `meta.module: debe ser un texto`
    - `items: []` → `items: debe tener entre 1 y 40 clases`
    - `items[0].topic: ""` → `items[0].topic: falta el tema`
    - `items[0].notes` ausente → `items[0].notes: debe ser un texto (puede ser vacío)`
    - `items[1].deck` igual a `items[0].deck` → `items[1].deck: repetido`
    - `items[1].class` igual a `items[0].class` → `items[1].class: repetido`
    - `items[0].deck: "Clase ñ 1"` → `items[0].deck: nombre no válido (usa Clase_n_1)`
    - `items[0].deck == name` → `items[0].deck: no puede llamarse igual que el curso`
    - `items[0].module: 5` → `items[0].module: debe ser un texto`
  - `test_course_name`: `"A"`, `"A.course.json"`, `"decks/A.course.json"`, `"decks\\A.course.json"` → `"A"`.
  - `test_load_course_missing` y `test_load_course_bad_json` → `EngineError` con los mensajes de Interfaces.
  - `test_status_states` (con `tmp_root`; tiempos con `os.utime`): deck sin plan → `pendiente`; plan sin pptx → `plan`; plan + pptx sin pdf → `preview`; plan + pptx + pdf con plan más nuevo que pdf → `preview`; plan + pptx + pdf no más viejo que el plan → `exportado`.
  - `test_next_item`: `[exportado, preview, pendiente]` → el de `preview`; todos exportados → `None`.
- [ ] **Step 2: Run** `.venv\Scripts\python -m pytest engine/tests/test_course.py -q` → FAIL.
- [ ] **Step 3: Implementar** según Interfaces. Mismo estilo que `schema.py` (`_Ctx`-like con `err(path, msg)`); `LEVELS` importado de `schema`. Estado: comparar `stat().st_mtime` de `deck_path(deck)` y `output_dir(deck)/f"{deck}.pdf"`.
- [ ] **Step 4: Run** → PASS; suite completa PASS.
- [ ] **Step 5: Dejar listo y proponer commit** `feat: cursos (course.json) con validación y estado por archivos`.

### Task 4: CLI `validate-course` y `course`

**Files:**
- Modify: `engine/cli.py`
- Test: `engine/tests/test_cli.py` (ampliar)

**Interfaces:**
- Consumes: Task 3 completo.
- Produces: `python -m engine validate-course <curso>` y `python -m engine course <curso>`.

- [ ] **Step 1: Tests que fallan** (con `tmp_root`, `capsys`, `cli.main([...])`)
  - `test_cli_validate_course_ok`: curso válido → exit 0, salida contiene `== validar curso ==` y `OK`.
  - `test_cli_validate_course_errors`: curso con deck repetido → exit 1, salida contiene `- items[1].deck: repetido` y `FALLO en el paso: validar curso`.
  - `test_cli_course_table`: curso de 2 clases, la 1 con plan → salida contiene `== curso ==`, una línea por clase con `1`, el tema, el deck y `plan`, y `Siguiente: clase 1 (<deck>, plan)`.
  - `test_cli_course_done`: todos exportados → `Curso terminado`.
  - `test_cli_course_accepts_filename`: `main(["course", "decks/C.course.json"])` → exit 0.
  - `test_cli_course_missing`: → exit 1, `no existe el curso decks/X.course.json`.
- [ ] **Step 2: Run** `.venv\Scripts\python -m pytest engine/tests/test_cli.py -q` → FAIL.
- [ ] **Step 3: Implementar** `_validate_course(arg) -> dict` (paso `validar curso`, errores como `_validate`: "El curso tiene errores:\n- …") y `_course(arg)` (valida, paso `curso`, tabla alineada `clase · tema · deck · estado`, línea final). Registrar ambos subcomandos con un argumento `name`.
- [ ] **Step 4: Run** → PASS; suite completa PASS.
- [ ] **Step 5: Dejar listo y proponer commit** `feat: comandos validate-course y course`.

### Task 5: Skill `deck-create` y skills/README actualizados

**Files:**
- Create: `.claude/skills/deck-create/SKILL.md`
- Modify: `.claude/skills/deck-router/SKILL.md`, `.claude/skills/deck-base/SKILL.md`, `README.md`
- Test: `engine/tests/test_skills_docs.py` (ampliar)

**Interfaces:**
- Consumes: comandos `extract` (md/txt), `validate`, `preview`, `export`, `validate-course`, `course`; `SOURCE_KINDS`.

- [ ] **Step 1: Tests que fallan**
  - Añadir `"deck-create"` a `NAMES` (frontmatter + sin `git commit`/`git add`).
  - `test_create_covers_inputs`: `deck-create/SKILL.md` contiene `deck-base`, `validate-course`, `course `, `"kind": "script"`, `"kind": "course"`, `Unidad`, `pausa de estructura`.
  - `test_router_no_phase2_placeholder`: `deck-router/SKILL.md` no contiene `aún no disponible` y contiene `deck-create`.
  - `test_base_mentions_source_kinds`: `deck-base/SKILL.md` contiene cada valor de `SOURCE_KINDS`.
- [ ] **Step 2: Run** `.venv\Scripts\python -m pytest engine/tests/test_skills_docs.py -q` → FAIL.
- [ ] **Step 3: Escribir `deck-create/SKILL.md`** siguiendo spec §3 completo, en el mismo tono y formato que `deck-improve/SKILL.md`:
  - frontmatter: `name: deck-create`, `description:` "Crea una presentación de clase nueva de la profe de inglés desde un guion .md/.txt, un tema (línea o bloque de unidad) o un esquema de curso, con pausa de estructura y el flujo de deck-base. Uso: /deck-create <guion.md | "tema" | esquema.md --curso | curso>".
  - Secciones: 1 Distinguir entrada (§3.1, + tema en el mensaje); 2 Guion (§3.2); 3 Tema libre con formas a) línea y b) bloque de unidad (§3.3, incluido el ejemplo "Unidad 10 · El Hogar y Posesión" y la regla de keyTerms obligatorios); 4 Curso (§3.4, retomar); 5 Formatos de pausa (§3.5); 6 Resumen: en guion, línea "Cambios respecto al guion"; en tema/curso, "Avisos" con nivel/clase decididos.
  - Actualizar `deck-router`: tabla de entradas (guion, tema, esquema → `deck-create`), y paso 4 "Continuar" para `deck-create`.
  - Actualizar `deck-base`: fila `source` de la tabla del plan → `kind` `pptx | pdf | script | course`; mencionar `deck-create` junto a `deck-improve`/`deck-edit` en la primera línea.
  - `README.md`: sección "Crear desde guion, tema o esquema" con los cuatro usos de `/deck-create` y los comandos `validate-course` / `course`.
- [ ] **Step 4: Run** → PASS; suite completa PASS.
- [ ] **Step 5: Dejar listo y proponer commit** `feat: skill deck-create (guion, tema, curso) y router/base actualizados`.

### Task 6: Prueba con input real (con el usuario)

Antes de empezar la fase 3. No es código.

- [ ] **Step 1:** Pedir al usuario el input (sugerido: el bloque "Unidad 10 · El Hogar y Posesión") y correr `/deck-create` hasta la pausa de estructura.
- [ ] **Step 2:** Seguir el flujo hasta preview y resumen; esperar su "sí" o cambios.
- [ ] **Step 3:** Anotar fallos de skill o motor encontrados; corregirlos (con test si son de motor) antes de la fase 3.
