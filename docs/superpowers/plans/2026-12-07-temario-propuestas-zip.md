# Temario: propuestas en modal + exportar todo en .zip — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ver cada propuesta (revisión CEFR o cambio pedido a Claude) en un modal con porqué y antes → después, decidir Aplicar/Ignorar, y bajar el nivel entero en un .zip.

**Architecture:** «Pedir cambio» deja de tocar el temario: Claude escribe `decks/<T>.cambio.json` con el mismo formato que las sugerencias de la revisión. El servidor calcula una `vista` (antes/después por unidad/módulo) aplicando las mismas operaciones que Aplicar. El navegador pinta un modal y hace el diff palabra a palabra. El zip se escribe en JS (sin compresión, método store) y se sirve en streaming.

**Tech Stack:** Node 24 (CommonJS en `web/*.js`), ES modules en `web/public/*.js`, vitest, sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-12-07-temario-propuestas-zip-design.md`

## Global Constraints

- Sin dependencias nuevas (solo vitest).
- **Nunca `git commit`/`add`/push** (CLAUDE.md): al acabar cada tarea, dejar archivos listos y proponer el mensaje en un bloque de código.
- Todo texto de la profe va en prompts con `bloqueDatos` (dato no confiable).
- Rutas de descarga solo bajo `media/output/`.
- Textos de la interfaz en español, tono de la web actual.
- Nada cambia el temario sin que la profe pulse Aplicar.
- `vista` debe salir de las mismas operaciones que Aplicar (`aplicarTodas`).
- Tests: `npx vitest run` debe quedar en verde al final de cada tarea.

## Review Focus

1. Propuesta cuyos ids ya no existen (el temario cambió) → `vista` con `error` y la tarjeta «Ya no se puede aplicar», no un modal vacío ni roto. (Test en Task 1 y Task 4.)
2. Nombres con acentos/espacios en el zip (`Módulo 1 - Fundamentos…`) → se ven bien al abrir en Windows (bit UTF-8). (Test en Task 2.)
3. Deshacer tras «Aplicar todas» → todas esas propuestas vuelven a pendiente y el temario a como estaba. (Test en Task 4.)
4. Claude toca el temario en modo cambiar → se restaura y el trabajo falla con mensaje claro. (Test en Task 3.)
5. Pedir un cambio nuevo con propuestas pendientes → confirmar antes; el `cambio.json` viejo se reemplaza solo si Claude acaba bien. (Test en Task 3: si falla, el viejo sigue.)

---

### Task 1: `vistaCambios` (antes → después por propuesta)

**Files:**
- Modify: `web/temarios.js` (nueva función + export)
- Test: `web/temarios.test.ts`

**Interfaces:**
- Produces: `vistaCambios(tem, cambios) -> {ok: true, items: Item[]} | {ok: false, error: string}`
  ```ts
  type Campos = {title: string, grammar: string, vocabulary: string, modulo: string /* título del módulo */};
  type Item =
    | {tipo: 'unidad', id: string, numero: number /* el de después, o el de antes si quitada */,
       estado: 'nueva'|'quitada'|'cambiada'|'movida', antes: Campos|null, despues: Campos|null}
    | {tipo: 'modulo', id: string, estado: 'nuevo'|'quitado'|'renombrado'|'movido',
       antes: {title: string, pos: number}|null, despues: {title: string, pos: number}|null};
  ```
- Reglas: aplica con `aplicarTodas` sobre el temario; si falla → `{ok:false, error}`. Solo salen ids **tocados por alguna op** (`unidad_id`, ids nuevos de `anadir_*`, `modulo_id` de ops de módulo). Unidad editada y movida en la misma propuesta → `estado: 'movida'` con los dos lados completos. Renumerar no cuenta. Orden de `items`: el de las ops.

- [ ] **Step 1: tests que fallan** en `describe('vistaCambios')` usando `base()` del archivo:
  - `editar_unidad u2 grammar` → `items` = `[{tipo:'unidad', id:'u2', numero:2, estado:'cambiada', antes:{title:'Dos', grammar:'g2.', vocabulary:'v2.', modulo:'Módulo 1: A'}, despues:{…grammar:'NUEVA'}}]`.
  - `anadir_unidad` en m1 tras u1 → un item `estado:'nueva'`, `antes:null`, `numero:2`; **u2 (renumerada a 3) no aparece**.
  - `quitar_unidad u3` → `estado:'quitada'`, `despues:null`, `numero:3`.
  - `mover_unidad u1 → m2` → `estado:'movida'`, `antes.modulo:'Módulo 1: A'`, `despues.modulo:'Módulo 2: B'`.
  - `editar_modulo m2` → `{tipo:'modulo', estado:'renombrado'}`; `mover_modulo m2` al principio → `estado:'movido'`, `antes.pos:2`, `despues.pos:1`.
  - op con `unidad_id:'u99'` → `{ok:false, error:'Ya no se puede aplicar: el temario cambió.'}`.
  - no muta el temario de entrada.
- [ ] **Step 2:** `npx vitest run web/temarios.test.ts` → FAIL (`vistaCambios is not a function`).
- [ ] **Step 3:** implementar `vistaCambios` en `web/temarios.js` y exportarla.
- [ ] **Step 4:** `npx vitest run web/temarios.test.ts` → PASS.
- [ ] **Step 5:** archivos listos; proponer `feat(temarios): vistaCambios antes/después por propuesta`.

---

### Task 2: Escritor de .zip sin dependencias

**Files:**
- Create: `web/zip.js`
- Test: `web/zip.test.ts`

**Interfaces:**
- Produces: `escribirZip(entradas: {nombre: string, ruta: string}[], salida: Writable) -> Promise<void>`
  - Método 0 (store), CRC con `zlib.crc32`, flag bit 11 (UTF-8) en local y central, separador `/`.
  - Lee y escribe **un archivo a la vez** (no carga todo en memoria); respeta backpressure (`await` a `drain`).
  - Lanza `Error('Archivo demasiado grande para el zip')` si un archivo o el offset pasa de 0xFFFFFFFF (sin ZIP64).
  - Fecha DOS = mtime del archivo.

- [ ] **Step 1: tests que fallan.** En el test, un lector mínimo (parsear End of Central Directory → central directory → local headers) para comprobar:
  - dos archivos (`a.txt` «hola», `Módulo 1 - Ñandú/b.pdf` con 70 KB aleatorios) → 2 entradas, nombres exactos (UTF-8), contenido idéntico, `crc32` coincide, flag `0x0800` puesto.
  - lista vacía → zip válido de 22 bytes (solo EOCD).
  - Si hay PowerShell (`process.platform === 'win32'`): `Expand-Archive` del zip a un temp y el archivo con acento existe (`it.skipIf(process.platform !== 'win32')`).
- [ ] **Step 2:** `npx vitest run web/zip.test.ts` → FAIL (no existe el módulo).
- [ ] **Step 3:** implementar `web/zip.js`.
- [ ] **Step 4:** `npx vitest run web/zip.test.ts` → PASS.
- [ ] **Step 5:** archivos listos; proponer `feat(web): escritor de zip sin dependencias`.

---

### Task 3: «Pedir cambio» escribe propuestas, no toca el temario

**Files:**
- Modify: `.claude/skills/temario/SKILL.md` (§4 Cambiar, §6 Reglas, §7 si hace falta)
- Modify: `web/prompts.js` (`promptCambioTemario`; lista de rutas protegidas línea ~27 si aplica)
- Modify: `web/flujo.js` (`ejecutarTemario` rama `cambio`; `tCambio`; `cambioValido`; `eliminarTemario` borra `cambio.json` y `prev.info.json`)
- Test: `web/flujo.test.ts` (reescribir los tests de cambio: «cambio fallido restaura…», «NECESITA_ACCION al cambiar…», «reintentar un cambio interrumpido…»), `web/prompts.test.ts`, `engine/tests/test_skills_docs.py` si comprueba textos de la skill.

**Interfaces:**
- Produces: archivo `decks/<T>.cambio.json` = `{version:1, temario_updated, fecha, pedido, resumen, sugerencias:[{id:'c1', tipo, titulo, porque, donde, estado:'pendiente', cambios:[…]}]}`.
- Produces: `const tCambio = (t) => path.join(root, 'decks', \`${t}.cambio.json\`)` en `flujo.js`.
- Produces: `cambioValido(t, desde) -> string|null` (mismo estilo que `revisionValida`): existe y es nuevo (mtime ≥ desde−2000); `sugerencias` array no vacío, ids `/^c\d+$/` únicos; `temario_updated === tem.updated`; **al menos una** propuesta pasa `temarios.aplicarTodas(tem, s.cambios).ok`. Mensajes: `'el cambio (no está decks/<T>.cambio.json)'`, `'el cambio (no escribió uno nuevo)'`, `'el cambio (el archivo no es válido)'`, `'el cambio (no es de la versión actual del temario)'`, `'el cambio (ninguna propuesta se puede aplicar)'`.

Comportamiento de la rama `cambio`:
- `fase = 'cambiando'`, guarda el temario en memoria antes (como `antesRevisar`) y lo restaura si Claude lo tocó → error `'Claude cambió el temario al preparar el cambio; lo he dejado como estaba.'`.
- Ya **no** crea `.temario.prev.json` ni usa `cambioEnCurso` (quitar ese código de esta rama; dejar `cambioTerminado` para guardar/deshacer).
- Copia del `cambio.json` anterior antes de lanzar; si el trabajo falla o se cancela, se repone (el viejo sigue). Si no había, se borra lo que dejó Claude.
- `protegidas`: `cambio` → `['decks/*.revision.json']`; `revisar` → `['decks/*.cambio.json']`; `generar` → ambos.
- Prompt: `Modo web. Usa la skill temario, modo cambiar: lee decks/<T>.temario.json y escribe decks/<T>.cambio.json con propuestas para lo que pide la profe. No cambies el temario.` + `bloqueDatos(texto, 1500)` + `CIERRE_TEMARIO`.
- SKILL.md §4: mismo formato que §5 con ids `c1…`, `pedido` (copia literal del texto), `resumen` (una frase), `porque` = por qué esa propuesta cumple lo pedido, varias cosas pedidas → varias propuestas, reorganización → una sola. Remite a §5 para las operaciones. §6: «Solo escribes `temario.json` (generar), `revision.json` (revisar) o `cambio.json` (cambiar)».

- [ ] **Step 1: tests que fallan** en `flujo.test.ts` (`describe('temarios')`), con `alClaude` escribiendo `cambio.json`:
  - cambio bueno → `fase 'listo'`, temario **idéntico byte a byte**, `cambio.json` con `c1`, no existe `.temario.prev.json`; prompt contiene `<datos_profe>` con el texto y `cambio.json`.
  - Claude toca el temario → temario restaurado, `fase 'error'`, error con «lo he dejado como estaba».
  - `cambio.json` cuya única propuesta apunta a `u99` → `fase 'error'`; y el `cambio.json` anterior (puesto antes con `put`) sigue igual.
  - NECESITA_ACCION → error con el texto, temario intacto.
  - `prompts.test.ts`: `promptCambioTemario` menciona `cambio.json` y `No cambies el temario`.
- [ ] **Step 2:** `npx vitest run web/flujo.test.ts web/prompts.test.ts` → FAIL.
- [ ] **Step 3:** implementar (prompt, flujo, skill).
- [ ] **Step 4:** `npx vitest run` → PASS todo; `.venv\Scripts\python -m pytest engine/tests/test_skills_docs.py -q` → PASS.
- [ ] **Step 5:** archivos listos; proponer `feat(temarios): pedir cambio a Claude crea propuestas en vez de tocar el temario`.

---

### Task 4: Aplicar/ignorar por origen, «aplicar todas», deshacer y `vista` en la API

**Files:**
- Modify: `web/flujo.js` (`sugerencia`, nueva `aplicarTodasSugerencias`, `deshacerTemario`, `guardarTemario`, `leerTemario`, `conDescripcion`)
- Modify: `web/rutas.js`
- Test: `web/flujo.test.ts`, `web/rutas.test.ts`

**Interfaces:**
- Consumes: `temarios.vistaCambios` (Task 1), `tCambio` (Task 3).
- Produces:
  - `sugerencia(t, id, accion, origen = 'revision')`; `origen ∈ {'revision','cambio'}`, si no → 400 `'Origen no válido.'`.
  - `aplicarTodasSugerencias(t, origen) -> {ok:true, nombre, aplicadas:number, noAplicables:number, temario}`; aplica en orden las `pendiente`, marca `no_aplicable` las que fallan; **un solo** punto de deshacer.
  - Antes de escribir el temario al aplicar: `fs.copyFileSync(temario, tPrev(t))` y escribir `decks/<T>.prev.info.json` = `{origen, ids: string[]}` (`tPrevInfo`).
  - `deshacerTemario(t)`: como hoy + lee `prev.info.json`, pone esas ids a `pendiente` en su archivo de origen, borra el info. Error 404 si no hay `.prev`: `'No hay ningún cambio que deshacer.'`.
  - `guardarTemario` borra `.prev` y `prev.info.json` (lo guardado a mano manda).
  - `leerTemario` devuelve además `cambio` (con `descripcion` y `vista` por sugerencia) y `vista` en cada sugerencia de `revision`. `vista` = `{items}` o `{error}`. Cada archivo con `vieja: boolean` (= `temario_updated !== tem.updated`).
  - Rutas:
    - `POST /api/temarios/:t/sugerencias/:id` body `{accion, origen?}`; `id` válido `/^[sc]\d+$/`.
    - `POST /api/temarios/:t/sugerencias` body `{accion:'aplicar_todas', origen}` → `aplicarTodasSugerencias`.

- [ ] **Step 1: tests que fallan:**
  - aplicar `c1` con `origen:'cambio'` → temario cambia, `cambio.json` c1 `aplicada`, existe `.prev` y `prev.info.json` = `{origen:'cambio', ids:['c1']}`.
  - `deshacerTemario` → temario como antes, c1 `pendiente`, sin `.prev` ni info.
  - aplicar todas (`s1` válida, `s2` con `u99`, `s3` válida) → `{aplicadas:2, noAplicables:1}`; deshacer → s1 y s3 `pendiente`, s2 sigue `no_aplicable`.
  - aplicar de revisión → `leerTemario` devuelve `cambio.vieja === true` y la `vista` de cambio recalculada; una que ya no aplica trae `vista.error`.
  - `guardarTemario` tras aplicar → no queda `.prev`; deshacer → 404.
  - `rutas.test.ts`: `POST …/sugerencias/c1` llega a `flujo.sugerencia(t,'c1','aplicar','cambio')`; id `x1` → 400; `POST …/sugerencias {accion:'aplicar_todas', origen:'revision'}` llama a `aplicarTodasSugerencias`.
- [ ] **Step 2:** `npx vitest run web/flujo.test.ts web/rutas.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5:** archivos listos; proponer `feat(temarios): aplicar por origen, aplicar todas, deshacer con estados y vista en la API`.

---

### Task 5: Zip del nivel: cuándo está listo y la descarga

**Files:**
- Modify: `web/flujo.js` (nueva `datosZip`; `leerTemario` añade `zip`)
- Modify: `web/rutas.js` (nueva ruta)
- Test: `web/flujo.test.ts`, `web/rutas.test.ts`

**Interfaces:**
- Consumes: `escribirZip` (Task 2), `est.faseDeArchivos`, `est.outputDir`, `files.resolverTemario`, `datosSync`.
- Produces: `datosZip(t) -> {ok:true, listo:boolean, faltan:string[], entradas:{nombre,ruta}[]}` (`entradas` vacío si no está listo).
  - `faltan`, en este orden y con estos textos:
    - sin curso enlazado → `'Crea o enlaza un curso con este temario.'` (y nada más).
    - temario sin Word o PDF al día (`files.resolverTemario` null para alguno) → `'Exporta el temario en Word y PDF.'`
    - `datosSync(curso)` con cambios no hechos → `'Lleva los cambios del temario al curso.'`
    - clases con `faseDeArchivos !== 'listo'` o sin .pptx → `'Faltan N clases: 9, 14, 20.'` (`'Falta 1 clase: 9.'` en singular).
  - `entradas`: `<T>/<T>.docx`, `<T>/<T>.pdf`, y por clase `<T>/<ruta relativa a media/output/<curso>/>/<deck>.pptx|.pdf` (clases sin grupo: en disco están en `Sin módulo/<deck>/`; en el zip van a `<T>/<deck>/…`, como dice el spec).
  - `leerTemario` añade `zip: {listo, faltan}` (sin `entradas`).
  - Ruta `GET /api/temarios/:t/zip`: si `!listo` → 409 `{error: faltan.join(' ')}`; si no → `200`, `Content-Type: application/zip`, `Content-Disposition: attachment; filename="<T>.zip"`, `Cache-Control: no-store`, y `escribirZip(entradas, res)`. Si falla a mitad, `res.destroy()`.

- [ ] **Step 1: tests que fallan** (con un curso de 2 clases enlazado, archivos creados con `put`):
  - sin curso → `listo:false`, `faltan:['Crea o enlaza un curso con este temario.']`.
  - todo creado y al día → `listo:true`, `entradas` con los 6 nombres esperados.
  - PDF de clase 2 más viejo que su `deck.json` (`fs.utimesSync`) → `faltan` contiene `'Falta 1 clase: 2.'`.
  - temario con `updated` posterior al PDF exportado → `'Exporta el temario en Word y PDF.'`.
  - curso con `source.synced` viejo y una unidad nueva no llevada → `'Lleva los cambios del temario al curso.'`.
  - `rutas.test.ts`: zip listo → 200 con cabeceras y cuerpo que empieza por `PK\x03\x04`; no listo → 409 con el texto.
- [ ] **Step 2:** `npx vitest run web/flujo.test.ts web/rutas.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5:** archivos listos; proponer `feat(temarios): descargar todo el nivel en .zip`.

---

### Task 6: Diff palabra a palabra (navegador, puro)

**Files:**
- Modify: `web/public/comun.js`
- Test: `web/front.test.ts`

**Interfaces:**
- Produces: `diffPalabras(antes: string, despues: string) -> {tipo: 'igual'|'mas'|'menos', texto: string}[]`
  - Tokens = palabras con su espacio/puntuación pegada (`/\S+\s*/g`); LCS por tokens; trozos consecutivos del mismo tipo unidos. Si `antes.length + despues.length > 6000` → `[{tipo:'menos', texto:antes}, {tipo:'mas', texto:despues}]` (sin LCS).

- [ ] **Step 1: tests que fallan:**
  - `diffPalabras('To Be (afirmativas).', 'To Be (afirmativas) y a/an.')` → `[{tipo:'igual', texto:'To Be '}, {tipo:'menos', texto:'(afirmativas).'}, {tipo:'mas', texto:'(afirmativas) y a/an.'}]`.
  - `diffPalabras('a b c', 'a x c')` → `[{tipo:'igual',texto:'a '}, {tipo:'menos',texto:'b '}, {tipo:'mas',texto:'x '}, {tipo:'igual',texto:'c'}]` (en un cambio, `menos` va antes que `mas`).
  - Propiedad: para 3 pares, `concat(igual+menos) === antes` y `concat(igual+mas) === despues`.
  - iguales → un solo `igual`; `''` → solo `mas`.
- [ ] **Step 2:** `npx vitest run web/front.test.ts` → FAIL.
- [ ] **Step 3:** implementar en `comun.js` y exportar.
- [ ] **Step 4:** `npx vitest run web/front.test.ts` → PASS.
- [ ] **Step 5:** archivos listos; proponer `feat(web): diff palabra a palabra`.

---

### Task 7: Modal de propuestas y página del temario

**Files:**
- Create: `web/public/propuestas.js`
- Modify: `web/public/temarios.js` (sección revisión → resumen; nueva sección cambio; auto-abrir; deshacer; zip; «Ver en el temario»)
- Modify: `web/public/style.css`
- Test: `web/front.test.ts` (solo si se añade algo puro); verificación visual con capturas.

**Interfaces:**
- Consumes: `diffPalabras` (Task 6), datos de `GET /api/temarios/:t` (Task 4: `revision`, `cambio`, `vista`, `vieja`; Task 5: `zip`), rutas de Task 4.
- Produces: `abrirPropuestas({origen: 'revision'|'cambio', datos, ro, alAplicar: (id) => Promise<void>, alIgnorar: (id) => Promise<void>, alAplicarTodas: () => Promise<void>, alVer: (unidadId: string) => void, recargar: () => Promise<datos>}) -> {cerrar(): void}` en `propuestas.js`.

Lo que pinta (del spec):
- Ancho `min(960px, 95vw)`, `max-height: 90vh` con scroll interno; ≤760px pantalla completa, antes/después uno bajo otro.
- Cabecera: `Revisión CEFR` o `Tu pedido: «…»`, `Propuesta i de N`, puntos de estado, botón ×.
- Cuerpo: chip de tipo (`etiquetaSugerencia`), título, **Por qué**, **Dónde**, botón «Ver en el temario» (si hay unidad en `vista`), y una tarjeta por item de `vista`: por campo con cambio, columnas Antes | Después con `diffPalabras` (`mas` → `<ins>` verde, `menos` → `<del>` rojo tachado); unidad nueva solo Después; quitada solo Antes tachado; movida «Módulo X → Módulo Y». `vista.error` → aviso «Ya no se puede aplicar».
- Pie: ← Anterior · Ignorar · Aplicar · Siguiente →; tras decidir salta a la siguiente pendiente; decididas con sello y sin botones; al acabar «Listo: N aplicadas, M ignoradas» + Cerrar. «Aplicar todas las pendientes» secundario con `confirmar`.
- Teclado: ←/→ navegan (no dentro de un input), Esc cierra, foco atrapado; al cerrar, el foco vuelve al botón que lo abrió.
- En `temarios.js`:
  - Sección «Revisión CEFR»: veredicto, fecha, «N pendientes de M», aviso si `vieja` (con «Volver a revisar»), botón **Ver propuestas**.
  - Sección «Cambio pedido» (si hay `cambio`): pedido, resumen, «N pendientes de M», aviso si `vieja`, **Ver propuestas**.
  - «Pedir cambio a Claude» con pendientes en el cambio actual → `confirmar({titulo:'Ya hay propuestas sin decidir', texto:'Si pides otro cambio, las propuestas pendientes de este se pierden.', si:'Pedir otro'})`.
  - Al acabar un trabajo `revisar` o `cambio` con la página abierta (`alAcabar`), abrir el modal del origen correspondiente.
  - Aplicar con cambios sin guardar → `guardadoAntes()` (como hoy).
  - «Deshacer último cambio de Claude» → «Deshacer último cambio aplicado».
  - Cabecera: botón **Descargar todo (.zip)** (`<a class="boton" href="/api/temarios/<T>/zip">`) si `zip.listo`; si no, botón deshabilitado y debajo `zip.faltan` en `.suave`.
  - «Ver en el temario»: cierra, `scrollIntoView({block:'center'})` a la fila de la unidad (añadir `data-unidad=<id>` en `.tem-fila`) y clase `resaltada` 2 s.

- [ ] **Step 1:** crear `propuestas.js` y los cambios de `temarios.js` + CSS.
- [ ] **Step 2:** `npx vitest run` → PASS (front.test.ts importa comun.js; nada roto).
- [ ] **Step 3:** verificación visual: con la web en `http://localhost:3001` y un `decks/Temario_Ingles_A1.revision.json` con sugerencias, captura headless de Chrome a 1400 px y 640 px de la página del temario y del modal abierto (abrir con `#/temario/Temario_Ingles_A1` + clic simulado o un parámetro de depuración temporal que no se quede). Comprobar: nada se solapa, antes/después legibles, botones visibles sin scroll del pie.
- [ ] **Step 4:** prueba manual corta: Aplicar una, Ignorar otra, Deshacer, Ver en el temario, zip apagado con su motivo.
- [ ] **Step 5:** archivos listos; proponer `feat(web): modal de propuestas del temario y descarga .zip`.
