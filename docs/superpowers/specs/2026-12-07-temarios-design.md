# Temarios por nivel (A1–C2)

Fecha: 2026-12-07. Estado: borrador para aprobar (varios temarios por nivel ya decidido).
Va después de `2026-12-07-eliminar-design.md` y `2026-12-07-limpiar-design.md`.

## Por qué

El temario A1 lo escribió la profe a mano en Word (`media/input/Temario_Ingles_A1_Integrado.docx`) y de ahí salió el curso con sus 21 presentaciones. Ahora quiere los demás niveles (A2, B1, B2, C1, C2) sin escribirlos ella: que Claude los proponga siguiendo el MCER (CEFR), con el mismo formato que el A1 y sin repetir lo de niveles anteriores. Quiere revisarlos y cambiarlos en la web, pasarlos directo a curso y exportarlos a Word/PDF. También quiere que Claude revise un temario ya hecho (el A1) contra el MCER y diga qué falta, qué sobra y por qué.

## Objetivos

1. Sección nueva **Temarios** en la web: lista de temarios guardados.
2. **Generar** un temario de un nivel:
   - Solo con el nivel: Claude decide módulos, unidades, gramática y vocabulario según el MCER.
   - O con indicaciones de la profe (texto libre y/o campos: nº de módulos, nº de unidades, público, temas obligados).
   - Siempre sin repetir lo cubierto en los temarios **base** que elija la profe (ver "Varios temarios por nivel"). Puede repasar/ampliar algo anterior si el MCER lo pide, diciéndolo.
3. **Editar** a mano en la web (módulos, unidades, título, gramática, vocabulario, añadir/quitar/mover).
4. **Pedir cambios a Claude** con frases ("módulo 3 más vocabulario de viajes").
5. **Revisar con CEFR**: informe guardado con veredicto y sugerencias (falta / sobra / cambiar / reorganizar), cada una con su porqué y dónde; botones **Aplicar / Ignorar** por sugerencia.
6. **Exportar** a Word y PDF con el formato del A1.
7. **Crear curso** desde el temario → el flujo de cursos de hoy (una presentación por clase).
8. **Sincronizar** (opción B): si el temario cambia después de crear el curso, la web avisa en el curso y deja llevar los cambios, solo a clases sin presentación hecha.
9. **Importar** temarios existentes (el A1 en Word) a la sección, y enlazar el curso A1 existente con su temario.

## No objetivos

- Buscar en internet: Claude usa lo que sabe del MCER.
- Otros idiomas distintos del inglés.
- Editar presentaciones ya hechas cuando cambia el temario (las hechas no se tocan nunca).
- Varias personas editando a la vez.

## Anti-objetivos (sería un fracaso aunque funcione)

- Que un cambio del temario toque una presentación ya hecha o su clase en el curso sin avisar.
- Que el A2 repita unidades del A1 sin decirlo.
- Que el Word exportado no se parezca al A1 de la profe.
- Que aplicar una sugerencia de la revisión cambie algo distinto de lo que decía.

## Enfoques considerados

- **A) Temario = archivo propio `decks/<T>.temario.json`** (elegido). Motor Python lo valida y exporta; skill nueva `temario` para Claude; el curso apunta al temario. Limpio y encaja con la sincronización con aviso, la revisión guardada y la exportación. Más código.
- B) Temario = el mismo `course.json` ampliado. Menos archivos, pero editar el temario cambiaría el curso al instante, sin aviso (choca con el objetivo 8) y mezcla dos cosas.
- C) Temario = el Word mismo, reparseado cada vez. Frágil; revisión y sincronización difíciles.

La profe/usuario eligió A.

## Diseño

### Datos: `decks/<T>.temario.json`

```json
{
  "version": 1,
  "name": "Temario_Ingles_A2",
  "level": "A2",
  "variant": "Adultos",
  "base": ["Temario_Ingles_A1"],
  "title": "PROGRAMA DE INGLÉS A2",
  "subtitle": "Temario Integrado: Gramática y Vocabulario por Módulos",
  "intro": "Este documento presenta la distribución curricular completa…",
  "brief": {"texto": "…", "modulos": 6, "unidades": 22, "publico": "adultos", "obligados": ["…"]},
  "modules": [
    {"id": "m1", "title": "Módulo 1: …",
     "units": [
       {"id": "u1", "number": 1, "title": "…", "grammar": "…", "vocabulary": "…"}
     ]}
  ],
  "updated": "2026-12-07T10:00:00Z"
}
```

- `id` de módulo y unidad: estables (no cambian al renumerar ni al mover). La web asigna `m<n>`/`u<n>` nuevos con el siguiente número libre. Sirven para sincronizar con el curso y para que las sugerencias digan dónde.
- `number` de unidad: correlativo dentro del nivel (A2 empieza en 1), se recalcula al mover/quitar.
- `brief`: opcional; lo que pidió la profe al generar (se reusa al regenerar).
- `variant`: opcional, texto corto ("Adultos", "Niños", "Negocios") para distinguir temarios del mismo nivel.
- `base`: nombres de los temarios de niveles inferiores en que se apoya (para no repetir). Cada uno debe existir y ser de nivel menor; como mucho uno por nivel. Puede ir vacío.

### Varios temarios por nivel

- Se permiten varios temarios del mismo nivel (decisión de la profe/usuario), distinguidos por `variant`.
- Al generar, la web muestra un selector por cada nivel inferior con temarios guardados: "Basarse en: A1 → [Temario A1 · Adultos ▾ | ninguno]". Por defecto, el más reciente de cada nivel. Se guarda en `base`.
- La revisión CEFR usa la misma `base` (editable en la vista del temario: "Se basa en…").
- Si un temario base se elimina, se quita de `base` de los que lo usaban y la vista avisa "Se basaba en X, ya no existe".
- Límites como el curso: hasta 40 unidades (`MAX_CLASES`), textos con máximo (título 120, gramática/vocabulario 1500).
- Validación: `python -m engine validate-temario <T>` (nuevo, `engine/temario.py`), mismo estilo de errores que `validate-course`.

### Revisión: `decks/<T>.revision.json`

```json
{"version": 1, "temario_updated": "…", "fecha": "…",
 "veredicto": "Bien cubierto, 2 huecos, 1 de más.",
 "sugerencias": [
   {"id": "s1", "tipo": "falta|sobra|cambiar|reorganizar", "titulo": "There is / There are",
    "porque": "…", "donde": "Módulo 4, tras la Unidad 13",
    "estado": "pendiente|aplicada|ignorada",
    "cambios": [ /* una o varias operaciones, ver abajo */ ]}
 ]}
```

- `cambios` es una lista de operaciones sobre el temario que la web aplica sin Claude, **todas o ninguna**: `anadir_unidad {modulo_id, despues_de_id, unidad}`, `quitar_unidad {unidad_id}`, `editar_unidad {unidad_id, campos}`, `mover_unidad {unidad_id, modulo_id, despues_de_id}`, `anadir_modulo`, `editar_modulo`, `mover_modulo {modulo_id, despues_de_id}`, `quitar_modulo` (solo si vacío). Así "Aplicar" hace exactamente lo que dice la sugerencia.
- **Reorganizar** (pedido por la profe/usuario): si Claude ve que el orden o el reparto no es el mejor (gramática antes de lo que la necesita, módulo muy cargado, unidades que irían mejor juntas), sugiere reordenar unidades, moverlas entre módulos, partir o juntar módulos. Es una sola sugerencia con varias operaciones y un porqué; la web muestra el antes → después (lista corta de qué se mueve a dónde).
- Si el temario cambió después de la revisión (`temario_updated` distinto) y una operación ya no encaja (id que no existe), esa sugerencia muestra "Ya no se puede aplicar" y solo deja Ignorar. Aviso arriba: "El temario cambió desde esta revisión. [Volver a revisar]".
- Para A2+ la revisión también compara con niveles anteriores guardados (repeticiones y huecos).

### Claude: skill nueva `.claude/skills/temario/SKILL.md`

Tres modos, cada uno con su prompt en `web/prompts.js` (mismo patrón que hoy: datos de la profe dentro de `<datos_profe>`, nunca órdenes):

1. **Generar**: entrada = nivel + `brief` + rutas de temarios de niveles anteriores. Escribe `decks/<T>.temario.json` y corre `validate-temario` hasta OK. Reglas: formato y tono del A1 (título de unidad corto en español, gramática con ejemplos en inglés entre paréntesis, vocabulario con ejemplos en inglés), módulos temáticos de 2–5 unidades, progresión gramatical del MCER para ese nivel, no repetir.
2. **Cambiar**: entrada = temario + frase de la profe. Edita solo lo afectado, conserva ids, valida.
3. **Revisar**: entrada = temario + niveles anteriores. Escribe `decks/<T>.revision.json` (sugerencias con `cambio` aplicable). No toca el temario.

Corre como trabajo de fondo con `jobs.correrClaude`, igual que estructurar un deck: progreso en la vista, cola si hay otro trabajo, aviso de Windows al acabar.

No hay pausa de aprobación de Claude: el resultado ya es editable en la web y nada se crea hasta "Crear curso".

### Exportar: `python -m engine export-temario <T>`

- `.docx` con `python-docx` (dependencia nueva en `engine/requirements.txt`), copiando el A1: título, subtítulo, párrafo de intro; por módulo un encabezado y una tabla de 3 columnas **Unidad | Contenido Gramatical | Vocabulario Integrado** (celda de unidad: "Unidad N" en negrita + título debajo). Fuentes y colores del A1 (leerlos del `.docx` original al construir).
- `.pdf`: Word por COM (`pywin32`, ya está), como PowerPoint en `engine/office.py`. Si Word no está → error claro "Necesito Word para el PDF; el Word sí está listo".
- Salida: `media/output/Temarios/<T>/<T>.docx` y `.pdf`. Descarga desde la web.

### Importar: `python -m engine import-temario <archivo> [--name T] [--level A1]`

- Reusa `engine/outline.py` (ya reconoce la tabla del A1) y separa gramática/vocabulario por columnas (hoy los junta en `notes`). Lee título, subtítulo e intro.
- En la web: botón "Importar desde Word/PDF" en la sección (subida igual que el esquema de curso), y luego abre el editor.
- Para el A1 actual: importar `Temario_Ingles_A1_Integrado.docx` y **enlazar** el curso `Temario_Ingles_A1_Integrado` existente (unidad `u<N>` ↔ clase `N`; se guarda el enlace en el curso, ver abajo). Botón "Enlazar con un curso" en el temario cuando el nivel tiene un curso sin temario y las clases casan por número y tema.

### Curso desde temario y sincronización

- "Crear curso" construye las clases del curso a partir del temario, con el mismo formato que el curso A1 de hoy:
  `class = number`, `topic = title`, `module = "Unidad N"`, `group = título del módulo`,
  `notes = "Contenido Gramatical: <grammar> Vocabulario Integrado: <vocabulary>"`, y `unit_id = id`.
  Abre el editor de esquema de hoy (`esquema.js`) ya relleno, con nivel fijado, y sigue el camino de `/api/cursos` con `items`.
- El curso guarda `source: {"kind": "temario", "temario": "<T>", "synced": "<updated del temario>"}`; `engine/course.py` acepta `unit_id` y ese `source` (validación).
- **Aviso**: la vista del curso compara `synced` con `updated` del temario. Si difieren, banner: "El temario cambió: 1 unidad nueva, 1 quitada, 2 cambiadas. [Ver cambios]".
- **Ver cambios**: lista por `unit_id` — nueva / quitada / cambiada (tema, notas, módulo, número). Cada cambio que afecta a una clase **con presentación hecha** (cualquier fase con `.deck.json`) sale en gris "ya hecha, no se toca". "Llevar cambios" aplica el resto al `.course.json`, actualiza `synced` y corre `validate-course`.
  - Quitar una clase sin hacer: sale del curso. Una hecha nunca sale por sync.
  - Renumerar: solo clases sin hacer; si choca con el número de una hecha, se mantiene el número viejo y se avisa.
- Si se borra el temario (eliminar, ver spec de eliminar: se añade "temario" a lo que se puede eliminar), el curso queda como hoy, sin aviso.

### Web

- Menú lateral: **Temarios** (`#/temarios`) entre "Crear" y "Mis presentaciones".
- **Lista**: ficha por temario (nivel grande, título, nº módulos/unidades, fecha, "Curso: X" si tiene). Botones arriba: "Nuevo temario", "Importar desde Word/PDF".
- **Nuevo temario**: nivel (A1–C2, obligatorio), variante (opcional; si ya hay uno de ese nivel sin variante, la pide), selectores "Basarse en" por nivel inferior, y "Indicaciones (opcional)": nº módulos, nº unidades, público, temas obligados (uno por línea), texto libre. Muestra qué niveles anteriores tendrá en cuenta. Botón "Generar".
- **Vista del temario** (`#/temario/<T>`):
  ```
  Temario A2 · 6 módulos · 22 unidades        [Exportar Word] [Exportar PDF]
  [Crear curso]  [Revisar con CEFR]  [Pedir cambio a Claude]  [⋯ Eliminar]

  Título / subtítulo / intro (editables)
  ┌ Módulo 1: … ──────────────────────── [Añadir unidad] [↑↓] ┐
  │ 1  Título           Gramática…        Vocabulario…  [⋯]   │
  └───────────────────────────────────────────────────────────┘
  [Añadir módulo]                                   [Guardar]

  Revisión CEFR (si hay) — veredicto + sugerencias Aplicar/Ignorar
  ```
  - Edición: guarda con botón "Guardar" (y aviso al salir con cambios sin guardar). `PUT /api/temarios/<T>` valida en servidor y actualiza `updated`.
  - Mientras Claude trabaja en el temario, editor en solo lectura con el progreso (como deck).
- API nueva (en `web/rutas.js`, lógica en `web/flujo.js` o módulo nuevo `web/temarios.js`):
  `GET /api/temarios`, `POST /api/temarios` (generar), `POST /api/temarios/importar`, `GET/PUT /api/temarios/<T>`, `POST /api/temarios/<T>/cambio`, `POST /api/temarios/<T>/revisar`, `POST /api/temarios/<T>/sugerencias/<id>` (`{accion: aplicar|ignorar}`), `POST /api/temarios/<T>/exportar` (`{formato: docx|pdf}`), `GET /api/temarios/<T>/archivo/<docx|pdf>`, `POST /api/temarios/<T>/curso` (datos para el editor), `POST /api/temarios/<T>/enlazar` (`{curso}`), `GET /api/cursos/<C>/sync`, `POST /api/cursos/<C>/sync`.
- Estado del trabajo de Claude por temario: `decks/<T>.estado.json` + `.log` como los decks (ya ignorados por git), con fases `generando | cambiando | revisando | listo | error`.
- Pendientes: un temario generado/revisado por Claude cuenta como pendiente hasta abrirlo.

### Nombres

`Temario_Ingles_<NIVEL>[_<Variante>]` (`lib.safeName`); si existe, `_2`, `_3`…. La profe puede cambiar el título visible; el nombre de archivo no cambia.

### Pruebas

- pytest: `temario.py` (validar, importar el `.docx` A1 → 6 módulos/21 unidades con gramática y vocabulario separados), export `.docx` (abre y tiene 6 tablas con cabecera correcta), PDF marcado como test de Office (como los de PowerPoint).
- vitest: rutas, aplicar cada tipo de operación de sugerencia, diff de sync (nueva/quitada/cambiada, hechas intocables, choque de numeración), prompts con datos delimitados.

## Decisiones tomadas por mí (revisar)

- Sin búsqueda web; MCER de memoria.
- Numeración de unidades reinicia en cada nivel.
- Guardar con botón, no autoguardado.
- Sin pausa de aprobación tras generar (el editor ya es la revisión).
- PDF por Word; si no hay Word, solo `.docx`.
- Salida en `media/output/Temarios/<T>/`.
- Eliminar temario se suma a la función de eliminar (papelera).
- "Pedir cambio a Claude" guarda la versión anterior en `decks/<T>.temario.prev.json` y la vista ofrece "Deshacer último cambio de Claude".

## Para el constructor

Estilos, componentes del editor, nombres internos de funciones, formato exacto del progreso, texto de mensajes.
