# Ajustes, cambios por diapositiva y biblioteca — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Modo claro por defecto, ajustes editables, borrar/renombrar cursos, "Para continuar", UI responsive, cambios por diapositiva en tandas (clase y curso) y una biblioteca de fuentes clasificada que alimenta a Claude (internet solo si falta).

**Architecture:** Servidor Node CommonJS (`web/*.js`) con rutas en tabla (`web/rutas.js`), flujo de trabajos con cola (`web/flujo.js`), bucle de fondo (`web/fondo.js`); front ES modules (`web/public/*.js`); motor Python (`engine/`). Módulos nuevos: `web/ajustes.js`, `web/biblioteca.js`, `engine/library.py`, vistas `web/public/ajustes.js` y `web/public/biblioteca.js`, `scripts/papelera.ps1`.

**Tech Stack:** Node 22 (sin dependencias), vitest, Python 3 + PyMuPDF + python-pptx + pytest, PowerShell, `claude -p`.

**Spec:** `docs/superpowers/specs/2026-12-02-ajustes-cambios-biblioteca-design.md`

## Global Constraints

- **Nunca `git commit`/`add`/merge/push** (CLAUDE.md del usuario). Los pasos "Commit" de este plan = parar, listar archivos cambiados y proponer el mensaje (termina con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`).
- Textos de la UI y errores en español, cortos, para una profe no técnica.
- Todo lo que escribe la profe va a Claude dentro de `bloqueDatos()` y por stdin, nunca en argumentos.
- Escrituras de JSON con `est.escribirAtomico`.
- Rutas de disco que se borran/renombran: siempre comprobadas dentro de `root` (`path.resolve(x).startsWith(path.resolve(root) + path.sep)`).
- Código con barras invertidas: escribir con Edit/Write, no heredoc de bash.
- Tests: `npm run test:web` (vitest) y `.venv\Scripts\python -m pytest engine/tests -q`.
- Claves de API no se editan desde la web.
- Máximos: texto de cambio por diapositiva ≤ 1500; general ≤ 1500; ≤ 20 diapositivas por tanda; subida biblioteca ≤ 50 MB; temática ≤ 40 caracteres; ≤ 30 temáticas; ≤ 12 temas por documento.

## Review Focus

1. Borrar un curso con una clase en cola o trabajando → 409, nada se borra (test en Task 4).
2. Renombrar a un título cuya carpeta ya existe, o con `..`/`:` → 400 o nombre saneado, nunca fuera de `media/output` (Task 4).
3. Tanda con diapositiva fuera de rango (0, > nº slides, no entero) o todos los textos vacíos → 400 (Task 8).
4. Segunda tanda mientras la primera trabaja → queda en cola y se aplica después con su propio texto (Task 8).
5. Biblioteca vacía o sin coincidencias → `fuentes.md` no se escribe y WebSearch se permite solo si ajuste = `si_falta` (Task 14).

---

## Bloque 1 — Ajustes de la web

### Task 1: Modo claro por defecto

**Files:** Modify `web/public/style.css:28-36`, `web/public/main.js:13-35`. Test `web/front.test.ts`.

- [ ] **Step 1: Test** — en `front.test.ts`:
```ts
it('modo claro por defecto: el oscuro solo con data-theme', () => {
  const css = fs.readFileSync(path.join(__dirname, 'public', 'style.css'), 'utf8');
  expect(css).not.toMatch(/prefers-color-scheme/);
  expect(css).toMatch(/:root\[data-theme="dark"\]/);
  const main = fs.readFileSync(path.join(__dirname, 'public', 'main.js'), 'utf8');
  expect(main).not.toMatch(/prefers-color-scheme/);
});
```
- [ ] **Step 2:** `npx vitest run web/front.test.ts` → FAIL.
- [ ] **Step 3:** Quitar el bloque `@media (prefers-color-scheme: dark)`. En `main.js`: `ponerTema(t)` → oscuro = `t === 'dark'`; clic: `actual = dataset.theme || 'light'`.
- [ ] **Step 4:** test → PASS.

### Task 2: Ajustes (servidor)

**Files:** Create `web/ajustes.js`, `web/ajustes.test.ts`. Modify `web/rutas.js`, `web/prompts.js` (`MODELOS`), `web/flujo.js` (`pasoClaude` modelo), `web/fondo.js` (adelanto, avisos), `web/server.js`, `.gitignore` (añadir `web.config.json`: son preferencias locales).

**Interfaces — Produces:**
- `ajustes.leer(root) → {deck: {...deck.config.json}, web: {adelanto:number, avisos:boolean, modelos:{estructura, plan, clasificar}, internet:'nunca'|'si_falta'}}` con defaults `{adelanto:2, avisos:true, modelos:{estructura:'sonnet', plan:'opus', clasificar:'haiku'}, internet:'si_falta'}`.
- `ajustes.guardar(root, {deck?, web?}) → {ok:true, ajustes} | {ok:false, error}`. Mezcla sobre lo actual, conserva claves desconocidas de `deck.config.json`.
- `ajustes.validar({deck?, web?}) → string[]` (errores con ruta: `deck.maxSlides: entre 5 y 40`).
- Rutas: `GET /api/ajustes` → `leer`; `PUT`… no: **`POST /api/ajustes`** (http.allowed solo admite JSON en POST) → `guardar`, 400 con `error` = errores unidos por `\n`.
- `prompts.MODELOS = ['opus','sonnet','haiku']`.

Reglas de validación: `teacher` texto 1–80; `maxSlides` entero 5–40; `maxImages` entero 0–20; `language.es`/`language.en` arrays de niveles A1–C2, disjuntos y entre los dos cubren los 6; `images.style` texto ≤ 300; `images.provider` `openai|openverse`; `adelanto` entero 0–5; `avisos` boolean; cada `modelos.*` en `MODELOS`; `internet` `nunca|si_falta`.

- [ ] **Step 1: Tests** `web/ajustes.test.ts`: defaults sin `web.config.json`; guardar `{web:{adelanto:3}}` y leer → 3 y resto por defecto; guardar `{deck:{maxSlides:18}}` conserva `animations` y `answers`; `validar({deck:{maxSlides:99}})` → `['deck.maxSlides: entre 5 y 40']`; niveles solapados → error; `modelos.plan:'gpt'` → error. En `rutas.test.ts`: GET 200 con `web.adelanto`; POST inválido → 400.
- [ ] **Step 2:** correr → FAIL.
- [ ] **Step 3:** Implementar. `flujo.pasoClaude`: `modelo = ajustes.leer(root).web.modelos[espera === 'estructura' ? 'estructura' : 'plan']`. `fondo.tick`: `adelantar({adelanto: web.adelanto})`; `revisarCambios` llama `avisar` solo si `web.avisos`. `crearRutas` recibe `ajustes` vía `require` directo (no dep nueva).
- [ ] **Step 4:** `npm run test:web` → PASS (actualizar el test 'Sonnet para la estructura, Opus para el plan' si hace falta: sigue pasando con defaults).
- [ ] **Step 5:** Commit propuesto: `feat(web): ajustes editables (deck.config y web.config)`.

### Task 3: Ajustes (vista)

**Files:** Create `web/public/ajustes.js`. Modify `web/public/index.html` (nav "Ajustes", `<section id="vista-ajustes">`), `web/public/main.js` (ruta `#/ajustes`), `web/public/style.css`. Test `web/front.test.ts` (index tiene `vista-ajustes` y enlace `#/ajustes`).

- Formulario en tres grupos (Presentaciones, Trabajo, Fuentes), botón "Guardar ajustes" → `POST /api/ajustes`, toast "Ajustes guardados." o los errores. Idioma por nivel: 6 selectores (es/en). Modelos: selects haiku/sonnet/opus con texto "más barato ↔ más cuidado".
- [ ] Test → FAIL → implementar → PASS. Verificación en navegador en Task 7.

### Task 4: Borrar y renombrar cursos (servidor)

**Files:** Create `scripts/papelera.ps1`. Modify `web/files.js`, `web/flujo.js`, `web/rutas.js`, `web/server.js`, `web/estado.js` (`tituloDe` usa `course.title`). Tests `web/files.test.ts`, `web/flujo.test.ts`, `web/rutas.test.ts`.

**Interfaces — Produces:**
- `files.carpetaCurso(root, curso) → string` = `path.join(root,'media','output', nombreWindows(c.title || curso))`. `organizarCurso` la usa.
- `files.rutasDeCurso(root, curso) → string[]` existentes: course.json, estado y log del curso, y por clase: deck.json, estado.json, log, `media/work/<deck>`, `media/output/<deck>`; más `carpetaCurso`. Todas dentro de `root`.
- `flujo.borrarCurso(curso, {confirmar}) → {ok,…}`: 400 si `confirmar !== curso`; 409 "Espera: la clase N está trabajando o en cola." si curso o alguna clase en `EN_CURSO` o `en_cola`; si no, `papelera(rutas)` (opt inyectable `papelera`, real = `scripts/papelera.ps1` con env `PAPELERA_RUTAS` = JSON) y devuelve `{ok:true, borrados:n}`.
- `flujo.renombrarCurso(curso, {titulo}) → {ok,…}`: título recortado 1–120 → si no 400; carpeta nueva ya existe y ≠ vieja → 400 "Ya hay una carpeta con ese nombre."; renombra carpeta vieja si existe, escribe `title` en course.json.
- Rutas: `POST /api/cursos/:c/borrar {confirmar}`, `POST /api/cursos/:c/renombrar {titulo}`.
- `papelera.ps1`: lee `$env:PAPELERA_RUTAS` (JSON array), por cada ruta: `[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile/DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin')`; sale 1 si alguna falla.

- [ ] **Step 1: Tests:** `carpetaCurso` con title "Inglés A1: Básico" → `…/Inglés A1 - Básico`; `rutasDeCurso` lista solo existentes y todas dentro de root; borrar con clase `en_cola` → 409 y `papelera` no llamada; confirmar mal → 400; ok → papelera recibe rutas; renombrar mueve la carpeta y `listar` muestra el título nuevo; renombrar a carpeta existente → 400; título `../x` → carpeta saneada dentro de `media/output`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** `npm run test:web` PASS.
- [ ] **Step 5:** Probar `papelera.ps1` a mano con un archivo temporal en el scratchpad (aparece en la Papelera). Commit propuesto: `feat(web): borrar (a la Papelera) y renombrar cursos`.

### Task 5: Borrar y renombrar (vista)

**Files:** Modify `web/public/mis.js`, `web/public/curso.js`, `web/public/ui.js` (`menu(botones)` y `pedirTexto({titulo, texto, valor, si})` modal), `web/public/style.css`.

- Ficha de curso: botón "⋯" (no navega) con "Renombrar" y "Borrar". Página del curso: mismos dos en la `curso-barra`.
- Borrar: modal "Escribe *<nombre visible>* para confirmar" → envía `confirmar: <id>` solo si coincide; toast "Curso enviado a la Papelera." y `ir('#/mis')`.
- Renombrar: `pedirTexto` con el título actual → toast "Curso renombrado."
- [ ] Verificación en navegador (Task 7).

### Task 6: "Para continuar" en Crear

**Files:** Modify `web/estado.js` (`continuar`), `web/rutas.js` (`GET /api/continuar`), `web/public/inicio.js`, `web/public/style.css`. Tests `web/estado.test.ts`, `web/rutas.test.ts`.

**Interfaces:** `est.continuar(root) → item[]` (formato de `listar`) con fases `FASES_PENDIENTES ∪ EN_CURSO ∪ ['en_cola']`, incluye cursos; orden: pendientes más antiguas primero, luego el resto más recientes primero. Cada item `{…, esperaTi: boolean}`.

- [ ] Test: tres decks (revision viejo, planificando, listo) + curso en estructura → devuelve revision, curso (por antigüedad) y luego planificando; nunca el listo. → FAIL → implementar → PASS.
- [ ] Inicio: bajo las opciones, sección "Para continuar" (oculta si vacía): título, "curso · clase n" si aplica, fase, botón "Continuar" a `#/curso/` o `#/deck/`. Se refresca cada 8 s mientras la vista esté viva.

### Task 7: Responsive + verificación del bloque 1

**Files:** Modify `web/public/style.css`, `web/public/index.html` (botón menú si hace falta).

- ≤ 768 px: `body` en columna; `.lateral` arriba como barra con `nav` en fila con `overflow-x:auto`; `.galeria`, `.clases li`, `.fila`, `.botones` a una columna; miniaturas `grid-template-columns: repeat(2, 1fr)`; textos largos con `overflow-wrap:anywhere`.
- [ ] Navegador (Chrome, `resize_window` 375×800 y 768×1000): Crear, Mis presentaciones, curso, clase, Pendientes, Ajustes; `document.documentElement.scrollWidth <= innerWidth` en cada una; tema claro al abrir sin `localStorage`; renombrar y borrar un curso de prueba (copiado del real a un nombre nuevo, nunca el real); "Para continuar" visible.
- [ ] `npm run test:web` PASS. Commit propuesto: `feat(web): modo claro, ajustes, para continuar, borrar/renombrar cursos y responsive`.

## Bloque 2 — Cambios por diapositiva

### Task 8: Tandas en una clase (servidor)

**Files:** Modify `web/prompts.js`, `web/flujo.js` (rama `cambios`), `web/estado.js` (`sanear` de `cambios` admite `{texto, en}` donde texto ya es el formateado). Tests `web/prompts.test.ts`, `web/flujo.test.ts`.

**Interfaces — Produces:**
- `prompts.textoDeCambios({texto?, general?, diapositivas?}, nSlides) → string` (lanza con mensaje en español). Con `texto` (formato viejo) → `limpiarTexto(texto,1500)`. Si no: líneas `General: …` y `Diapositiva n: …` ordenadas por n, n entero 1..nSlides, sin repetidos (dos con el mismo n → se unen con "; "), ≤ 20, cada texto `limpiarTexto(…,1500)`, vacíos se ignoran; ninguno con texto → `'el cambio está vacío'`.
- `promptCambios` (fase ≠ estructura) añade: "Cambia SOLO las diapositivas nombradas; 'General' vale para todas. Los números son los del preview actual."
- En `flujo.ejecutar` rama cambios: `texto = prompts.textoDeCambios(datos, files.archivosDe(root,nombre).slides || 40)`. Cola: igual que hoy (el `datos` estructurado viaja en `cola.datos`).

- [ ] **Step 1: Tests:** textoDeCambios ordena y formatea; n=0, n>slides, n=2.5 → lanza; solo vacíos → lanza; formato viejo intacto. Flujo: deck en `revision` con 10 slides, primera tanda lanza Claude (gate lento como el test de concurrencia), segunda tanda → `enCola`; al terminar, `procesarCola` lanza la segunda con su prompt que contiene `Diapositiva 7:`; `cambios` del estado tiene las dos. Tanda en `listo` → fase `planificando` y luego `revision`; `pdf` sigue en disco.
- [ ] **Step 2–4:** FAIL → implementar → `npm run test:web` PASS.

### Task 9: Cambio para todo el curso (servidor)

**Files:** Modify `web/flujo.js` (`cambioCurso`), `web/prompts.js` (`promptClase` con notas), `web/rutas.js`. Tests `web/flujo.test.ts`, `web/prompts.test.ts`, `web/rutas.test.ts`.

**Interfaces — Produces:**
- `flujo.cambioCurso(curso, {texto, clases?: (string|number)[]}) → {ok:true, encoladas:string[], notas:boolean, omitidas:[{clase, motivo}]}`. `clases` ausente = todas. Por clase elegida: fase `revision|listo|estructura` → `encolar({nombre: deck, accion:'cambios', datos:{general: texto}, desde: fase})`; `nueva` (o sin estado) → se añade `{texto, en}` a `course.json.notasCurso` (una vez por petición, ≤ 20 notas); cualquier otra → `omitidas` con motivo "está trabajando" / "espera otra cosa". Texto vacío → 400.
- `promptClase({curso, clase, nombre, notas?: string[]})` añade `bloqueDatos('Cambios pedidos para todo el curso:\n- …')` si hay notas; `promptInicial` pasa `files.leerCurso(...).notasCurso.map(n=>n.texto)`.
- Ruta `POST /api/cursos/:c/cambio-curso {texto, clases?}` → 200 con el resultado.

- [ ] Tests: 3 clases (listo, nueva, planificando) → 1 encolada, notas true, 1 omitida; course.json tiene la nota; `promptClase` con notas contiene el texto dentro de `<datos_profe>`. → FAIL → implementar → PASS.

### Task 10: Vistas de cambios

**Files:** Modify `web/public/deck.js` (reemplaza `cajaCambios` en fases revision/listo), `web/public/ui.js` (`miniaturas` acepta `{seleccionable, alCambiar(set)}`), `web/public/curso.js`, `web/public/comun.js` (`armarTanda({general, porSlide: Map<n,texto>}) → body`), `web/public/style.css`. Test `web/front.test.ts` (`armarTanda`).

- Deck (revision/listo): "Pedir cambios" abre el panel: textarea General; miniaturas con casilla; por cada marcada, fila con miniatura pequeña + textarea "Diapositiva n"; botón "Mismo texto para las marcadas" (copia el texto de la primera marcada a las demás vacías); "Enviar cambios" → `accion('cambios', armarTanda(...))`. En estructura se mantiene la caja de texto simple. Si fase `revision` y hay `pdf` viejo: enlaces "PDF anterior" / "PowerPoint anterior".
- Curso: sección "Cambio para el curso": textarea + lista de casillas por clase ("Todas" marcada) → `POST cambio-curso`; toast con "N clases en cola · nota guardada para las que faltan · M omitidas".
- `armarTanda`: test con general vacío y dos slides → `{diapositivas:[{n:3,texto:'a'},{n:7,texto:'b'}]}`; todo vacío → `null`.
- [ ] Test → FAIL → implementar → PASS. Navegador: deck de prueba en revisión (copiar uno existente a nombre nuevo), marcar 2 slides, ver la petición en `read_network_requests` (sin lanzar Claude real: cancelar al instante o usar un deck cuyo envío quede en cola). Commit propuesto: `feat(web): cambios por diapositiva en tandas y cambios para todo el curso`.

## Bloque 3 — Biblioteca de fuentes

### Task 11: Extracción en el motor

**Files:** Create `engine/library.py`, `engine/tests/test_library.py`. Modify `engine/cli.py` (subcomando `library-extract <archivo>`).

**Interfaces — Produces:** `library.extract_text(src: Path) -> dict` = `{"tipo": "pdf|docx|pptx|txt|md|imagen", "paginas": [{"pag": int, "texto": str}], "trozos": [{"pag": int, "texto": str}]}`; trozos ≈ 1500 caracteres cortando en salto de línea/espacio, sin vacíos. Imagen → `paginas: []`, `trozos: []`. CLI imprime el JSON en stdout (UTF-8), exit 0; error → mensaje + `FALLO en el paso: library-extract`, exit 1. DOCX: reusar `extract._docx_lines`; PPTX: texto de shapes por diapositiva (pag = nº slide); PDF: PyMuPDF `page.get_text()`.

- [ ] Tests con fixtures (crear pequeños en `tmp_path`: PDF con fitz, DOCX reusando fixture existente de `test_extract_docx`, PPTX con python-pptx, TXT): páginas correctas, trozos ≤ 1600, texto de 4000 caracteres → 3 trozos; extensión no soportada → `EngineError`. `.venv\Scripts\python -m pytest engine/tests/test_library.py -q` FAIL → implementar → PASS.

### Task 12: Biblioteca (servidor: índice, subida, edición)

**Files:** Create `web/biblioteca.js`, `web/biblioteca.test.ts`. Modify `web/rutas.js`, `web/http.js` (`allowed`: subidas también en `/api/biblioteca/subir`), `.gitignore` (`media/biblioteca/`).

**Interfaces — Produces** (`crearBiblioteca({root, correrSimple, python})`):
- Disco: `media/biblioteca/archivos/<id>.<ext>`, `indice.json` `{version:1, docs:[…]}`, `texto/<id>.json` (salida de library-extract), `tematicas.json` (`["Gramática","Vocabulario","Pronunciación","Lectura y escritura","Conversación","Cultura","Otros"]` por defecto).
- Doc: `{id, nombre, ext, tipo, bytes, hash (sha1), subido, estado:'pendiente'|'procesando'|'listo'|'error', error, tematica, temas[], nivel|null, resumen, editado:{tematica?,temas?,nivel?,resumen?}}`. `id` = `safeName(nombre)` + sufijo libre.
- `listar() → {docs, tematicas}`; `guardarSubida(nombre, ext, stream)` (reusa la lógica de `subir` de rutas: extraer a una función `recibir(req, res, destino, max)` en `rutas.js`); misma `hash` que un doc existente → 409 "Ese documento ya está en la biblioteca.".
- `editar(id, {tematica?, temas?, nivel?, resumen?})` valida (tematica ∈ lista, temas ≤ 12 × ≤ 40, nivel ∈ niveles|null, resumen ≤ 400) y marca `editado`.
- `reprocesar(id)` → estado `pendiente`. `borrar(id)` → papelera del archivo + texto, sale del índice.
- `tematicas.crear(n)`, `renombrar(viejo, nuevo)` (actualiza docs), `borrar(n)` (docs → "Otros"; "Otros" no se puede borrar).
- `texto(id) → trozos` para "ver texto extraído".
- Rutas: `GET /api/biblioteca`, `POST /api/biblioteca/subir?ext=&nombre=` (octet-stream; ext ∈ pdf docx pptx txt md png jpg jpeg webp; ≤ 50 MB), `POST /api/biblioteca/:id/editar|reprocesar|borrar`, `GET /api/biblioteca/:id/texto`, `POST /api/biblioteca/tematicas {accion:'crear'|'renombrar'|'borrar', nombre, nuevo?}`.

- [ ] Tests: subir crea doc `pendiente`; duplicado → 409; editar valida y marca; renombrar temática mueve docs; borrar temática → Otros; borrar "Otros" → 400; ext `exe` → 400; id inseguro → 400. FAIL → implementar → PASS.

### Task 13: Procesar en segundo plano (extraer + clasificar)

**Files:** Modify `web/biblioteca.js` (`procesarSiguiente`), `web/prompts.js` (`promptClasificar`, `argsClasificar`, `parseClasificacion`), `web/fondo.js`, `web/server.js`. Tests `web/biblioteca.test.ts`, `web/prompts.test.ts`, `web/fondo.test.ts`.

**Interfaces — Produces:**
- `biblioteca.procesarSiguiente() → Promise<doc|null>`: toma el doc `pendiente` más antiguo, `procesando`; `library-extract` (correrSimple, timeout 2 min) → guarda `texto/<id>.json`; luego Claude (`correrClaude` inyectado, job del gestor con `pesado:true`, nombre `biblioteca`) con `ajustes.web.modelos.clasificar`; aplica la clasificación sin pisar campos `editado`; `listo`. JSON inválido → 1 reintento → `error` con motivo. Extracción fallida → `error`.
- `prompts.promptClasificar({tematicas, extracto, imagen?})`: extracto = primeros 3000 caracteres + 3 trozos repartidos (≤ 6000 total) dentro de `bloqueDatos`; pide SOLO JSON `{"tematica","temas","nivel","resumen"}`. Con `imagen` (ruta relativa `media/biblioteca/archivos/<id>.<ext>`) pide leerla con Read.
- `prompts.argsClasificar({modelo, imagen})`: `-p --output-format json --model <m> --append-system-prompt <SYSTEM corto> --allowedTools <'Read' si imagen, si no ''> --disallowedTools Write,Edit,Bash,WebSearch,WebFetch`.
- `prompts.parseClasificacion(texto, tematicas) → {tematica, temas, nivel, resumen}|null` (busca el primer `{…}`; tematica fuera de lista → "Otros"; nivel inválido → null).
- `fondo.tick`: `procesarCola()` → si nada, `biblioteca.procesarSiguiente()` (solo si `!gestor.activoPesado()`) → si nada, `adelantar`. `crearFondo` recibe `biblioteca` opcional.
- `server.js`: `marcarInterrumpidos` también pone docs `procesando` → `pendiente` (`biblioteca.alArrancar()`).

- [ ] Tests: parseClasificacion con texto + JSON en bloque ```json; temática desconocida → Otros. procesarSiguiente con fakes: listo con temas; con `editado.tematica` no la pisa; JSON malo dos veces → error; extract falla → error. fondo: cola vacía → llama biblioteca antes que adelantar. FAIL → implementar → PASS.

### Task 14: Usar la biblioteca al crear

**Files:** Modify `web/biblioteca.js` (`buscar`, `fuentesPara`), `web/flujo.js` (`arrancar`, `pasoClaude`), `web/prompts.js` (`argsClaude({…, web})`, línea de fuentes, `parseSalida` → `webs`), `web/estado.js` (`sanear.fuentes`). Tests `web/biblioteca.test.ts`, `web/flujo.test.ts`, `web/prompts.test.ts`, `web/estado.test.ts`.

**Interfaces — Produces:**
- `biblioteca.buscar(consulta: string, nivel?: string, max=8) → {trozos:[{id, nombre, pag, texto, puntos}], mejor:number}`. Tokeniza en minúsculas sin acentos, quita palabras vacías es/en (lista corta en el módulo). Puntos por doc: +5 por token en `temas`, +2 en `resumen`, +3 si `nivel` coincide; por trozo: +1 por aparición de token (máx 5 por token). Solo docs `listo`.
- `UMBRAL = 6`. `biblioteca.fuentesPara(nombre, consulta, nivel) → {docs:[{id,nombre}], hay:boolean}`: si `mejor >= UMBRAL` escribe `media/work/<nombre>/fuentes.md` (`## <nombre doc> (pág. n)` + texto) y `hay:true`; si no, borra uno viejo y `hay:false`.
- `flujo.arrancar` (tipos `tema`, `clase`, `curso`): consulta = texto/tema+notas; `f = fuentesPara(...)`; `web = !f.hay && ajustes.web.internet === 'si_falta'`; guarda `fuentes:{docs:f.docs, webs:[], internet: web}` y lo pasa a `pasoClaude` → `argsClaude({..., web})`. Los pasos siguientes de esa clase (aprobar, cambios) reusan `e.fuentes.internet`.
- `argsClaude({sessionId, resume, modelo, web=false})`: `web` → añade `WebSearch,WebFetch` a allowed; si no → a disallowed.
- Línea de prompt (en `promptInicial` y `promptAprobarEstructura`): con fuentes → "Usa media/work/<N>/fuentes.md como base principal (son documentos de la profe)."; con web → "La biblioteca no tiene este tema: busca en internet lo necesario y, al final, antes del cierre, lista cada URL usada en una línea `FUENTE_WEB: <url>`."
- `parseSalida` → `webs: string[]` (líneas `FUENTE_WEB:` con `^https?://`, ≤ 10). `pasoClaude` las une a `estado.fuentes.webs`.
- `sanear`: `fuentes = {docs:[{id,nombre}] ≤ 20, webs: url[] ≤ 20, internet:boolean}`.

- [ ] Tests: buscar puntúa doc con tema "present simple" sobre uno sin relación; biblioteca vacía → `mejor 0`, sin fuentes.md; flujo tema con fuentes → prompt menciona fuentes.md y args tienen `WebSearch` en disallowed; sin fuentes + `si_falta` → `WebSearch` en allowed; `nunca` → disallowed; salida con `FUENTE_WEB: https://x.org` → estado.fuentes.webs. FAIL → implementar → PASS.

### Task 15: Vista Biblioteca + fuentes en la clase

**Files:** Create `web/public/biblioteca.js`. Modify `web/public/index.html` (nav "Biblioteca", `vista-biblioteca`), `web/public/main.js`, `web/public/deck.js` (sección "Fuentes usadas"), `web/public/comun.js` (`porTematica(docs, tematicas, {nivel, q}) → [{tematica, docs}]`), `web/public/style.css`. Test `web/front.test.ts` (`porTematica`: filtro por nivel y búsqueda en nombre/temas/resumen; temáticas vacías se muestran con 0).

- Arriba: zona de subida múltiple (`subir` con la URL de biblioteca; barra por archivo), filtro nivel, buscador, botón "Temáticas" (modal: crear, renombrar, borrar).
- Columnas por temática con contador (scroll horizontal en móvil); fichas arrastrables (`draggable`, `dragover`/`drop` en columna → `editar {tematica}`).
- Ficha: nombre, tipo, nivel, temas (chips), resumen, estado (procesando con puntos animados; error con motivo + "Reprocesar"). Clic → panel con campos editables (temática select, temas como chips con ×/añadir, nivel, resumen), "Guardar", "Ver texto extraído", "Reprocesar", "Borrar".
- Refresco cada 5 s mientras haya docs `pendiente|procesando`.
- Deck: si `estado.fuentes` tiene docs/webs, sección "Fuentes usadas": "De tu biblioteca: …" (enlace a `#/biblioteca`), "De internet: …" (enlaces `rel="noopener noreferrer"` `target="_blank"`).
- [ ] Test → FAIL → implementar → PASS. Navegador: subir un TXT y un PDF pequeños de prueba, ver "procesando" (sin esperar a Claude real si no se aprueba gasto: comprobar con un doc ya clasificado vía `editar`), editar temática, arrastrar, crear/borrar temática, 375 px.

### Task 16: Documentación y cierre

**Files:** Modify `README.md` (secciones Ajustes, Cambios en tandas, Biblioteca), `.claude/skills/deck-create/SKILL.md` y `deck-base/SKILL.md` (una línea: "si existe `media/work/<N>/fuentes.md`, úsalo como base principal").
- [ ] `npm run test:web` y `pytest engine/tests -q` PASS completos.
- [ ] Revisión final del conjunto (fresh reviewer) y lista de archivos + mensaje de commit propuesto.
