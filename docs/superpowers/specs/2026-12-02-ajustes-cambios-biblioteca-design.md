# Ajustes, cambios por diapositiva y biblioteca de fuentes — diseño

Fecha: 2026-12-02. Web local (`web/`, Node + front ES modules) y motor Python (`engine/`).

## Objetivo

1. Manejar mejor los cursos y la web: borrar/renombrar carpetas, modo claro por defecto, panel de Ajustes, "Para continuar" en Crear, UI responsive.
2. Pedir cambios a una clase o a un curso ya creado: generales, por diapositiva y por tandas (varias diapositivas con su cambio cada una, en una sola solicitud), encolados.
3. Biblioteca de fuentes propia (PDF, Word, PPT, TXT/MD, imágenes) clasificada por temática, editable, que se usa primero al crear; internet solo si falta.

Tres bloques independientes, en este orden: 1 → 2 → 3.

## Bloque 1 — Ajustes de la web

### Modo claro por defecto
- Sin elección guardada → claro. El oscuro solo si el usuario lo elige con el botón de tema (se guarda en `localStorage`).
- `style.css`: el bloque `@media (prefers-color-scheme: dark)` deja de aplicarse por sí solo; el oscuro solo con `:root[data-theme="dark"]`. `main.js` deja de mirar `matchMedia`.

### Borrar curso
- Menú "⋯" en la ficha del curso (Mis presentaciones) y en la página del curso → "Borrar curso".
- Confirmación escribiendo el nombre del curso.
- Va a la **Papelera de Windows** (recuperable): `decks/<curso>.course.json`, el `deck.json` de cada clase, sus estados, `media/work/<clase>`, `media/output/<clase>`, `media/output/<Curso>`.
- Rechazado (409, mensaje claro) si alguna clase del curso está trabajando o en cola.
- Papelera vía PowerShell (`Microsoft.VisualBasic.FileIO.FileSystem.DeleteFile/DeleteDirectory` con `SendToRecycleBin`), rutas siempre dentro del repo (se comprueba antes).

### Renombrar curso
- Cambia el título visible (`course.json` → `title`) y renombra `media/output/<carpeta vieja>` a la nueva (`nombreWindows`). El identificador interno (nombre del archivo) no cambia.
- Título vacío, > 120 caracteres o carpeta destino ya existente → 400 con mensaje.

### Crear → "Para continuar"
- Bajo las opciones de Crear: lista de lo que está en marcha o espera (fases pendientes + trabajando + en cola), cursos y clases, con su fase y botón "Continuar" (va a la clase o al curso).
- Orden: primero lo que espera aprobación (más antiguo primero), luego trabajando/en cola.
- Endpoint: `GET /api/continuar` (o ampliar `/api/pendientes` con `?todo=1`).

### Panel de Ajustes
- Nueva sección "Ajustes" en el menú (`#/ajustes`).
- **Presentaciones** (`deck.config.json`): profesora, `maxSlides`, `maxImages`, idioma por nivel, estilo de imagen, proveedor de imagen (openai/openverse).
- **Trabajo** (`web.config.json`, nuevo; valores por defecto si falta): clases por adelantado (0–5, por defecto 2), avisos de Windows (sí/no), modelo por paso (estructura, plan, clasificar documentos; opciones haiku/sonnet/opus).
- **Fuentes** (`web.config.json`): buscar en internet `nunca` | `si_falta` (por defecto).
- Las claves de API **no** se tocan desde la web (siguen en `.env`).
- `GET/PUT /api/ajustes`; validación en servidor (tipos y rangos) antes de escribir; escritura atómica.
- `fondo.js`, `flujo.js` y `prompts.js` leen los valores en cada uso (sin reiniciar).

### Responsive
- ≤ 768 px: menú en barra con scroll horizontal o botón de menú; fichas y clases en una columna; botones apilados; miniaturas a 2 por fila.
- Probado a 375 px y 768 px, sin scroll horizontal.

## Bloque 2 — Cambios por diapositiva

### En una clase (fase `revision` o `listo`)
- La página de la clase muestra las miniaturas con casilla.
- **Cambio general**: cuadro "se aplica a todas las diapositivas".
- **Específicos**: al marcar una o varias, cada marcada tiene su cuadro (con su miniatura). Botón "mismo texto para las marcadas".
- **Una sola solicitud**: "Enviar cambios" junta todo en un mensaje estructurado para Claude:
  ```
  General: <texto>
  Diapositiva 3: <texto>
  Diapositiva 7: <texto>
  ```
  Una sola llamada a Claude; el prompt le pide tocar solo esas diapositivas (más el general). Después, preview nuevo y pausa de aprobación como siempre.
- API: `cambios` acepta `{general?: string, diapositivas?: [{n, texto}]}` además del `{texto}` actual. Validación: n entero 1..nº de diapositivas, textos ≤ 1500, al menos uno no vacío.
- **Cola**: si llega otra tanda con la clase trabajando, se encola (misma cola `en_cola`) y se aplica después sobre el resultado de la primera. Ninguna se pierde. Las tandas quedan apuntadas en `cambios` del estado.
- **Clase ya exportada** (`listo`): vuelve a `revision`; PDF/PPT anteriores siguen descargables hasta aprobar el nuevo (la exportación nueva los reemplaza).

### En un curso
- Cuadro "Cambio para el curso" en la página del curso, con casillas de clases ("todas" por defecto).
- Clases empezadas: se encola el cambio general en cada una; cada una vuelve a `revision`, avisa, y se aprueba una por una.
- Clases sin empezar (`nueva`): el cambio se guarda como nota del curso (`course.json` → `notasCurso: [...]`) y se añade al prompt cuando se generen.
- Las tandas por diapositiva son siempre dentro de una sola clase.

## Bloque 3 — Biblioteca de fuentes

### Subir
- Nueva pestaña "Biblioteca" (`#/biblioteca`). Arrastrar/soltar varios archivos: PDF, DOCX, PPTX, TXT, MD, PNG/JPG/WEBP. Límite por archivo (p. ej. 50 MB). Se copian a `media/biblioteca/archivos/`.

### Procesar (segundo plano, en la cola de la web)
1. **Motor** (`engine library-extract <archivo>`, sin tokens): texto por página (PDF con PyMuPDF; DOCX/PPTX leyendo su XML; TXT/MD tal cual), trozos de ~1500 caracteres con su página.
2. **Clasificar** con el modelo de Ajustes (Haiku por defecto), una llamada por documento con un extracto (inicio + muestras): temática (de la lista actual de temáticas), temas concretos, nivel A1–C2, resumen de 2 líneas. Salida JSON validada. Imágenes: el modelo las lee directamente.
3. **Índice** `media/biblioteca/indice.json`: por documento `{id, archivo, tipo, hash, estado (procesando|listo|error), error?, tematica, temas[], nivel, resumen, editado: {campo: true}, trozos: [{pag, texto}]}`. Trozos guardados aparte si pesan (`media/biblioteca/texto/<id>.json`). Cambia el hash → reprocesar. Borrar → sale del índice.

### Pestaña Biblioteca
- Columnas por temática (Gramática, Vocabulario, Pronunciación, Lectura y escritura, Conversación, Cultura, Otros + las que cree el usuario), con contador. Filtro por nivel y buscador.
- Ficha: nombre, tipo, nivel, temas, resumen, estado.
- **Editar**: temática, temas (etiquetas), nivel, resumen; mover de temática arrastrando. Lo editado a mano queda marcado (`editado`) y reprocesar no lo pisa.
- **Temáticas**: crear, renombrar, borrar (sus documentos pasan a "Otros"). Se guardan en `media/biblioteca/tematicas.json`. La clasificación usa la lista actual.
- Por documento: ver texto extraído, reprocesar, borrar (Papelera).

### Uso al crear
1. **Búsqueda local** (sin tokens) con el tema + notas de la clase: puntúa por coincidencia de temas/nivel y por palabras en los trozos. Los mejores (≤ 8 trozos) van a `media/work/<N>/fuentes.md` con documento y página.
2. Los prompts de estructura y plan dicen: usa `fuentes.md` como base principal.
3. **Internet solo si falta**: si la puntuación no llega al umbral (sin coincidencias claras) y el ajuste es `si_falta`, ese paso de Claude recibe `WebSearch`/`WebFetch` permitidos y se le pide completar y anotar las URL. Si hay suficiente, o el ajuste es `nunca`, quedan denegadas.
4. **Fuentes usadas**: se guardan en el estado de la clase (`fuentes: {docs: [...], webs: [...]}`) y se ven en la página de la clase. No salen en las diapositivas.

## Errores
- Todo error se muestra en español con su causa (como el resto de la web).
- Extracción fallida → documento en estado `error` con el motivo y botón reprocesar.
- Clasificación con JSON inválido → un reintento; si falla, `error`.
- Borrado/renombrado con algo trabajando → 409.

## Pruebas
- vitest: rutas (ajustes, borrar/renombrar, continuar, cambios estructurados, biblioteca), flujo (tandas en cola, cambio de curso a varias clases, notas de curso), búsqueda local (puntuación, umbral, internet permitido/denegado), ajustes (validación).
- pytest: `library-extract` (PDF, DOCX, PPTX, TXT; trozos y páginas).
- Navegador: 375 px y 768 px; modo claro por defecto; biblioteca editable.

## Fuera de alcance
- Editar claves de API desde la web.
- Tandas que mezclen diapositivas de varias clases.
- Referencias dentro de las diapositivas.
