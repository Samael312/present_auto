---
name: deck-router
description: Punto de entrada para hacer una presentación de clase de la profe de inglés. Mira qué entrada te dieron (.pptx/.pdf, guion .md/.txt/.docx, tema o esquema), elige la skill que toca y propone la estructura según la temática (vocabulario, gramática, idioms/expresiones, conversación, lectura). Úsala cuando no sepas por dónde empezar. Uso: /deck-router <archivo o tema>
---

# deck-router: qué hacer con esta entrada

No construye nada por sí sola: clasifica, recomienda, espera tu "sí" y luego sigue con la skill elegida.

## 1. Tipo de entrada

| Entrada | Qué hacer |
|---|---|
| `.pptx` o `.pdf` (propio, de terceros, Canva, PDF solo texto) | **`deck-improve`** |
| `.pptx`/`.pdf` + plantilla `.pptx`/`.potx` | **`deck-improve`** (preguntará retocar u homogeneizar) |
| `.md` / `.txt` (guion), tema libre ("haz una de past simple", bloque `Unidad N`), esquema con varios puntos o unidades | **`deck-create`** (ella distingue guion, tema y curso) |
| Nombre de un curso (`decks/<curso>.course.json`) | **`deck-create`** (retomar el curso) |
| Cambio sobre una presentación ya hecha ("la 5 con menos texto") | **`deck-edit`** |
| Presentaciones para aprender estilo (`media/reference/`) | **`analyze-reference`** |
| `.docx` (Word) | **`deck-create`** (guion o esquema; ver su tabla §1) |
| `.pdf` que el usuario llama guion o esquema | **`deck-create`** |
| Otro formato (`.key`, `.doc` antiguo, imágenes sueltas) | No soportado: pide exportarlo a `.pdf`, `.docx` o `.pptx`. |

Si es `.pptx`/`.pdf`, extrae primero para poder ver el contenido (es el paso 1 de `deck-improve`, no lo repetirás):
```
.venv\Scripts\python -m engine extract "<archivo>" [--name <N>]
```
Lee `media/work/<N>/content.json` y mira algunas `page_NN.png` (Read).

## 2. Temática → estructura

Elige **una** temática principal por lo que domina el contenido:

| Temática | Señales | Estructura propuesta |
|---|---|---|
| Vocabulario | listas de palabras con traducción o dibujo | `vocab` (varias) + `match` + `choice` + `quiz` |
| Gramática | tiempos verbales, "se usa cuando", fórmulas, conjugaciones | `grammar` + `table` + `examples` + `gap` / `order` / `translate` |
| Idioms / expresiones | frase fija + significado + ejemplo | `text` (qué son) + `vocab` o `table` de idioms + `examples` + `match` + `choice` + `quiz` (emojis) + `speak` |
| Conversación | preguntas, diálogos, "discuss", role play | `examples` (frases útiles) + `speak` + `truefalse` |
| Lectura | texto largo, comprensión lectora | `text` (fragmentos cortos) + `vocab` (palabras clave) + `truefalse` + `choice` + `speak` |

Siempre: `cover` primero, `answers` + `closing` al final, un ejercicio cada ~4 diapositivas de teoría (reglas en `deck-base`).

## 3. Recomendar y esperar

Muestra al usuario, corto:
```
Entrada: <archivo> (<pptx|pdf>, <n> páginas<, n solo imagen>)
Temática: <temática> — evidencia: "<cita>" (pág. X), "<cita>" (pág. Y)
Skill: deck-improve<, con plantilla: preguntaré retocar u homogeneizar>
Estructura propuesta: portada → ... → respuestas → cierre (~<n> diapositivas)
¿Sigo así?
```
**Para y espera la respuesta.** Si el usuario cambia temática o estructura, usa la suya.

## 4. Continuar
Carga la skill elegida y síguela. Si es `deck-improve`, empieza **en su paso 2** (el `extract` ya está hecho) usando la estructura aprobada. Si es `deck-create`, la estructura aprobada aquí cuenta como su pausa de estructura: sigue en el paso de escribir el plan.
