# Presentaciones — Fase 1: motor + mejora de presentaciones

Fecha: 2026-11-30 · Estado: borrador para revisión

## 1. Objetivo

Automatizar presentaciones para las clases de una profesora de inglés, compartidas como material con los alumnos. Salida: `.pptx` 100 % editable (con animaciones) y `.pdf` idéntico.

El proyecto completo tiene 3 fases (cada una con su spec → plan → código):

| Fase | Alcance |
|---|---|
| **1 (este spec)** | Motor (plan `deck.json` → validar → construir → preview → exportar), mejora de `.pptx`/`.pdf` existentes, imágenes, cambios del usuario. Uso por terminal con skills de Claude Code. |
| 2 | Generar desde guion `.txt`/`.md`, desde tema libre y desde esquema (un punto = una presentación). Reutiliza el motor. |
| 3 | Web local (patrón de `video-automation/web/`). |

Se diseña para poder combinarse en el futuro con `C:\Users\HP\Desktop\CHU\Videos\video-automation` (mismos patrones, misma carpeta `media/`, mismo estilo de skills).

## 2. Filosofía (heredada de video-automation)

- **La IA no escribe el archivo final.** Escribe un plan de datos (`decks/<NOMBRE>.deck.json`); un motor determinista lo valida y lo construye. Equivale a `public/<N>.edit.json`.
- **Flujo con pausa:** plan → validar (errores en español, se corrigen hasta OK) → preview PNG → resumen → **espera "sí"** → exportar.
- **Skills en `.claude/skills/`** con un tratado base (`deck-base`) y archivos editables por el usuario (`brand.md`, `layouts.md`, `references.md`). Si `brand.md` contradice una skill, gana `brand.md`.
- **Cambios:** se edita el plan, se revalida y se hace preview nuevo; solo se regenera lo afectado.
- Claude Code planifica y escribe el contenido. OpenAI se usa **solo** para generar imágenes.

## 3. Stack

- **Python 3** en `.venv`: `python-pptx` (leer/escribir PPTX), `lxml` (XML de animaciones), `PyMuPDF` (leer PDF y renderizar páginas), `Pillow` (medir texto, hojas de preview), `pywin32` (PowerPoint COM), `openai`, `requests`, `pytest`.
- **PowerPoint instalado** (COM): exporta `.pdf` y PNG por diapositiva. Si no está disponible: se genera el `.pptx` y se avisa que no hubo PDF/preview.
- Fuentes **Poppins** (títulos) y **DM Sans** (texto), OFL, en `assets/fonts/`. Deben estar instaladas en el PC para que PowerPoint las use. `python -m engine verify` comprueba que lo están. El PDF las incrusta; el PPTX no (aceptado: el PDF es lo que se comparte).

## 4. Estructura de carpetas

```
Presentaciones/
  deck.config.json            configuración (ver §5)
  .env / .env.example         OPENAI_API_KEY
  .claude/skills/
    deck-base/SKILL.md        flujo y reglas comunes
    deck-base/brand.md        público, tono, estilo (editable)
    deck-base/layouts.md      qué muestra cada layout y su data exacto
    deck-base/references.md   registro de referencias analizadas
    deck-router/SKILL.md      tipo de entrada + estructura según temática
    deck-improve/SKILL.md     mejorar .pptx/.pdf
    deck-edit/SKILL.md        cambios del usuario sobre un deck
    analyze-reference/SKILL.md
  engine/
    cli.py        python -m engine <comando>
    config.py     carga y valida deck.config.json
    schema.py     validatePlan de deck.json
    extract.py    .pptx/.pdf → content.json + PNG por página
    theme.py      colores, fuentes, tamaños, márgenes
    fit.py        medición de texto con las TTF; reducir/partir
    layouts/      un módulo por layout (ver §7)
    animate.py    animaciones de entrada al clic + transiciones (XML p:timing / p:transition)
    images.py     OpenAI → Openverse, caché por hash
    template.py   modo homogeneizar con plantilla .pptx/.potx
    build.py      deck.json → .pptx
    office.py     PowerPoint COM: pdf, png por diapositiva
    preview.py    hoja de capturas
    tests/        pytest
  assets/fonts/
  decks/<NOMBRE>.deck.json    el plan
  media/input/<PLAN>/         entradas (.pptx .pdf .md .txt, plantillas)
  media/reference/            presentaciones de referencia
  media/cache/images/         imágenes generadas/descargadas (hash → png + meta.json)
  media/output/<NOMBRE>/      NOMBRE.pptx, NOMBRE.pdf, NOMBRE_preview.png
  media/work/<NOMBRE>/        temporales (content.json, páginas del original)
  docs/superpowers/specs|plans/
```

`media/` (salvo `.gitkeep`) y `.env` van en `.gitignore`.

## 5. Configuración (`deck.config.json`)

```json
{
  "teacher": "Nombre de la profesora",
  "maxSlides": 20,
  "maxImages": 8,
  "language": {"es": ["A1", "A2", "B1"], "en": ["B2", "C1", "C2"]},
  "images": {
    "provider": "openai",
    "fallback": "openverse",
    "model": "gpt-image-2",
    "style": "colorful school-textbook illustration, simple shapes, friendly, not photorealistic, white background"
  },
  "animations": {"maxSequencesPerSlide": 1, "transition": "fade", "sectionTransition": "morph"},
  "answers": "end"
}
```

- Nivel `es`: explicaciones en español, ejemplos en inglés. Nivel `en`: todo en inglés.
- `config.py` valida tipos y rangos (`maxSlides` 1–40, `maxImages` 0–30).

## 6. El plan (`deck.json`)

```json
{
  "version": 1,
  "name": "PAST_SIMPLE",
  "source": {"file": "media/input/A2/past_simple.pptx", "kind": "pptx"},
  "mode": "retocar",
  "template": null,
  "meta": {"topic": "Past simple", "class": 3, "module": "Módulo 1", "level": "A2", "teacher": "<de config>"},
  "language": "es",
  "slides": [
    {"layout": "cover"},
    {"layout": "vocab", "title": "Vocabulary", "items": [{"word": "yesterday", "hint": "ayer", "image": {"prompt": "a calendar showing yesterday"}}]},
    {"layout": "grammar", "title": "¿Cuándo se usa?", "rule": "...", "formula": ["Sujeto", "verbo + ed", "complemento"], "notes": ["..."]},
    {"layout": "table", "title": "...", "header": ["...", "..."], "rows": [["...", "..."]]},
    {"layout": "examples", "title": "...", "items": [{"en": "I walked home.", "es": "Caminé a casa."}]},
    {"layout": "exercise", "kind": "gap", "id": "ex1", "title": "...", "instructions": "...", "items": [{"q": "I ___ (play) tennis.", "a": "played"}]},
    {"layout": "quiz", "id": "q1", "question": "...", "options": ["...", "..."], "a": 1},
    {"layout": "answers", "refs": ["ex1", "q1"]},
    {"layout": "closing", "title": "...", "text": "..."}
  ],
  "keyTerms": ["yesterday", "walked", "did"]
}
```

- `meta.module` opcional: si falta, no se muestra. `meta.level` obligatorio en el plan: si el original no lo indica, lo decide la IA.
- `exercise.kind` ∈ `gap, choice, match, order, translate, truefalse, speak`.
- Respuestas (`answers: "end"`): la diapositiva `answers` lista las soluciones de los ejercicios/quiz referenciados; **cada respuesta aparece con un clic**. `speak` no tiene respuesta.
- Cualquier diapositiva admite `"anim": false` (sin animación) y `"transition": "fade"|"morph"|"none"`.
- `image` admite `{"prompt": "..."}` (generar), `{"search": "..."}` (Openverse) o `{"file": "ruta"}` (imagen del original o propia).

### Reglas del validador (`schema.py`)

Mensajes en español con la ruta del error (`slides[4].items[2].a: falta la respuesta`).
- Número de diapositivas ≤ `maxSlides`; primera `cover`, última `closing`.
- Layout conocido y campos obligatorios por layout; límites de ítems por layout (ej. `vocab` 2–6 ítems).
- `answers.refs` apuntan a `id` existentes; todo ejercicio con respuesta aparece en algún `answers`.
- Imágenes ≤ `maxImages`; `file` existe.
- `level` ∈ A1–C2; `language` coherente con la config.
- En modo mejora: cada `keyTerms` del original (extraídos por `extract.py`) aparece en el texto del plan; si falta alguno → error listándolo. La IA puede añadir, nunca perder.

## 7. Layouts (`engine/layouts/`)

Lienzo 16:9 (13.333 × 7.5 in). Estilo de la plataforma tpmH:

| Token | Valor |
|---|---|
| primary / light / dark | `#E91E8C` / `#F06DB3` / `#C0166F` |
| rose | `#FB7185` |
| ink / muted / subtle | `#1a1a2e` / `#6B7280` / `#9CA3AF` |
| surface / soft / muted | `#FFFFFF` / `#F8F9FA` / `#F1F3F5` |
| pink50 / pink100 | `#FDF2F8` / `#FCE7F3` |
| accents | green `#22C55E`, purple `#9333EA`, blue `#3B82F6`, amber `#F59E0B` |
| fondo suave | degradado `#FFF5FA → #FDF2F8 → #F5F3FF` |
| fuentes | Poppins 600–800 (títulos), DM Sans 400–600 (texto) |

Layouts: `cover` (tema, clase, módulo, nivel como chip MCER, profesora), `section`, `vocab` (tarjetas con imagen + palabra + pista), `grammar` (regla + fórmula en bloques de color + notas), `table`, `examples` (EN destacado + traducción en nivel `es`), `exercise` (uno por `kind`), `quiz`, `answers`, `closing`, `credits` (automático si hay imágenes Openverse con licencia que exige atribución).

Todo es forma/texto nativo de PowerPoint (nada de texto en imagen) → 100 % editable.

**Ajuste de texto (`fit.py`):** mide con las TTF reales (Pillow). Si no cabe, baja el tamaño hasta el mínimo del layout; si aún no cabe, el validador/build devuelve error indicando partir la diapositiva (la skill la parte en el plan). Nunca se desborda en silencio.

## 8. Animaciones (`animate.py`)

- Entradas al clic: `fade` o `appear`, una secuencia por diapositiva como máximo (ej. ítems de vocabulario uno a uno, respuestas una a una).
- Transiciones: `fade` por defecto; `morph` solo en portada y `section`.
- Se escriben como XML `p:timing` / `p:transition` dentro de cada slide (python-pptx no las soporta nativamente). Prueba: el XML generado se valida contra la estructura esperada y la prueba de integración abre el PPTX en PowerPoint sin error de reparación.

## 9. Imágenes (`images.py`)

1. `prompt` → OpenAI (`gpt-image-2`, estilo de config) → PNG.
2. Sin key, error o cuota → Openverse (`category=illustration`, licencias que permitan uso: CC0, PDM, BY, BY-SA) con el `prompt`/`search` como consulta. Guarda autor/licencia/URL en `meta.json`.
3. Caché en `media/cache/images/<sha1(provider+model+style+prompt)>.png`: un cambio de deck solo regenera imágenes cuyo prompt cambió.
4. Si nada funciona: la tarjeta sale sin imagen (forma de color con emoji/inicial) y se avisa; no rompe el build.

La API key nunca se imprime ni se escribe en logs.

## 10. Mejora de presentaciones (`deck-improve`)

Entrada: `.pptx` o `.pdf` (propio, de terceros, o PDF solo con texto).

1. `python -m engine extract <archivo>` → `media/work/<NOMBRE>/content.json` (por página: títulos, textos con nivel de jerarquía, tablas, imágenes extraídas a archivos, notas) + `page_NN.png` + `keyTerms` candidatos (palabras en inglés y términos en negrita/títulos).
2. La skill lee `content.json` y **mira los PNG** (diseño, jerarquía, densidad). Escribe `decks/<NOMBRE>.deck.json`: reorganiza en la estructura base cuando encaja, reescribe para claridad y cadencia didáctica, divide diapositivas densas, añade ejercicios/respuestas si faltan, conserva imágenes útiles del original (`image.file`). Completa `level` si falta; omite `module` si falta.
3. Modos:
   - **retocar** (por defecto, y siempre sin plantilla): estilo de la plataforma.
   - **homogeneizar** (`--plantilla X.pptx|.potx`): `template.py` abre la plantilla, usa su patrón de diapositivas, colores y fuentes de tema; los layouts colocan el contenido dentro de los placeholders/área útil de la plantilla.
   Con plantilla y sin modo indicado, la skill pregunta cuál.
4. Validar → build → preview → resumen → **pausa** → export.

**Páginas que son solo imagen** (habitual en PDF de Canva): `extract` marca `imageOnly: true` cuando una página tiene < 20 caracteres de texto y alguna imagen grande. La skill **transcribe el contenido mirando el PNG** (sin OCR) y lo pasa a layouts nativos:
- Tablas en imagen → `table` editable.
- Fichas/worksheets de terceros (p. ej. "Idiom Matching") → se recrean como ejercicio nativo (`match`, `choice`…) con su contenido; nunca se pega la imagen de la ficha (editable y sin problemas de autoría).
- Capturas de vídeo/juego sin enlace → actividad nativa equivalente (p. ej. "adivina el idiom por los emojis" → `quiz`). La skill avisa en el resumen que el original tenía un vídeo sin enlace.
- Fotos decorativas (p. ej. "Thanks") → se descartan o se sustituyen por ilustración según el layout.

## 15. Caso real de prueba

`media/input/English Idioms.pdf` (Canva, 10 páginas, 1440×810, "By Maria Farias"): portada; qué son los idioms (ejemplo *raining cats and dogs*); por qué aprenderlos; relevancia cultural + *discussion prompt*; 7 idioms con significado y ejemplo; tabla de 11 idioms en imagen; actividades (crear frases, unir); 2 fichas de matching en imagen; "Let's Play" con captura de vídeo de emojis; "Thanks" con foto.

Sin nivel ni módulo → la IA asigna nivel (previsiblemente B1–B2) y omite módulo. Resultado esperado: estructura base (portada → qué/por qué → idioms con ilustraciones → ejemplos → tabla → ejercicios `match`/`choice`/`speak` → quiz de emojis → respuestas al clic → cierre), ≤ 20 diapositivas, ningún idiom del original perdido (`keyTerms` = los ~30 idioms).

## 11. Comandos (`python -m engine …`)

| Comando | Hace |
|---|---|
| `verify` | revisa .venv, PowerPoint COM, fuentes instaladas, `.env` |
| `extract <archivo> [--name N]` | §10 paso 1 |
| `validate <N>` | valida `decks/N.deck.json`; `OK` o errores |
| `images <N>` | resuelve imágenes (caché) |
| `build <N>` | validate + images + `.pptx` en `media/output/N/` |
| `preview <N>` | build + PNG por diapositiva (COM) + `N_preview.png` (hoja) |
| `export <N>` | `.pdf` vía COM junto al `.pptx`; comprueba nº de páginas = nº de diapositivas |

Cada comando imprime `== paso ==` y, si falla, una causa en español y `FALLO en el paso: <paso>`. El `.pptx`/`.pdf` anterior solo se reemplaza al terminar bien (escritura a `.tmp` + renombrar).

## 12. Skills

- **deck-base:** flujo común (validar → preview → pausa → export), reglas de contenido (idioma por nivel, densidad: ≤ 6 viñetas, ≤ 12 palabras por viñeta, participación del alumno: al menos 1 ejercicio cada ~4 diapositivas de teoría), formato del resumen para el usuario, checklist.
- **deck-router:** detecta tipo de entrada (pptx/pdf → `deck-improve`; md/txt/tema/esquema → fase 2) y propone estructura según temática (ej. vocabulario: más `vocab`+`match`; gramática: `grammar`+`table`+`gap`/`order`; conversación: `examples`+`speak`).
- **deck-improve:** §10.
- **deck-edit:** `/deck-edit N "slide 5 menos texto"` → edita solo las diapositivas afectadas, revalida, preview nuevo, pausa.
- **analyze-reference:** extrae paleta/fuentes/layouts de presentaciones en `media/reference/`, propone cambios a `theme.py`/`brand.md`, registra en `references.md`. No aplica nada sin "sí".

Resumen al usuario (antes de exportar):
```
Presentación: <tema> · Clase <n> · <módulo> · <nivel> (<idioma>)
Diapositivas (<n>): 1 portada · 2–3 vocabulario · 4–6 gramática · ...
Ejercicios: <tipos>   Imágenes: <n> (<n> nuevas, <n> de caché)
Cambios respecto al original: <lista corta>   (solo en mejora)
Preview: media/output/N/N_preview.png
¿Exporto así o cambio algo?
```

## 13. Pruebas

pytest en `engine/tests/`:
- `config`, `schema`: casos válidos e inválidos por regla, mensajes en español.
- `fit`: medición con TTF, reducción y error de partir.
- `animate`: XML esperado por tipo de animación/transición.
- `extract`: PPTX y PDF de prueba generados en el test (texto, tabla, imagen) → `content.json` correcto.
- `build`: construir cada layout, reabrir con python-pptx, comprobar formas, textos y que no hay imágenes con texto.
- `images`: proveedores simulados (sin red), caché y fallback.
- Integración opcional (`-m office`): PowerPoint real abre el PPTX sin reparar y exporta PDF con el nº correcto de páginas.

## 14. Fuera de alcance (fase 1)

Generar desde guion/tema/esquema (fase 2), web (fase 3), notas del orador, otros formatos de lienzo, edición sobre el mismo PPTX original preservando su XML.
