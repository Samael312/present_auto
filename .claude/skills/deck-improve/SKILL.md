---
name: deck-improve
description: Mejora una presentación de clase existente (.pptx o .pdf, propia, de terceros o exportada de Canva) de la profe de inglés y la rehace en el estilo de la plataforma (o en su plantilla) como .pptx editable con animaciones + .pdf, sin perder contenido. Uso: /deck-improve media/input/<archivo> [--plantilla <plantilla.pptx|.potx>] [nivel A1–C2] [clase N]
---

# deck-improve: rehacer una presentación existente

Carga `deck-base` (flujo, reglas, resumen, checklist) y lee su `brand.md` y `layouts.md`. Esta skill dice cómo llegar al plan; el resto es el flujo de `deck-base`.

Regla de oro: **mejorar sin perder**. Puedes reorganizar, reescribir, partir y añadir; nunca quitar contenido didáctico del original.

## 1. Extraer

```
.venv\Scripts\python -m engine extract "media/input/<archivo>" [--name <N>]
```
Sin `--name`, `<N>` sale del nombre del archivo (espacios → `_`; p. ej. `English Idioms.pdf` → `English_Idioms`). Usa ese mismo `<N>` para el plan: `decks/<N>.deck.json`.

Deja en `media/work/<N>/`:
- `content.json`: por página `texts` (con `level` de jerarquía, tamaño y negrita), `tables`, `images` (archivos `img_..png` extraídos), `imageOnly`; y `keyTerms` candidatos (palabras en inglés, negritas, títulos, frases cortas entre comillas).
- `page_NN.png`: cada página renderizada.

## 2. Leer y mirar (todas las páginas)

- Lee `content.json` entero.
- **Mira cada `page_NN.png` con Read**, no solo las `imageOnly`: diseño, jerarquía, densidad, qué imagen acompaña a qué texto.
- Anota: tema, nivel y módulo si aparecen (portada, título, pie), número de clase, qué es teoría, qué es actividad, qué imágenes valen la pena.

### Páginas `imageOnly: true`

Son páginas cuyo texto es una imagen (típico de PDF de Canva). `content.json` no trae su texto: **transcríbelo mirando el PNG** (sin OCR) y recréalo con layouts nativos. Nunca pegues la imagen de la página.

| Lo que ves en el PNG | Lo que pones en el plan |
|---|---|
| Tabla (p. ej. 11 idioms con significado) | `table` editable con el mismo contenido (> 12 filas → dos `table`) |
| Ficha/worksheet de terceros ("Idiom Matching", unir con flechas, elegir) | ejercicio nativo con su contenido: `match`, `choice`, `gap`… (editable y sin problemas de autoría) |
| Captura de vídeo o juego sin enlace (p. ej. emojis para adivinar idioms) | actividad nativa equivalente (p. ej. `quiz` con `emoji`) y **avísalo en el resumen**: "el original tenía un vídeo sin enlace; lo cambié por <actividad>" |
| Foto decorativa ("Thanks", fondo) | se descarta, o ilustración nueva si el layout la pide |

Todo término en inglés que transcribas de una página imagen (idioms, palabras de la tabla, de las fichas) va también a `keyTerms`.

## 3. Datos que faltan y modo

- **Nivel**: si el usuario no lo dio y el original no lo dice, decídelo tú por el contenido (vocabulario, complejidad) y dilo en el resumen ("nivel B1 decidido por mí"). `language` sale del nivel (`deck.config.json`).
- **Módulo**: si no aparece, omite `meta.module` (no lo inventes).
- **Clase**: la que diga el usuario o el original; si no hay ninguna, pon `1` y dilo en el resumen.
- **Modo**:
  - Sin plantilla → `"mode": "retocar"`, `"template": null` (estilo de la plataforma).
  - Con plantilla (`--plantilla` o el usuario la menciona) y **sin modo indicado** → **pregunta y espera**:
    ```
    Me diste una plantilla (<archivo>). ¿Cómo la uso?
      1. retocar: estilo de la plataforma (ignoro la plantilla)
      2. homogeneizar: tu plantilla (fondo, colores y fuentes de tema) con el contenido mejorado
    ```
  - `homogeneizar` → `"mode": "homogeneizar"`, `"template": "media/input/<...>/plantilla.potx"` (ruta desde la raíz del repo; debe existir). El build fuerza 16:9 y avisa si la plantilla era de otro tamaño.

## 4. Escribir el plan

`decks/<N>.deck.json` con `"source": {"file": "media/input/<archivo>", "kind": "pdf"|"pptx"}` y las reglas de `deck-base`:
- **Reorganiza en la estructura base** cuando encaja (portada → qué es → contenido → ejemplos → ejercicios → quiz → respuestas → cierre). Si `deck-router` ya aprobó una estructura, úsala.
- **Reescribe para claridad**: viñetas cortas, una idea por viñeta, idioma según el nivel.
- **Divide** las diapositivas densas (más de 6 viñetas, tablas de > 12 filas, listas largas de idioms → varios `vocab`/`examples`).
- **Añade ejercicios y respuestas** si faltan (uno cada ~4 de teoría, 3–6 ítems cada uno), con el contenido del original. Las actividades del original (p. ej. "crea frases", "discussion prompt") pasan a `speak`/`translate`/`gap`…
- **Imágenes**: conserva las útiles del original con `{"file": "media/work/<N>/img_06_1.png"}`; genera ilustraciones nuevas (`prompt` en inglés) solo donde ayudan; total ≤ `maxImages`.
- **`keyTerms`** ⊇ todos los `keyTerms` de `content.json` (copia la lista tal cual) **más** los que transcribiste de páginas imagen. Cada uno debe aparecer en el texto de alguna diapositiva.
  - Las frases cortas entre comillas del original entran como `keyTerms` obligatorios. Si alguna parece ruido (no es contenido de clase), igualmente tiene que aparecer en alguna diapositiva (p. ej. como ejemplo o en un `examples`). No la borres de `keyTerms` ni del contenido: el validador lo marca como error.
- `≤ maxSlides` (20), contando que el build puede añadir `credits` si usas imágenes de Openverse.

## 5. Validar, preview, pausa, exportar

Sigue `deck-base` **desde el paso 2** (validar). `validate` compara con los `keyTerms` del original: si dice `falta '<término>' del original` o `'<término>' no aparece en el texto de ninguna diapositiva`, añádelo al plan (nunca lo quites del original).

En el resumen, la línea **"Cambios respecto al original"** es obligatoria: qué reorganizaste, partiste, añadiste (ejercicios, respuestas, ilustraciones), qué recreaste desde páginas imagen y qué descartaste (fotos decorativas). Añade en **Avisos** los vídeos sin enlace, el nivel/clase decididos por ti y las líneas `Aviso:` del build.
