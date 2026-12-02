---
name: deck-base
description: Tratado base para hacer presentaciones de clase (.pptx + .pdf) de la profe de inglés en este repo (flujo validar → preview → pausa → exportar, esquema deck.json, reglas de contenido, resumen, checklist). La cargan deck-improve, deck-create, deck-edit y deck-router; no se usa sola porque no decide el contenido.
---

# deck-base: flujo y reglas comunes de las presentaciones

Las skills de tarea (`deck-improve`, `deck-create`, `deck-edit`) te mandaron aquí. Sigue este flujo; la tarea solo cambia **cómo** llegas al plan del paso 1.

Antes de empezar lee también:
- `brand.md` (en esta carpeta): público, tono y estilo visual. **Si contradice a una skill, gana `brand.md`.**
- `layouts.md` (en esta carpeta): qué muestra cada layout, su `data` exacto y sus límites.
- `deck.config.json` (raíz): profesora, `maxSlides`, `maxImages`, idioma por nivel, estilo de imagen.

La IA **no escribe el `.pptx`**: escribe un plan `decks/<N>.deck.json` y el motor lo valida y construye. Todos los comandos son, desde la raíz del repo:
```
.venv\Scripts\python -m engine <comando> <N>
```
`<N>` es el nombre del plan (sin `.deck.json`). En mejora es el mismo nombre que usó `extract` (la carpeta `media/work/<N>/`); así `validate` encuentra los `keyTerms` del original.

## Flujo (no te saltes pasos)

0. **Requisitos (solo la primera vez o si algo falla)** — `.venv\Scripts\python -m engine verify`
   Revisa `.venv`, PowerPoint (COM), fuentes Poppins/DM Sans instaladas, config y `.env`. Si faltan las fuentes, dile al usuario que instale los TTF de `assets/fonts/` (seleccionarlos → clic derecho → Instalar): sin ellas PowerPoint las sustituye y el diseño se descuadra. Sin `OPENAI_API_KEY` las imágenes salen de Openverse.
1. **Planificar** — escribe `decks/<N>.deck.json` (ver "El plan" y "Reglas de contenido").
2. **Validar** — `.venv\Scripts\python -m engine validate <N>`. Corrige cada error con su mensaje (vienen con la ruta, p. ej. `slides[4].items[2].a: falta la respuesta`) y repite hasta `OK`. No sigas con errores.
3. **Construir y preview** — `.venv\Scripts\python -m engine preview <N>`
   Hace `validate` + imágenes + `build` (`media/output/<N>/<N>.pptx`) + un PNG por diapositiva (`media/output/<N>/preview/`) + la hoja `media/output/<N>/<N>_preview.png`. Si `<N>` es una clase de un curso, la carpeta es `media/output/<Curso>/<Módulo>/<N>/`: usa las rutas que imprime el comando.
   - Si el build dice que un texto no cabe: parte esa diapositiva en dos en el plan y vuelve al paso 2.
   - Anota cada línea `Aviso:` (imagen no encontrada, plantilla redimensionada…): van en el resumen.
   - Sin PowerPoint no hay preview ni PDF: el `.pptx` sí se genera; díselo al usuario.
4. **Mirar** — abre `media/output/<N>/<N>_preview.png` con Read. Si una casilla no se entiende, abre su PNG de `preview/`. Revisa: nada cortado ni amontonado, imágenes que encajan con su palabra, diapositivas no vacías, orden lógico. Si algo está mal, arréglalo en el plan y vuelve al paso 2 **antes** de enseñar nada.
5. **Resumen y pausa** — muestra el resumen (formato abajo). **Para y espera un "sí" explícito. No exportes sin él.**
   Si el usuario pide cambios: edita solo lo afectado en el plan, vuelve al paso 2 y genera un preview nuevo (el resumen otra vez, y otra pausa).
6. **Exportar** — con el "sí": `.venv\Scripts\python -m engine export <N>` → `media/output/<N>/<N>.pdf` junto al `.pptx` (comprueba que el PDF tiene tantas páginas como diapositivas). Da al usuario las dos rutas.

Si un comando falla imprime la causa en español y `FALLO en el paso: <paso>`: arregla la causa y repite ese paso. El `.pptx`/`.pdf` anterior queda intacto si algo falla.

No hagas commits ni prepares el stage: al terminar, si cambiaste archivos del repo (skills, motor), lista cuáles y propone el mensaje de commit; los commits los hace el usuario.

## Modo web

Si el mensaje dice **modo web** (lo lanza la web local, `web/`), nadie lee la terminal:
- No preguntes ni esperes respuesta: decide con lo que tienes y dilo en **Avisos**.
- Las pausas las hace la web. En la pausa de estructura, **para** y cierra con una línea `ESTRUCTURA:` y debajo el bloque. En la pausa de preview, **para** y cierra con una línea `RESUMEN:` y debajo el resumen (paso 5). Sin la pregunta final.
- **Nunca exportes** (`engine export` lo corre la web cuando la profe aprueba).
- Si falta algo que solo la profe puede resolver, cierra con una última línea `NECESITA_ACCION: <texto para la profe>`.
- El nombre del deck (`<N>`) lo fija la web: usa exactamente el que te den.

## El plan (`decks/<N>.deck.json`)

```json
{
  "version": 1,
  "name": "<N>",
  "source": {"file": "media/input/English Idioms.pdf", "kind": "pdf"},
  "mode": "retocar",
  "template": null,
  "meta": {"topic": "English Idioms", "class": 1, "module": "Módulo 2", "level": "B1", "teacher": "Maria Farias"},
  "language": "es",
  "slides": [
    {"layout": "cover"},
    {"layout": "text", "title": "...", "bullets": ["..."]},
    {"layout": "exercise", "kind": "match", "id": "ex1", "title": "...", "pairs": [{"left": "...", "right": "..."}]},
    {"layout": "answers", "refs": ["ex1"]},
    {"layout": "closing", "title": "Great job!"}
  ],
  "keyTerms": ["break the ice", "a piece of cake"]
}
```

| Campo | Regla |
|---|---|
| `version` | siempre `1` |
| `name` | igual que `<N>` |
| `source` | `{"file": ..., "kind": ...}` o `null` (tema libre). `kind`: `pptx` / `pdf` (mejora), `script` (guion `.md`/`.txt`), `course` (clase de un curso: `file` = `decks/<curso>.course.json`) |
| `mode` | `"retocar"` (estilo de la plataforma, por defecto) o `"homogeneizar"` (usa la plantilla) |
| `template` | ruta a `.pptx`/`.potx` (obligatoria en `homogeneizar`), si no `null` |
| `meta.topic` | tema (sale en la portada) |
| `meta.class` | número (o texto) de clase |
| `meta.module` | opcional: si no se sabe, **no lo pongas** (no inventes) |
| `meta.level` | `A1`…`C2`, obligatorio: si el original no lo dice, decídelo tú y dilo en el resumen |
| `meta.teacher` | opcional: si falta se usa la de la config |
| `language` | lo fija el nivel según `deck.config.json` (`es` para A1–B1, `en` para B2–C2); si no coincide, error |
| `slides` | primera `cover`, última `closing`, como mucho `maxSlides` (20) |
| `keyTerms` | las palabras/expresiones en inglés que se enseñan; cada una debe aparecer en el texto de alguna diapositiva |

Datos de cada layout: `layouts.md`.

## Reglas de contenido

- **Idioma por nivel**: `es` → explicas en español, ejemplos y vocabulario en inglés; `en` → todo en inglés. El inglés, siempre correcto.
- **Densidad**: ≤ 6 viñetas por diapositiva y ≤ 12 palabras por viñeta (recomendado; el validador corta en 20). Si sobra texto, parte en dos diapositivas, no lo apelotones.
- **Participación**: al menos 1 ejercicio (`exercise` o `quiz`) cada ~4 diapositivas de teoría. Mezcla tipos (`match`, `gap`, `choice`, `speak`…), no repitas el mismo tres veces seguidas.
- **Ejercicios con cuerpo**: 3–6 ítems por ejercicio (1–2 se ven vacíos en el proyector); `match` 4–8 parejas.
- **Respuestas al final**: todas las soluciones van en diapositivas `answers` justo antes de `closing` (cada respuesta sale con un clic). Una `answers` aguanta ~30 líneas: si hay muchos ejercicios, usa dos `answers` desde el principio.
- **Estructura base** (adáptala al tema): `cover` → (`section`) → presentación/qué es (`text`) → vocabulario o regla (`vocab`/`grammar`/`table`) → `examples` → ejercicios (intercalados cada ~4 de teoría) → `quiz` → `answers` → `closing`.
- **Imágenes**: como mucho `maxImages` (8) en todo el plan. Úsalas donde ayudan a recordar (vocabulario, portada), no de adorno. `{"prompt": ...}` en **inglés**, describiendo la escena concreta ("two people shaking hands and smiling at a party"); el estilo lo añade la config, no lo repitas. Nunca pidas texto dentro de la imagen. Reutiliza imágenes útiles del original con `{"file": ...}`.
- **`keyTerms`**: todo término que se enseña; el validador comprueba que cada uno aparece en alguna diapositiva. En mejora, deben incluir **todos** los del original (puedes añadir, nunca quitar).
- **Animaciones**: las pone el motor (una secuencia de clic por diapositiva, transición `fade`, `morph` en `cover`/`section`). Solo toca `anim`/`transition` si el usuario lo pide.
- **Nada de texto en imágenes**: todo texto va en campos del plan para que sea editable.

## Resumen para el usuario (paso 5)

```
Presentación: <tema> · Clase <n> · <módulo> · <nivel> (<idioma>)
Diapositivas (<n>): 1 portada · 2–3 vocabulario · 4–6 gramática · ...
Ejercicios: <tipos>   Imágenes: <n> (<n> nuevas, <n> de caché)
Cambios respecto al original: <lista corta>   (solo en mejora)
Avisos: <líneas "Aviso:" del build, vídeos sin enlace, nivel decidido por mí…>   (si hay)
Preview: media/output/<N>/<N>_preview.png
¿Exporto así o cambio algo?
```
Si no hay módulo, quita ese tramo de la primera línea. Los números de imágenes salen de la línea `== imágenes ==` del preview.

## Checklist antes del preview

- [ ] `validate <N>` → OK
- [ ] Primera `cover`, última `closing`, ≤ `maxSlides`
- [ ] `language` coherente con el nivel; `module` solo si se conoce
- [ ] ≤ 6 viñetas y ≤ 12 palabras por viñeta (salvo excepción justificada)
- [ ] Un ejercicio o quiz cada ~4 diapositivas de teoría; ejercicios de 3–6 ítems
- [ ] Todos los ejercicios con respuesta en `answers` (ninguna con más de ~30 líneas); `speak` fuera de `answers`
- [ ] Imágenes ≤ `maxImages`, prompts en inglés que describen la escena
- [ ] `keyTerms` completos (en mejora: todos los del original) y cada uno visible en alguna diapositiva
- [ ] Inglés correcto, tono según `brand.md`
- [ ] Preview mirado con Read: nada cortado, vacío o fuera de sitio
