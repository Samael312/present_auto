---
name: analyze-reference
description: Analiza presentaciones de referencia (.pptx/.pdf en media/reference/) y propone cómo afinar el estilo de las presentaciones de clase de la profe de inglés (paleta, fuentes, layouts, densidad, tipos de actividad). No cambia nada sin un "sí". Úsala cuando el usuario añade referencias o pide "aprende de estas presentaciones". Uso: /analyze-reference [archivo | todos]
---

# analyze-reference: aprender de presentaciones de referencia

No cambia nada sin un "sí". Mira, compara con lo que ya hacemos, propone y espera.

## 0. Qué presentaciones y de quién
- Lista `media/reference/` (puede tener una subcarpeta por autor: `media/reference/<autor>/<archivo>`) y lee `.claude/skills/deck-base/references.md` (registro de lo ya analizado).
- Analiza las que el usuario nombró; si no nombró ninguna, solo las que no están en el registro.
- Si no se sabe de quién es (archivo suelto en la raíz), pregúntalo: lo que se toma de otro autor son **ideas** (estructura, tipos de actividad, densidad), no su identidad (logo, nombre, frases firma, calco de su diseño).

## 1. Extraer
```
.venv\Scripts\python -m engine extract "media/reference/<autor>/<archivo>" --name ref_<slug>
```
Deja `media/work/ref_<slug>/content.json` (textos con tamaño y negrita, tablas, imágenes) y `page_NN.png`.

## 2. Mirar
Lee `content.json` y **todas** las `page_NN.png` (Read). Anota, con evidencia (archivo + página):

| Qué | Dónde mirar | Lo comparas con |
|---|---|---|
| Paleta: fondo, color principal, acentos, texto | PNG | `engine/theme.py` (`_COLORS`, `bg_gradient`), `brand.md` → Visual |
| Fuentes: títulos/texto, peso, tamaños | PNG + `size`/`bold` de `content.json` | `theme.py` (`display_font`, `body_font`) |
| Estructura: orden de bloques, portada, cierre | secuencia de páginas | "Estructura base" de `deck-base` |
| Layouts: tarjetas, tablas, fórmulas, chips | PNG | `layouts.md` y `engine/layouts/` |
| Densidad: viñetas por página, palabras por viñeta | `content.json` | reglas de densidad de `deck-base` |
| Actividades: tipos, frecuencia, cómo se dan las respuestas | PNG | `exercise.kind`, regla "1 cada ~4" |
| Cosas que no tenemos (layout nuevo, tipo de ejercicio nuevo) | PNG | nada: "requiere código" |

Un patrón visto en 2+ presentaciones es firme; visto en 1 es "a confirmar".

## 3. Proponer y esperar
```
Analizadas: <archivos> (<autor>)
Ya lo hacemos igual: <lista corta>
Cambios propuestos:
  1. <archivo>: <cambio concreto, con valor> — evidencia: <archivo> pág. <n>
  2. ...
Requiere código (no lo aplico sin tu ok): <idea> — <qué habría que hacer>
¿Aplico cuáles?
```
**Para y espera.** Aplica solo los números que el usuario apruebe.

## 4. Aplicar
- `brand.md`: tono, títulos, cierres, estilo visual **como patrón, en la voz de la profe**. Nunca copies frases textuales de otro autor.
- `engine/theme.py`: colores, fuentes, degradado medidos. Si cambias fuentes, sus TTF (OFL) van a `assets/fonts/` y hay que instalarlas (`verify`).
- `deck-base/SKILL.md`: reglas de densidad, estructura o actividades, solo si cambian para todas las presentaciones.
- Layout o tipo de ejercicio nuevo: es código. Sigue el patrón de `engine/layouts/` (+ `LAYOUT_RULES` en `engine/schema.py` + tests) y añádelo a `layouts.md`.

## 5. Comprobar y cerrar
1. Si tocaste `theme.py` o un layout: `.venv\Scripts\python -m engine preview <N>` con un deck existente (`ls decks/`) y compara la hoja con las páginas de la referencia (Read de ambas).
2. `.venv\Scripts\python -m pytest engine/tests -q`.
3. Añade cada presentación a `references.md` (fecha, archivo, autor, qué se tomó; lo no aprobado en "Pendiente / a confirmar").
4. Borra `media/work/ref_<slug>/`.
5. Lista los archivos cambiados y propone el mensaje de commit (los commits los hace el usuario).
