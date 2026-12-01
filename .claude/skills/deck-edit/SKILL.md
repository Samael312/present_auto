---
name: deck-edit
description: Aplica un cambio pedido por el usuario a una presentación de clase ya planificada (decks/<N>.deck.json) tocando solo las diapositivas afectadas, y vuelve a validar, hacer preview y esperar el "sí" antes de exportar. Uso: /deck-edit <N> "<cambio>" (p. ej. /deck-edit English_Idioms "slide 5 menos texto")
---

# deck-edit: cambios sobre un deck existente

Carga `deck-base` (flujo, reglas, resumen, checklist) y lee su `brand.md` y `layouts.md`.

## 1. Entender el cambio

- Lee `decks/<N>.deck.json`. Si no existe, lista `decks/` y pregunta cuál es.
- "slide 5", "la diapositiva 5" = posición **contando desde 1** como en PowerPoint → `slides[4]`. Ojo: si el `.pptx` tiene una diapositiva `credits` (la añade el build), no está en el plan; cuenta sobre el plan y, si hay duda, mira `media/output/<N>/preview/` (Read) para ver cuál es.
- Si el cambio es ambiguo ("más bonito", "cámbialo"), pregunta qué quiere antes de tocar nada.

## 2. Editar solo lo afectado

- Toca **solo** las diapositivas que pide el cambio (y las que dependen de ellas: si cambias un ejercicio, revisa su `answers`; si quitas un término, revisa `keyTerms`).
- **No cambies los `prompt`/`search` de imagen salvo que el usuario lo pida**: las imágenes están en caché por prompt; cambiar una coma regenera la imagen (tiempo y coste) y puede salir distinta.
- Cambios típicos:
  - "menos texto" → acorta viñetas o parte la diapositiva en dos.
  - "otra imagen" → cambia el `prompt` de esa imagen (solo esa).
  - "más ejercicios" → añade `exercise` con `id` nuevo y su referencia en `answers`.
  - "sin animación" → `"anim": false` en esa diapositiva.
  - "nivel B2" → `meta.level` y `language` coherentes (y reescribir explicaciones al idioma nuevo: avisa de que es un cambio grande).
- Respeta todas las reglas de `deck-base` (densidad, `keyTerms` del original, `maxSlides`, `maxImages`).

## 3. Validar, preview, pausa, exportar

Sigue `deck-base` **desde el paso 2**: `validate <N>` hasta OK → `preview <N>` → mira la hoja → resumen → **para y espera "sí"** → `export <N>`.

En el resumen, sustituye "Cambios respecto al original" por **"Cambios en esta edición"**: qué diapositivas tocaste y cómo (p. ej. "5: 6 → 4 viñetas; 6: nueva, con la mitad de la 5"), e imágenes regeneradas si las hay.
