# Limpiar recursos muertos

Fecha: 2026-12-07. Estado: aprobado.

## Por qué

El proyecto acumula copias, temporales e imágenes que nadie usa (~400 MB). El código está limpio: lo que parece sin uso se usa en tests o se arma en tiempo real (clases CSS `fase-…`, `estado-…`, `log-…`, `toast-…`).

## Limpieza de hoy (aprobada por la profe/usuario)

Todo a la papelera de Windows:

| Qué | Motivo |
|---|---|
| `media/input/Temario_Ingles_A1_Integrado_2.docx`, `_3.docx` | copias exactas (mismo md5) del original |
| `decks/Temario_Ingles_A1_Integrado_2.course.json` | mismo curso que `Temario_Ingles_A1_Integrado` (21 clases idénticas); queda el original, que es el que da nombre a la carpeta de salida |
| `media/output/Temario_Ingles_A1_Integrado.zip` (221 MB) | zip hecho a mano; la web no lo usa |
| `media/work/*` (menos `.gitkeep`) | temporales; `extract`/`build` los rehacen |
| `media/cache/images/<key>.png/.json` que ninguna presentación usa | se calcula la clave (`images._key`) de cada imagen de cada `decks/*.deck.json`; las que no salen se van. Las usadas se quedan (rehacerlas cuesta dinero) |

Al borrar el `.course.json` duplicado, `cursoDe`/`course_of` siguen llevando las clases a `media/output/Temario_Ingles_A1_Integrado/…`: comprobar que la carpeta no se mueve.

Docs de `docs/superpowers/` se quedan (historial).

## Comando para repetirlo

`python -m engine limpiar [--si]`
- Sin `--si`: lista lo que borraría (grupo, ruta, tamaño, total) y no toca nada.
- Con `--si`: lo manda a la papelera.
- Grupos: `media/work/*`; imágenes de caché sin uso; `.estado.json`/`.log` de decks que ya no existen; `.docx/.pdf/.md/.txt` duplicados en `media/input` (mismo contenido; se queda el de nombre más corto).
- No toca: `.deck.json`, `.course.json` (borrar cursos es cosa de la web), `media/output`, `media/reference`, `.gitkeep`.
- Papelera con PowerShell (`Microsoft.VisualBasic.FileIO`), igual que la web. Tests con papelera falsa.

## Para el constructor
Estructura interna del comando, formato exacto de la lista.
