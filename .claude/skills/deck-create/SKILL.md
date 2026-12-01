---
name: deck-create
description: Crea una presentación de clase nueva de la profe de inglés desde un guion (.md/.txt/.docx/.pdf), un tema (línea o bloque de unidad) o un esquema de curso, con pausa de estructura y el flujo de deck-base (preview, "sí", .pptx + .pdf). Uso: /deck-create <guion.md | "tema" | esquema.md --curso | curso>
---

# deck-create: presentación nueva desde guion, tema o esquema

Carga `deck-base` (flujo, reglas, resumen, checklist) y lee su `brand.md` y `layouts.md`. Esta skill dice cómo llegar al plan; el resto es el flujo de `deck-base`. Para elegir la estructura usa la tabla "Temática → estructura" de `deck-router`.

Siempre hay **dos pausas**: la **pausa de estructura** (antes de escribir el plan) y la de preview (antes de exportar, la de `deck-base`). No te saltes ninguna.

## 1. Qué entrada es

| Entrada | Qué es |
|---|---|
| Texto en el mensaje (una línea o un bloque pegado) | **tema** (§3) |
| `.md`/`.txt`/`.docx`/`.pdf` y el usuario dice `--curso`, "esquema" o "curso" | **esquema** (§4) |
| `.md`/`.txt`/`.docx` que es una lista de ≥ 2 puntos de primer nivel sin desarrollo (cada punto ≤ ~2 líneas), o varios bloques `Unidad N` | **esquema** (§4) |
| Otro `.md`/`.txt`/`.docx`, o un `.pdf` que el usuario llama guion (teoría, ejemplos, explicación desarrollada) | **guion** (§2) |
| Nombre que existe como `decks/<curso>.course.json` | **retomar curso** (§4.5) |

Si dudas entre guion y esquema, haz **una** pregunta y espera.

## 2. Guion

1. Extraer:
   ```
   .venv\Scripts\python -m engine extract "media/input/<guion>.md" [--name <N>]
   ```
   Vale igual para `.txt`, `.docx` (Word: títulos, listas con nivel, negritas y tablas) y `.pdf`. Los `.docx`/`.pdf` **no** los abras con Read: lee solo `content.json`. Un esquema `.docx`/`.pdf` también se lee con `extract`.
   Deja `media/work/<N>/content.json` (secciones, viñetas, tablas, `keyTerms` de negritas, comillas y primera columna de tablas).
2. Lee `content.json` **y** el guion entero.
3. **Pausa de estructura** (§5). Espera "sí".
4. Escribe `decks/<N>.deck.json` con `"source": {"file": "media/input/<guion>.md", "kind": "script"}`:
   - **El guion manda**: su teoría, sus ejemplos y su orden. No quites contenido didáctico.
   - Puedes reescribir para claridad, partir diapositivas densas y **añadir** ejercicios, respuestas e imágenes.
   - `keyTerms` ⊇ los de `content.json` (cópialos tal cual) **más** toda palabra o expresión en inglés que el guion nombre en listas o entre paréntesis (`(living room, kitchen, bed)`): `extract` solo detecta negritas, comillas y tablas, así que esas las añades tú.
5. Sigue `deck-base` desde el paso 2 (validar). En el resumen, línea **"Cambios respecto al guion"**: qué añadiste o partiste.

## 3. Tema

El tema llega con una de dos formas.

**a) Línea corta** — `Verbo To Have / Have got (Oraciones afirmativas)`
- `meta.topic` = la línea. Lo que va entre paréntesis **acota** el alcance: aquí solo afirmativas, sin negativas ni preguntas.

**b) Bloque de unidad**
```
Unidad 10
El Hogar y Posesión

Verbo To Have / Have got (Oraciones afirmativas).

Partes de la casa (living room, kitchen, bedroom, bathroom), muebles y electrodomésticos (bed, sofa, table, fridge, tv).
```
- `Unidad <n>` → `meta.module: "Unidad <n>"`; la línea siguiente → `meta.topic` (título de portada).
- Cada párrafo restante es un **punto** de la unidad. **Una unidad = una sola presentación** que integra todos sus puntos: el vocabulario se usa dentro de los ejemplos y ejercicios de la gramática ("I have got a big kitchen."), no en bloques sueltos. Temática mixta (gramática + vocabulario).
- Paréntesis = alcance (`(Oraciones afirmativas)`) o lista cerrada de palabras (`(living room, kitchen, …)`).

En las dos formas:
- Toda palabra o expresión en inglés que el tema nombra (`have`, `have got`, `living room`, `kitchen`, `bed`, `tv`…) va a `keyTerms` y se enseña en alguna diapositiva. Puedes añadir palabras afines si ayudan; nunca quites las nombradas.
- El idioma de la explicación sale del **nivel** (`deck.config.json`), no del idioma en que está escrito el tema.

Pasos:
1. `<N>` = nombre seguro del tema (solo letras sin acento, números y `_`): `Verbo_To_Have_Have_got_Oraciones_afirmativas`, o en bloque de unidad el `Unidad <n>` + título, `Unidad_10_El_Hogar_y_Posesion`. Puedes acortarlo si queda muy largo, pero siempre con ese formato (sin acentos, espacios ni puntos). Si `decks/<N>.deck.json` ya existe, pregunta si lo reemplazas o usas `<N>_2`.
2. Nivel y clase: los que dé el usuario; si no, **propónlos** en la pausa de estructura ("A1, decidido por mí", "clase 1") para que los confirme.
3. **Pausa de estructura** (§5). Espera "sí".
4. Escribe el plan con `"source": null` y el contenido escrito por ti según `brand.md` y las reglas de `deck-base`.
5. Sigue `deck-base` desde el paso 2. En **Avisos** del resumen: nivel/clase decididos por ti.

## 4. Esquema → curso

Un esquema es una lista de líneas cortas (una clase por línea) o varios **bloques de unidad** (§3 b) seguidos: cada bloque = una clase, con `topic` = título, `notes` = sus puntos tal cual (con paréntesis) y `module` = `Unidad <n>`.

### 4.1 Proponer el curso
Lee el esquema y muestra la versión curso de la pausa (§5). Espera "sí".

### 4.2 Escribir y validar
`decks/<curso>.course.json`:
```json
{
  "version": 1,
  "name": "Ingles_A1_Unidades_10_12",
  "source": {"file": "media/input/esquema.md", "kind": "outline"},
  "meta": {"level": "A1", "teacher": "Maria Farias"},
  "items": [
    {"class": 10, "topic": "El Hogar y Posesión", "module": "Unidad 10",
     "notes": "Verbo To Have / Have got (Oraciones afirmativas). Partes de la casa (living room, kitchen, bedroom, bathroom), muebles y electrodomésticos (bed, sofa, table, fridge, tv).",
     "deck": "Unidad_10_El_Hogar_y_Posesion"}
  ]
}
```
- Atajo: `.venv\Scripts\python -m engine outline <esquema>` reconoce tablas con columna "Unidad", bloques `Unidad N` y listas, y da las clases en JSON (`class`, `topic`, `module`, `group` = módulo del temario, `notes`). Úsalo como punto de partida de la propuesta.
- `name` = nombre del archivo. `meta.module` solo si el esquema lo dice para todo el curso; `items[i].module` prevalece.
- `deck`: nombre seguro, único, distinto del curso.
```
.venv\Scripts\python -m engine validate-course <curso>
```
Corrige cada error (`items[3].deck: repetido`) hasta `OK`. No crees ningún deck antes.

### 4.3 Una clase
```
.venv\Scripts\python -m engine course <curso>
```
Muestra `clase · tema · deck · estado` y `Siguiente: clase <n> (<deck>, <estado>)`. Para esa clase:
- Haz §3 pasos 2–5 con `topic` + `notes` del ítem. `meta.class`, `meta.level`, `meta.teacher` y `meta.module` (el del ítem o el del curso) se heredan del curso.
- El plan lleva `"source": {"file": "decks/<curso>.course.json", "kind": "course"}`.
- Pausa de estructura → plan → preview → "sí" → exportar, como siempre.

### 4.4 Siguiente
Tras exportar, vuelve a correr `course <curso>`, muéstralo y pregunta "¿Sigo con la clase <n>?". Espera "sí". Una clase cada vez; nunca generes varias sin pausa.

### 4.5 Retomar
`/deck-create <curso>` → `course <curso>` → primera clase no `exportado`:
- `pendiente`: empieza por la pausa de estructura.
- `plan`: valida y sigue (deck-base paso 2).
- `preview`: enseña el preview existente y el resumen; espera "sí" o cambios.

## 5. Pausa de estructura

Una presentación:
```
Entrada: <guion archivo | tema "<texto>" | curso <curso>, clase <n>: <tema>>
Temática: <temática>   Nivel: <nivel> (<idioma>)<, decidido por mí>   Clase: <n>
Estructura (~<n> diapositivas):
  1 portada · 2 qué es · 3–4 vocabulario · 5 match · 6–7 gramática · 8 gap · 9 quiz · 10 respuestas · 11 cierre
Ejercicios: <tipos>   Imágenes: ~<n>
¿Sigo así o cambio algo?
```
Curso:
```
Curso: <curso> · <módulo> · <nivel> (<idioma>) · <n> clases
  1. <tema> — <notas>  → <deck>
  2. ...
¿Lo creo así?
```
**Para y espera la respuesta.** Si el usuario cambia algo, usa lo suyo y vuelve a mostrar la pausa solo si el cambio es grande.

## 6. Resumen y exportar

El de `deck-base` (paso 5), con:
- guion: línea **"Cambios respecto al guion"**;
- tema/curso: en **Avisos**, nivel/clase decididos por ti; en curso, además `Clase <n> de <total> del curso <curso>`.

No hagas commits ni prepares el stage.
