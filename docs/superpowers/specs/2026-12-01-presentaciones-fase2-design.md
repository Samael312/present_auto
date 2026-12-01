# Presentaciones — Fase 2: crear desde guion, tema o esquema

Fecha: 2026-12-01 · Estado: borrador para revisión · Depende de: fase 1 (`2026-11-30-presentaciones-fase1-design.md`)

## 1. Objetivo

Crear presentaciones de clase **nuevas** (no solo mejorar existentes) desde tres entradas:

| Entrada | Ejemplo | Resultado |
|---|---|---|
| Guion `.md`/`.txt` | `media/input/past_simple.md` con la teoría y ejemplos de la clase | 1 presentación; el guion manda |
| Tema libre | "present perfect, B1, clase 3" | 1 presentación; Claude escribe el contenido |
| Esquema `.md`/`.txt` | lista de puntos de un módulo | 1 curso = 1 presentación por punto, hechas una a una |

Reutiliza el motor de la fase 1 sin cambiar su filosofía: **Claude Code escribe el plan, el motor valida y construye**, con pausas antes de exportar.

## 2. Decisiones tomadas

- **Esquema → uno a uno con pausa**: se aprueba el curso entero (lista de clases) y luego cada clase pasa por estructura → plan → preview → "sí" → exportar antes de la siguiente.
- **Pausa de estructura** en las tres entradas: antes de escribir el plan, Claude muestra temática, nivel, lista de diapositivas y ejercicios, y espera "sí".
- **Enfoque 2A**: una skill nueva (`deck-create`) + pocos cambios de motor. El motor no llama a ningún LLM.

## 3. Skill `deck-create`

`.claude/skills/deck-create/SKILL.md`. Carga `deck-base` (y su `brand.md`, `layouts.md`). Uso:
```
/deck-create media/input/<guion>.md [nivel] [clase N]
/deck-create "<tema>" [nivel] [clase N]
/deck-create media/input/<esquema>.md --curso
/deck-create <curso>                 (retomar un curso)
```

### 3.1 Distinguir guion y esquema

Un `.md`/`.txt` es **esquema** si el usuario dice `--curso`/"esquema"/"curso", o si es una lista de ≥ 2 puntos de primer nivel sin desarrollo (cada punto ≤ ~2 líneas). Si no, es **guion**. En caso de duda, Claude pregunta (una sola pregunta) antes de seguir.

### 3.2 Guion

1. `.venv\Scripts\python -m engine extract "media/input/<guion>.md" [--name <N>]` → `media/work/<N>/content.json` (ver §4.1).
2. Leer `content.json` y el guion entero.
3. **Pausa de estructura** (formato §3.5). Esperar "sí".
4. Escribir `decks/<N>.deck.json` con `"source": {"file": "media/input/<guion>.md", "kind": "script"}`.
   - El guion manda: su teoría, ejemplos y orden. **No se quita contenido didáctico** (igual que en mejora).
   - Se puede reescribir para claridad, partir diapositivas densas y **añadir** ejercicios, respuestas e imágenes.
   - `keyTerms` ⊇ los de `content.json`.
5. Flujo de `deck-base` desde el paso 2 (validar → preview → resumen → "sí" → exportar).

### 3.3 Tema libre

El tema llega en el mensaje (o pegado) con una de dos formas:

**a) Línea corta** — `Verbo To Have / Have got (Oraciones afirmativas)`
→ `meta.topic` = la línea; lo que va entre paréntesis acota el alcance (aquí: solo afirmativas, sin negativas ni preguntas).

**b) Bloque de unidad**
```
Unidad 10
El Hogar y Posesión

Verbo To Have / Have got (Oraciones afirmativas).

Partes de la casa (living room, kitchen, bedroom, bathroom), muebles y electrodomésticos (bed, sofa, table, fridge, tv).
```
- `Unidad <n>` → `meta.module: "Unidad <n>"`.
- Línea siguiente → `meta.topic` (título de portada).
- Cada párrafo restante es un **punto** de la unidad (gramática, vocabulario…). **Una unidad = una sola presentación** que integra todos sus puntos: el vocabulario se usa en los ejemplos y ejercicios de la gramática ("I have got a big kitchen"), no en bloques sueltos. Temática: mixta (gramática + vocabulario de la tabla de `deck-router`).
- Paréntesis = alcance (`(Oraciones afirmativas)`) o lista cerrada de palabras (`(living room, kitchen, …)`).
- Toda palabra o expresión en inglés que el tema nombra (`have`, `have got`, `living room`, `kitchen`, `bed`, `tv`…) va a `keyTerms` y debe enseñarse en alguna diapositiva. Se pueden añadir palabras afines si ayudan, nunca quitar las nombradas.
- El idioma de la explicación sigue saliendo del nivel (`deck.config.json`), no del idioma en que está escrito el tema.

Pasos:
1. `<N>` = nombre seguro del tema (`safe_name`), p. ej. `Present_Perfect` o, en bloque de unidad, `Unidad_10_El_Hogar_y_Posesion`; si `decks/<N>.deck.json` ya existe, preguntar si se reemplaza o se usa `<N>_2`.
2. Nivel y clase: los que dé el usuario; si no, proponerlos en la pausa de estructura ("A1 decidido por mí", "clase 1") para que los confirme o cambie.
3. **Pausa de estructura**. Esperar "sí".
4. Escribir el plan con `"source": null`, contenido escrito por Claude según `brand.md`, reglas de `deck-base` y la tabla temática de `deck-router` (vocabulario / gramática / idioms / conversación / lectura).
5. Flujo de `deck-base` desde el paso 2.

### 3.4 Esquema → curso

Un esquema puede ser una lista de líneas cortas (un ítem por línea) o varios **bloques de unidad** seguidos (§3.3 b): cada bloque = un ítem, con `topic` = título, `notes` = sus puntos tal cual (con paréntesis) y `module` del ítem = `Unidad <n>`. En ese caso `items[i].module` (opcional, texto) prevalece sobre `meta.module` del curso.

1. Leer el esquema. Proponer el curso (formato §3.5, versión curso): nombre del curso, nivel, módulo (solo si el esquema lo dice), y por clase: número, tema, notas, nombre del deck. **Pausa**; esperar "sí".
2. Escribir `decks/<curso>.course.json` (§4.3) y `validate-course <curso>` hasta OK.
3. `course <curso>` → primera clase no exportada. Para ella: como tema libre (§3.3 pasos 3–5) con `topic` + `notes` del punto y `meta.class`, `meta.module`, `meta.level`, `meta.teacher` heredados del curso. El plan lleva `"source": {"file": "decks/<curso>.course.json", "kind": "course"}`.
4. Tras exportar, mostrar `course <curso>` y preguntar "¿Sigo con la clase <n>?". Esperar "sí".
5. **Retomar**: `/deck-create <curso>` (nombre sin extensión que existe como `decks/<curso>.course.json`) → `course <curso>` → seguir por la primera clase no exportada. Una clase en `plan` o `preview` se retoma en su paso (validar o mostrar preview), no se rehace.

### 3.5 Formato de la pausa de estructura

```
Entrada: <guion archivo | tema "<texto>" | curso <curso>, clase <n>: <tema>>
Temática: <temática>   Nivel: <nivel> (<idioma>)<, decidido por mí>
Estructura (~<n> diapositivas):
  1 portada · 2 qué es · 3–4 vocabulario · 5 match · 6–7 gramática · 8 gap · 9 quiz · 10 respuestas · 11 cierre
Ejercicios: <tipos>   Imágenes: ~<n>
¿Sigo así o cambio algo?
```
Versión curso (paso 3.4.1):
```
Curso: <curso> · <módulo> · <nivel> (<idioma>) · <n> clases
  1. <tema> — <notas>  → <deck>
  2. ...
¿Lo creo así?
```

## 4. Cambios en el motor

### 4.1 `extract` de `.md`/`.txt`

`engine/extract.py`: nueva rama `_extract_text(src, out)` para `.md` y `.txt` (UTF-8; si falla, cp1252). Devuelve el mismo formato de `content.json` que PDF/PPTX:

- `kind: "script"`, `size: null`.
- Una "página" por sección: un encabezado `#`/`##`/`###` abre sección; texto antes del primer encabezado = sección 1. En `.txt`, línea en MAYÚSCULAS o terminada en `:` y seguida de contenido abre sección; si no hay ninguna, una sola sección.
- `texts`: cada línea no vacía, sin marcas markdown (`#`, `-`, `*`, `1.`), con `level` (0 encabezado, 1 viñeta de primer nivel o párrafo, 2+ por sangría), `bold` si toda la línea va en `**…**`, `size: null`.
- `tables`: tablas markdown (`| a | b |`, se ignora la fila `---`).
- `images: []`, `imageOnly: false`, `png: null`.
- `keyTerms`: `**negritas**` y `__…__`, frases entre comillas (reutiliza `_quoted`), celdas de la primera columna de tablas (reutiliza `_table_terms`), deduplicados con `_dedupe`.
- Sin PNG ni COM: funciona sin PowerPoint.

`cli extract` acepta `.md`/`.txt` además de `.pptx`/`.pdf`; otro tipo → error en español.

### 4.2 `schema` (deck.json)

- `source.kind` ∈ `pptx | pdf | script | course`.
- `kind: course` → `source.file` debe ser un `decks/*.course.json` existente.
- Sin otros cambios: `validate` ya usa los `keyTerms` de `media/work/<N>/content.json` cuando existe (guion), y solo comprueba visibilidad de `keyTerms` cuando no existe (tema, curso).

### 4.3 `course.json`

`decks/<curso>.course.json`:
```json
{
  "version": 1,
  "name": "Ingles_B1_Modulo2",
  "source": {"file": "media/input/esquema_modulo2.md", "kind": "outline"},
  "meta": {"module": "Módulo 2", "level": "B1", "teacher": "Maria Farias"},
  "items": [
    {"class": 1, "topic": "Present perfect", "notes": "ever/never, experiencias", "deck": "Ingles_B1_M2_C01"},
    {"class": 2, "topic": "Past simple vs present perfect", "notes": "", "deck": "Ingles_B1_M2_C02"}
  ]
}
```

Nuevo `engine/course.py`:
- `load_course(name) -> dict` (error en español si no existe o no es JSON).
- `validate_course(course, config, root) -> list[str]`, errores con ruta:
  - `version == 1`; `name` igual al nombre del archivo; `source` `{file existente, kind: "outline"}` o `null`.
  - `meta.level` ∈ A1–C2 (obligatorio); `meta.module`, `meta.teacher` opcionales, texto.
  - `items`: 1–40; cada uno `class` (entero ≥ 1 o texto), `topic` texto no vacío, `notes` texto (puede ser vacío), `deck` que cumple `safe_name(deck) == deck`, `module` opcional (texto).
  - `items[i].deck` y `items[i].class` sin repetir (`items[3].deck: repetido`).
  - `items[i].deck` no puede ser igual a `name`.
- `course_status(course, root) -> list[dict]`: por ítem `{class, topic, deck, state}` con `state`:
  - `pendiente`: no existe `decks/<deck>.deck.json`.
  - `plan`: existe el plan y no existe `media/output/<deck>/<deck>.pptx`.
  - `preview`: existe el pptx y (no existe el pdf, o el plan es más nuevo que el pdf).
  - `exportado`: existe el pdf y no es más viejo que el plan.

### 4.4 CLI

| Comando | Hace |
|---|---|
| `validate-course <curso>` | `validate_course`; `OK` o errores; `FALLO en el paso: validar curso` |
| `course <curso>` | valida y muestra tabla `clase · tema · deck · estado` y la línea `Siguiente: clase <n> (<deck>, <estado>)` o `Curso terminado` |

Mismo estilo que fase 1: `== paso ==`, mensajes en español.

## 5. Cambios en skills

- **`deck-router`**: tabla de entradas → `.md`/`.txt` (guion o esquema) y tema libre van a **`deck-create`**; quitar "Fase 2, aún no disponible". La sección "Temática → estructura" la usa también `deck-create`.
- **`deck-base`**: en la tabla del plan, `source.kind` admite `script` y `course`; en "Resumen", línea `Cambios respecto al original` también para guion (qué se añadió al guion).
- **`deck-edit`**: sin cambios (funciona sobre cualquier `decks/<N>.deck.json`).
- `README.md`: sección de uso de `/deck-create`.

## 6. Errores

- Guion vacío o sin texto → `extract`: "el guion está vacío".
- Codificación ilegible → se intenta UTF-8 y cp1252; si ambas fallan: "no puedo leer el guion (codificación)".
- Curso con errores → `validate-course` los lista con su ruta; no se crea ningún deck hasta OK.
- Clase a medias → el estado la marca; retomar sigue en su paso.
- Un fallo en una clase no afecta a las otras (cada una tiene su plan y su salida).

## 7. Pruebas (pytest, `engine/tests/`)

- `test_extract_text.py`: `.md` con encabezados, viñetas anidadas, negritas, comillas y una tabla → secciones, `level`, `bold`, `tables` y `keyTerms` correctos; `.txt` con secciones en mayúsculas; `.txt` en cp1252; archivo vacío → error.
- `test_schema.py` (ampliar): `kind: script` y `kind: course` válidos; `course` apuntando a archivo inexistente → error; `kind` desconocido → error.
- `test_course.py`: curso válido (con y sin `items[i].module`); cada regla inválida con su mensaje y ruta; `course_status` con archivos falsos y `os.utime` para cada estado (pendiente, plan, preview por falta de pdf, preview por plan más nuevo, exportado).
- `test_cli.py` (ampliar): `validate-course` y `course` sobre un curso de prueba en un directorio temporal.

## 8. Fuera de alcance (fase 2)

Web (fase 3), generar todos los decks de un curso sin pausas, importar esquemas desde `.docx`, dependencias entre clases (vocabulario acumulado), notas del orador.
