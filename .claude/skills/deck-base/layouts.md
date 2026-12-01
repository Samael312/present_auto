# Layouts: qué muestra cada uno y su `data` exacto

> Fuente de verdad: `engine/schema.py` (`LAYOUT_RULES`, `EXERCISE_KINDS`). Si este archivo y el código no coinciden, gana el código: corre `validate` y obedece sus mensajes.

Lienzo 16:9. Todo sale como forma/texto nativo de PowerPoint (editable). El texto se ajusta solo bajando el tamaño hasta un mínimo; si aun así no cabe, el build da error y **tú partes la diapositiva en dos** en el plan.

## Campos comunes (cualquier diapositiva)

| Campo | Valor | Para qué |
|---|---|---|
| `layout` | uno de los de abajo | obligatorio |
| `anim` | `true` / `false` | `false` = sin animación de entrada |
| `transition` | `"fade"` / `"morph"` / `"none"` | `morph` **solo** en `cover` y `section` |

**Imágenes** (`image`, donde se permite): exactamente una de estas claves.
- `{"prompt": "<escena en inglés>"}` → se genera (OpenAI `gpt-image-2`). Describe **solo la escena** ("a girl holding an umbrella in heavy rain"); el estilo lo añade `deck.config.json`. Nada de texto dentro de la imagen.
- `{"search": "<consulta en inglés>"}` → Openverse (ilustraciones con licencia libre; si exige atribución, el build añade `credits`).
- `{"file": "media/work/<N>/img_06_1.png"}` → imagen del original (o propia). El archivo debe existir.

Todas las imágenes del plan (incluidas las de `vocab.items[].image`) cuentan para `maxImages` (config, 8 por defecto).

---

## `cover` — portada
Sin campos obligatorios: muestra `meta.topic` grande, chips con `Clase <class>`, `meta.module` (si existe) y nivel MCER, y `meta.teacher` (si falta, la de la config).
- Opcional: `image`.
```json
{"layout": "cover", "image": {"prompt": "a cartoon cloud raining cats and dogs over a city"}}
```

## `section` — separador de bloque
- Obligatorio: `title`. Opcional: `subtitle`.
```json
{"layout": "section", "title": "Idioms with animals", "subtitle": "Expresiones con animales"}
```

## `text` — título + viñetas
- Obligatorio: `title`, `bullets` (**1–6** textos). Opcional: `image` (va a la derecha).
- Máximo **20 palabras por viñeta** (error del validador); lo recomendado son ≤ 12.
```json
{"layout": "text", "title": "What is an idiom?", "bullets": ["Una frase con significado figurado.", "No se traduce palabra por palabra.", "Example: It's raining cats and dogs."]}
```

## `vocab` — tarjetas de vocabulario
- Obligatorio: `title`, `items` (**2–6**). Cada ítem: `word` (obligatorio), `hint` (opcional: traducción o pista), `image` (opcional; sin imagen sale una forma de color con la inicial).
- Cada tarjeta aparece con un clic.
```json
{"layout": "vocab", "title": "Weather idioms", "items": [
  {"word": "under the weather", "hint": "un poco enfermo", "image": {"prompt": "a sick child in bed with a thermometer"}},
  {"word": "a storm in a teacup", "hint": "mucho ruido y pocas nueces"}
]}
```

## `grammar` — regla + fórmula
- Obligatorio: `title`, `rule` (texto), `formula` (**1–5** bloques de color, cada uno un texto corto). Opcional: `notes` (**0–4** textos).
```json
{"layout": "grammar", "title": "¿Cuándo se usa?", "rule": "Para acciones terminadas en el pasado.", "formula": ["Sujeto", "verbo + ed", "complemento"], "notes": ["Verbos irregulares: ver tabla."]}
```

## `table` — tabla nativa
- Obligatorio: `title`, `header` (**2–4** columnas), `rows` (**1–12** filas). Cada fila = lista de textos con **tantas celdas como `header`**.
- Más de 12 filas → dos diapositivas `table` (repite el `header`).
```json
{"layout": "table", "title": "Common idioms", "header": ["Idiom", "Meaning"], "rows": [["Break the ice", "Romper el hielo"], ["A piece of cake", "Pan comido"]]}
```

## `examples` — frases de ejemplo
- Obligatorio: `title`, `items` (**1–6**). Cada ítem: `en` y `es` (los dos obligatorios).
- `en` va destacado. `es` se muestra solo en decks `language: "es"`; en decks `en` rellénalo igual (traducción), no se ve.
```json
{"layout": "examples", "title": "Examples", "items": [{"en": "Don't worry, the test was a piece of cake.", "es": "Tranquilo, el examen fue pan comido."}]}
```

## `exercise` — actividad del alumno
- Obligatorio: `kind`, `id` (único en el deck; lo usan las `answers`), `title`. Opcional: `instructions`.
- Límites del cuerpo: `items` **1–6**, `pairs` **2–8**, `prompts` **1–4**.
- **Recomendado: 3–6 ítems.** Con 1–2 ítems la diapositiva queda vacía en el proyector.
- Todo ejercicio con respuesta (todos menos `speak`) debe aparecer en alguna `answers`.

| `kind` | Cuerpo | Cada elemento |
|---|---|---|
| `gap` | `items` | `{"q": "texto con ___", "a": "respuesta"}` |
| `choice` | `items` | `{"q": "...", "options": [2–4 textos], "a": <índice desde 0>}` |
| `match` | `pairs` | `{"left": "...", "right": "..."}` (se barajan solos en pantalla) |
| `order` | `items` | `{"words": [≥ 2 palabras en el orden correcto]}` (se desordenan solas) |
| `translate` | `items` | `{"q": "frase a traducir", "a": "traducción"}` |
| `truefalse` | `items` | `{"q": "afirmación", "a": true \| false}` |
| `speak` | `prompts` | texto (pregunta para hablar); **sin respuesta**, no va en `answers` |

```json
{"layout": "exercise", "kind": "gap", "id": "ex1", "title": "Complete", "instructions": "Completa con el idiom.", "items": [
  {"q": "The exam was a piece of ___.", "a": "cake"},
  {"q": "Let's break the ___ with a game.", "a": "ice"},
  {"q": "I feel under the ___ today.", "a": "weather"}
]}
{"layout": "exercise", "kind": "choice", "id": "ex2", "title": "Choose", "items": [
  {"q": "'Spill the beans' means…", "options": ["cook", "tell a secret", "fall"], "a": 1}
]}
{"layout": "exercise", "kind": "match", "id": "ex3", "title": "Match the idioms", "pairs": [
  {"left": "Break the ice", "right": "start a conversation"},
  {"left": "Bite the bullet", "right": "do something difficult"}
]}
{"layout": "exercise", "kind": "order", "id": "ex4", "title": "Order the words", "items": [{"words": ["It's", "raining", "cats", "and", "dogs"]}]}
{"layout": "exercise", "kind": "translate", "id": "ex5", "title": "Translate", "items": [{"q": "Fue pan comido.", "a": "It was a piece of cake."}]}
{"layout": "exercise", "kind": "truefalse", "id": "ex6", "title": "True or false?", "items": [{"q": "'Kick the bucket' means to play football.", "a": false}]}
{"layout": "exercise", "kind": "speak", "id": "ex7", "title": "Let's talk", "prompts": ["When did you last feel under the weather?", "Which idiom do you like most? Why?"]}
```

## `quiz` — una pregunta grande
- Obligatorio: `id`, `question`, `options` (**2–4**), `a` (índice desde 0). Opcional: `emoji` (se muestra grande, p. ej. "🐱🐶🌧️" para adivinar un idiom).
- Va en alguna `answers` como cualquier ejercicio.
```json
{"layout": "quiz", "id": "q1", "question": "Which idiom is this?", "emoji": "🐱🐶🌧️", "options": ["Raining cats and dogs", "Under the weather", "Break the ice"], "a": 0}
```

## `answers` — soluciones al final
- Obligatorio: `refs` (**al menos 1** `id` de ejercicio o quiz; nunca un `speak`).
- Cada respuesta aparece con un clic. Caben **~30 líneas** por diapositiva (un ítem = una línea; un `match` de 8 parejas = 8 líneas): si te acercas, reparte las `refs` en **dos** `answers` seguidas desde el principio.
```json
{"layout": "answers", "refs": ["ex1", "ex2", "ex3"]}
```

## `closing` — cierre (siempre la última)
- Obligatorio: `title`. Opcional: `text`.
```json
{"layout": "closing", "title": "Great job!", "text": "See you next class."}
```

## `credits` — créditos de imágenes (automático)
- Obligatorio: `items` (textos). **No lo escribas nunca:** el build lo inserta solo antes de `closing` cuando una imagen de Openverse exige atribución. Puede sumar una diapositiva al total.
