# Revisión CEFR objetiva — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la revisión CEFR mida contra una lista fija por nivel, cite criterio y prueba, separe errores de sugerencias y no repita lo ignorado.

**Architecture:** Lista por nivel en `assets/mcer/<NIVEL>.md` (Markdown con ids). Funciones puras en `web/temarios.js` parsean la lista, filtran la revisión y calculan huellas de lo ignorado. `web/flujo.js` filtra tras validar, guarda ignoradas y añade `criterioTexto`. La skill y el prompt usan la lista y las ignoradas. La web muestra Error/Sugerencia, criterio, prueba y «Solo errores».

**Tech Stack:** Node 24 CommonJS (`web/*.js`), ES modules (`web/public/*.js`), vitest, pytest para docs de skills. Sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-12-07-revision-objetiva-design.md`

## Global Constraints

- Sin dependencias nuevas. Textos en español.
- **Nunca `git commit`/`add`/push** (CLAUDE.md): dejar archivos listos y proponer mensaje.
- Todo texto de la profe y las ignoradas van en el prompt con `bloqueDatos`.
- Ids de la lista: `<NIVEL>-P<n>` (puede hacer), `<NIVEL>-G<n>` (gramática), `<NIVEL>-V<n>` (vocabulario y temas).
- `clase` ∈ `{"error","sugerencia"}`; `evidencia` vacía solo con `tipo: "falta"`.
- La evidencia debe estar dentro de **un solo campo** del temario (sin mayúsculas, espacios normalizados, comillas tipográficas igualadas).
- No tocar datos reales en `decks/` ni `media/` en tests ni verificaciones.
- `npx vitest run` y `.venv\Scripts\python -m pytest engine/tests/test_skills_docs.py -q` en verde al final de cada tarea.

## Review Focus

1. Evidencia con comillas tipográficas o espacios dobles que sí está en el temario → se acepta (no se descarta por formato). Test en Task 2.
2. Revisión vieja sin `clase`/`criterio` → se muestra como hoy y **no** la filtra el servidor al leerla (solo se filtra al terminar una revisión nueva). Test en Task 3.
3. Ignorar una propuesta cuya unidad luego se borra → la ignorada deja de estar vigente (huella no coincide) sin romper. Test en Task 2.
4. Falta `assets/mcer/<NIVEL>.md` → revisar falla con el texto exacto, sin lanzar a Claude. Test en Task 3.
5. Una lista A1 con un id repetido o mal formado → el parseo lo detecta (error claro), no lo ignora en silencio. Test en Task 2.

---

### Task 1: Lista A1 (`assets/mcer/A1.md`)

**Files:**
- Create: `assets/mcer/A1.md`

**Interfaces:**
- Produces: archivo Markdown con cabecera de fuentes y tres secciones `## Puede hacer (MCER)`, `## Gramática (Core Inventory)`, `## Vocabulario y temas`; una línea por punto `- A1-P1: <texto>` (ids consecutivos por sección, sin repetir).

Contenido: resumen propio, en español, de los descriptores «puede hacer» A1 del MCER (interacción, comprensión, expresión oral y escrita a nivel A1) y del *British Council – EAQUALS Core Inventory for General English* A1 (gramática: to be, have got, present simple, there is/are, can, imperativos, pronombres, posesivos, demostrativos, artículos, plurales, contables/incontables con some/any, preposiciones de lugar y tiempo, preguntas Wh-, adverbios de frecuencia, present continuous, was/were y pasado simple básico si el inventario lo sitúa en A1 —si lo sitúa en A2, no se incluye—; vocabulario: datos personales, familia, números, fechas y hora, colores, ropa, comida, casa, ciudad, rutina, tiempo libre, trabajos, países y nacionalidades). Entre 30 y 60 puntos en total. No copiar texto literal de las fuentes.

- [ ] **Step 1:** Escribir `assets/mcer/A1.md`.
- [ ] **Step 2:** Comprobar formato: `node -e "const t=require('fs').readFileSync('assets/mcer/A1.md','utf8');const ids=[...t.matchAll(/^- (A1-[PGV]\d+):/gm)].map(m=>m[1]);console.log(ids.length,new Set(ids).size)"` → los dos números iguales, entre 30 y 60.
- [ ] **Step 3:** Archivos listos; **parar y enseñar la lista a la profe** (ella la revisa antes de A2–C2). Mensaje propuesto: `feat(temarios): lista de revisión A1`.

---

### Task 2: Funciones puras (lista, filtro, huellas)

**Files:**
- Modify: `web/temarios.js`
- Test: `web/temarios.test.ts`

**Interfaces:**
- Produces:
  - `leerLista(texto: string, nivel: string) -> {ok: true, puntos: Map<string,string>} | {ok: false, error: string}` — solo líneas `- <NIVEL>-[PGV]<n>: <texto>`; id repetido → `{ok:false, error:'Id repetido en la lista: <id>'}`; 0 puntos → `{ok:false, error:'La lista no tiene puntos.'}`.
  - `normalizarTexto(s: string) -> string` — minúsculas, `“”«»` → `"`, `‘’` → `'`, espacios (incl. NBSP) colapsados, trim.
  - `huellaDe(tem, cambios) -> {[id: string]: string}` — por cada `unidad_id`/`modulo_id` de las ops que exista en `tem`: hash (`crypto.createHash('sha1')`) de `title|grammar|vocabulary` (unidad) o `title` (módulo).
  - `ignoradaVigente(tem, ign) -> boolean` — `huellaDe` recalculada sobre `Object.keys(ign.huella)` coincide entera; huella vacía → `true`.
  - `filtrarRevision(tem, rev, puntos: Map, ignoradas: Ign[]) -> {rev, descartadas: number}` — no muta; quita sugerencias con: `criterio` no en `puntos`; `clase` fuera de `{error,sugerencia}`; `evidencia` vacía y `tipo !== 'falta'`; `evidencia` no vacía que no esté (normalizada) dentro de ningún campo del temario (`title`/`subtitle`/`intro`, títulos de módulo, `title`/`grammar`/`vocabulary` de unidad); o igual a una ignorada vigente (mismo `criterio` y (misma evidencia normalizada, o ambas `tipo:'falta'`)). Orden de salida: errores primero, luego sugerencias, conservando el orden relativo.
  - Tipo `Ign = {criterio, evidencia, tipo, titulo, huella, fecha}`.

- [ ] **Step 1: tests que fallan** (`describe('lista y filtro')`, usando `base()`):
  - `leerLista('# A1\n- A1-G1: To be\n- A1-V1: Familia\n- otra cosa\n', 'A1')` → `puntos` con 2 entradas; texto `'To be'`.
  - id repetido → `{ok:false, error:'Id repetido en la lista: A1-G1'}`; lista sin puntos → error.
  - `normalizarTexto('  “I’m  a Teacher” ')` → `'"i\'m a teacher"'`.
  - `filtrarRevision`: con temario cuyo `u1.grammar = 'g1.'`: sugerencia `{clase:'error', criterio:'A1-G1', evidencia:'G1.', tipo:'cambiar'}` se queda; `criterio:'A1-G9'` se quita; `clase:'x'` se quita; `evidencia:''` con `tipo:'cambiar'` se quita, con `tipo:'falta'` se queda; `evidencia:'no está'` se quita; `descartadas` cuenta exacta; orden error antes que sugerencia.
  - ignorada vigente con mismo criterio y evidencia → quitada; tras cambiar `u1.grammar` (huella distinta) → ya no se quita.
  - `ignoradaVigente` con unidad borrada → `false`.
- [ ] **Step 2:** `npx vitest run web/temarios.test.ts` → FAIL.
- [ ] **Step 3:** implementar y exportar.
- [ ] **Step 4:** `npx vitest run web/temarios.test.ts` → PASS.
- [ ] **Step 5:** archivos listos; proponer `feat(temarios): lista de revisión, filtro y huellas de ignoradas`.

---

### Task 3: Servidor: lista, filtro tras revisar, ignoradas y `criterioTexto`

**Files:**
- Modify: `web/flujo.js`, `web/prompts.js`, `web/eliminar.js`
- Test: `web/flujo.test.ts`, `web/prompts.test.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces:
  - `rutaLista(nivel) = path.join(root, 'assets', 'mcer', \`${nivel}.md\`)`; `tIgn(t) = decks/<T>.ignoradas.json` (array `Ign[]`).
  - Revisar: antes de lanzar, si el temario no tiene `level` válido o no existe la lista → `err(400, 'Falta la lista de revisión del nivel <N> (assets/mcer/<N>.md).')`; si `leerLista` falla → `err(400, <error>)`. El prompt recibe la ruta de la lista y las ignoradas vigentes.
  - Tras `revisionValida` OK (al acabar el trabajo, antes de marcar listo): `filtrarRevision` y reescribir `revision.json`; si `descartadas > 0`, línea de registro `Descarté N propuestas (sin criterio, sin prueba o ya ignoradas).` (por el canal de log del trabajo que ya usa `pasoClaude`/`c`).
  - `sugerencia(t, id, 'ignorar', 'revision')`: además añade a `ignoradas.json` `{criterio, evidencia, tipo, titulo, huella: huellaDe(tem, s.cambios), fecha}` si la sugerencia trae `criterio`; no duplica (clave `criterio` + `normalizarTexto(evidencia)`). Solo origen `revision`.
  - `leerTemario`: cada sugerencia de `revision` con `criterio` lleva `criterioTexto` (de la lista del nivel; si no hay lista, sin el campo). **No** se filtra al leer.
  - `promptRevisarTemario({nombre, base, lista, ignoradas})`: añade «Usa la lista de revisión: <ruta>» y, si hay ignoradas, `bloqueDatos(JSON de [{criterio, evidencia, titulo}], 4000)` con «La profe ya ignoró estas; no las repitas.».
  - `eliminar.js` `rutasTemario` incluye `decks/<T>.ignoradas.json`.
  - **Generar:** `generarTemario` comprueba la lista del nivel pedido (mismo error 400, sin lanzar a Claude) y `promptGenerarTemario` recibe `lista` (ruta) y `hermanas` (rutas `decks/<H>.temario.json` de temarios del mismo nivel con otra variante): «Usa la lista: <ruta>. Cubre todos los puntos G; P y V adaptados al público.» y, si hay hermanas, «Versiones del mismo nivel (misma gramática núcleo; vocabulario y orden pueden cambiar): <rutas>».
  - **Revisar:** `promptRevisarTemario` recibe también `hermanas` (excluido el propio temario): «Compara con estas versiones del mismo nivel; un punto que ellas cubren y este no es un error de tipo falta: <rutas>».
  - Helper `hermanasDe(t, nivel) -> string[]` (nombres de temarios con `level === nivel`, distinto de `t`).

- [ ] **Step 1: tests que fallan:**
  - revisar sin `assets/mcer/A1.md` en el `root` de test → 400 con el texto exacto y sin llamadas a Claude.
  - con lista y `alClaude` escribiendo 3 sugerencias (1 válida, 1 sin criterio, 1 con evidencia falsa) → `revision.json` queda con 1; registro contiene `Descarté 2 propuestas`.
  - ignorar `s1` (con criterio) → `ignoradas.json` con 1 entrada y su huella; ignorar otra igual → sigue 1.
  - revisar otra vez con Claude repitiendo la ignorada → filtrada; prompt contiene `<datos_profe>` con su criterio.
  - `leerTemario` → `criterioTexto` correcto; revisión vieja sin `clase` sale intacta.
  - `rutasTemario` incluye `ignoradas.json`.
  - `prompts.test.ts`: `promptRevisarTemario` con `lista` menciona la ruta; con ignoradas usa `bloqueDatos`; con `hermanas` las nombra.
  - generar A2 sin `assets/mcer/A2.md` → 400 con el texto exacto, sin Claude; con lista y una hermana `Temario_Ingles_A2_Adultos` → el prompt contiene la ruta de la lista y `decks/Temario_Ingles_A2_Adultos.temario.json`.
  - revisar con una hermana del mismo nivel → el prompt la nombra; una de otro nivel no.
- [ ] **Step 2:** `npx vitest run web/flujo.test.ts web/prompts.test.ts web/eliminar.test.ts` → FAIL.
- [ ] **Step 3:** implementar (crear `assets/mcer/A1.md` de prueba **solo** dentro del `root` temporal de los tests).
- [ ] **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5:** archivos listos; proponer `feat(temarios): revisión con lista fija, filtro de propuestas y memoria de ignoradas`.

---

### Task 4: Skill `temario` §5 Revisar

**Files:**
- Modify: `.claude/skills/temario/SKILL.md`
- Test: `engine/tests/test_skills_docs.py` (ajustar si comprueba textos de §5)

Contenido nuevo de §5 (además de lo que ya tiene de operaciones):
- Lee `assets/mcer/<NIVEL>.md` (la ruta viene en el prompt) y recorre **cada punto** contra el temario.
- Propón solo lo que puedas atar a un punto (`criterio`) y probar con una cita literal del temario (`evidencia`, dentro de un solo campo). En `falta`, `evidencia: ""`.
- `clase`: `error` si incumple la lista de forma comprobable (falta un punto; un punto se usa antes de enseñarse; algo de otro nivel); `sugerencia` si es opinable (orden, agrupación, redacción).
- Como mucho 12; **0 es una respuesta válida y buena**; errores primero.
- No repitas las ignoradas que vienen en el prompt salvo que su parte del temario haya cambiado.
- `veredicto`: una frase **sin números** («Cumple casi toda la lista A1; falta la familia.»).
- Ejemplo JSON de §5 actualizado con `clase`, `criterio`, `evidencia`.
- Si el prompt trae versiones hermanas: un punto de la lista que ellas cubren y este no → `clase: "error"`, `tipo: "falta"`, `porque` nombra la hermana.

Y en §3 Generar:
- Lee la lista del nivel (ruta en el prompt). Cubre **todos** los puntos G; todos los P y V, adaptando temas, ejemplos y orden al público.
- Si el prompt trae versiones hermanas del mismo nivel, mantén su misma gramática núcleo; el vocabulario y el orden pueden cambiar.

- [ ] **Step 1:** editar §5.
- [ ] **Step 2:** `.venv\Scripts\python -m pytest engine/tests/test_skills_docs.py -q` → PASS (ajustar el test si pide frases viejas).
- [ ] **Step 3:** archivos listos; proponer `docs(skill temario): revisión con lista fija, criterio y prueba`.

---

### Task 5: Web: Error/Sugerencia, criterio, prueba, «Solo errores»

**Files:**
- Modify: `web/public/propuestas.js`, `web/public/temarios.js`, `web/public/style.css`
- Test: `web/front.test.ts` (si se añade una función pura a `comun.js`)

**Interfaces:**
- Consumes: sugerencias con `clase`, `criterio`, `criterioTexto`, `evidencia` (Task 3).
- Produces: `cuentaClases(sugs) -> {errores, sugerencias}` en `comun.js` (solo pendientes; `null` si ninguna trae `clase`).

- [ ] **Step 1: test que falla** en `front.test.ts`: `cuentaClases` con 2 errores pendientes, 1 sugerencia pendiente y 1 error ignorado → `{errores:2, sugerencias:1}`; sin `clase` en ninguna → `null`.
- [ ] **Step 2:** `npx vitest run web/front.test.ts` → FAIL.
- [ ] **Step 3:** implementar:
  - `cuentaClases` en `comun.js`.
  - Resumen de la revisión (`resumenPropuestas` en `temarios.js`): si `cuentaClases` no es `null`, línea «N errores · M sugerencias».
  - Modal (`propuestas.js`): chip «Error» (color `--rojo`) o «Sugerencia» (color `--ciruela`) junto al chip de tipo; bajo «Por qué»: «Criterio: <criterio> · <criterioTexto>» y, si hay evidencia, «Prueba: «<evidencia>»» (texto, nunca HTML). Orden en el modal: errores primero (estable). Interruptor «Solo errores» en la cabecera (solo si hay `clase`), que filtra la navegación y los puntos; no se guarda.
- [ ] **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5:** verificación visual en instancia aparte (`PORT=3002`, sin tocar la del usuario en 3001), con una copia desechable del temario A1 (`decks/Prueba_Revision.*`, borrada al final): captura del modal a 1400 y 640 px con chip, criterio y prueba; «Solo errores» activo.
- [ ] **Step 6:** archivos listos; proponer `feat(web): errores y sugerencias con criterio y prueba en el modal`.
