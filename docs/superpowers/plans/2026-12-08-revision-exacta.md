# Revisión exacta Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Con el mismo temario y las mismas listas, la revisión CEFR da siempre los mismos errores: los calcula el servidor con palabras clave; Claude solo redacta propuestas.

**Architecture:** `leerLista` lee también `[buscar: …]` de cada punto. Una función pura `cobertura` calcula las faltas y lo que es de otro nivel (+2). `fijarErrores`, también pura, mezcla ese cálculo con lo que escribió Claude. `flujo.js` calcula la cobertura antes de llamar a Claude, la pasa en el prompt y fija el resultado al terminar. Las palabras clave se escriben en las 6 listas y se calibran con el temario A1 real.

**Tech Stack:** Node 24 CommonJS (`web/*.js`), vitest, ES modules en `web/public/`; listas Markdown en `assets/mcer/`.

**Spec:** `docs/superpowers/specs/2026-12-08-revision-exacta-design.md`

## Global Constraints

- **Sin git:** nunca `git commit`, `add` ni `push` (CLAUDE.md). Dejar los archivos listos y proponer el mensaje.
- **Sin dependencias nuevas.** Los textos van en español.
- **Datos reales:** no tocar `decks/` ni `media/` en tests ni verificaciones. `assets/mcer/*.md` solo se edita en la Task 4. El temario A1 real (`decks/Temario_Ingles_A1.temario.json`) solo se **lee**.
- **Formato de palabras clave:** `[buscar: a, b c, d]` al final de la línea del punto. Se separan por comas. Una palabra puede ser una frase.
- **Comparación:** se hace sobre `normalizarTexto` (minúsculas, espacios y comillas igualados) y con límite de palabra Unicode a los dos lados (`car` no casa con `career`).
- **Dónde se busca:** títulos de módulo, y en cada unidad `title`, `grammar` y `vocabulary`.
- **Errores:** solo salen de `cobertura`, como falta (punto del nivel con `[buscar]` y ninguna palabra presente) o como otro nivel (palabra de un punto de nivel ≥ nivel+2 presente). Toda propuesta de Claude queda como `sugerencia`.
- **Propuesta creada por el servidor:** `auto: true` y `cambios: []`. Los títulos son «Falta: <texto>» y «Otro nivel: <texto>».
- **Revisión anterior:** se guarda en `decks/<T>.revision.anterior.json`, una sola copia.
- **Al final de cada tarea**, en verde: `npx vitest run` y `.venv\Scripts\python -m pytest engine/tests/test_skills_docs.py -q`.

## Review Focus

1. **Palabras con apóstrofo o comillas tipográficas:** «I’d like» en el temario debe casar con `I'd like` en la lista. Test en Task 1.
2. **Error ya cubierto por Claude:** si Claude escribe una propuesta `falta` con cambios para un punto que el servidor da como falta, se usa la suya (clase `error`) y no se duplica con una creada por el servidor. Test en Task 1.
3. **Propuesta del servidor ignorada:** si la profe ignora una propuesta creada por el servidor, no vuelve en la siguiente revisión. Test en Task 2.
4. **Lista sin palabras clave:** un nivel cuya lista no tiene ningún `[buscar]` da 0 errores y no falla. Test en Task 1.
5. **Propuesta `auto` en el modal:** no ofrece «Aplicar». Su vista dice «Sin cambios propuestos: añade el punto al temario o ignórala.», no «ya no se puede aplicar». Test en Task 2.

---

### Task 1: Palabras clave, `cobertura` y `fijarErrores` (puras)

**Files:**
- Modify: `web/temarios.js`. Mover el comentario «Quita sugerencias no verificables…» encima de `filtrarRevision`, que hoy está sobre `NIVELES_MCER`.
- Test: `web/temarios.test.ts`.

**Interfaces:**
- Produces:
  - `leerLista(texto, nivel) -> {ok:true, puntos: Map<id,texto>, senales: Map<id,string[]>} | {ok:false, error}`. El texto del punto no incluye ` [buscar: …]`. Un punto sin `[buscar]` no aparece en `senales`.
  - `cobertura(tem, senales, puntos, nivel) -> {faltas: [{criterio, texto, palabras}], otroNivel: [{criterio, texto, palabra, evidencia}]}`. `senales` y `puntos` llevan los puntos de todos los niveles.
    - **faltas:** puntos del propio `nivel` sin ninguna palabra presente.
    - **otroNivel:** puntos de nivel ≥ nivel+2 con alguna palabra presente; `palabra` es la primera que casó y `evidencia` es el texto original del campo donde casó.
    - **Orden:** el de la lista (por id).
  - `fijarErrores(tem, rev, cob, ignoradas) -> {rev, descartadas}`. Recibe una `rev` ya pasada por `filtrarRevision`.
    1. Toda sugerencia con `clase: 'error'` pasa a `'sugerencia'`.
    2. Se descarta una sugerencia `tipo: 'falta'` cuyo criterio tiene señales y no está en `cob.faltas` (cuenta en `descartadas`).
    3. Por cada falta: si hay una sugerencia `tipo: 'falta'` con ese criterio, pasa a `error`. Si no, se crea `{id, tipo:'falta', clase:'error', criterio, evidencia:'', titulo:'Falta: '+texto, porque:'Ninguna unidad menciona: '+palabras.join(', ')+'.', donde:'', estado:'pendiente', cambios:[], auto:true}`.
    4. Por cada otroNivel: si hay una sugerencia `tipo` `sobra` o `cambiar` con ese criterio, pasa a `error`. Si no, se crea una con `tipo:'sobra'`, `evidencia`, `titulo:'Otro nivel: '+texto` y `porque:'Aparece «'+palabra+'», que es de '+nivelDelCriterio+'.'`.
    5. Las creadas que coinciden con una ignorada vigente (misma regla que en `filtrarRevision`) no se añaden.
    6. Los ids nuevos siguen `s<n>` sin chocar con los existentes. Los errores van primero y se mantiene el orden estable. No muta nada.

- [ ] **Step 1: tests que fallan**
  - **leerLista:**
    - con `- A1-V6: Familia. [buscar: family, familia]` → `puntos.get('A1-V6') === 'Familia.'` y `senales.get('A1-V6')` igual a `['family','familia']`;
    - sin `[buscar]` → no está en `senales`.
  - **cobertura:**
    - un tem con una unidad de vocabulario «Family members» y otra de gramática «I’d like a coffee», con las señales `A1-V6:[family]`, `A1-G20:[i'd like]`, `A1-V16:[bus, train]`, `B1-G8:[second conditional]` y `A2-G5:[going to]` → `faltas` = `[A1-V16]`;
    - el mismo tem con «second conditional» en un campo → `otroNivel` = `[B1-G8]`, con la evidencia del campo; `A2-G5` presente no cuenta, porque es nivel+1;
    - `car` no casa con «career»;
    - una lista sin señales → `{faltas:[], otroNivel:[]}`.
  - **fijarErrores:**
    - una rev de Claude con `[{s1 error A1-V16 falta con cambios}, {s2 error A1-G1 cambiar}, {s3 sugerencia A1-V6 falta}]` y `cob.faltas=[A1-V16, A1-V2]` (`A1-V6` tiene señales y está cubierto) da:
      - `s1` como error (con sus cambios);
      - una nueva `auto` para `A1-V2`, con id `s4`;
      - `s2` como sugerencia;
      - `s3` descartada, con `descartadas === 1`;
    - con una ignorada vigente de `{criterio:'A1-V2', tipo:'falta'}`, la `auto` no aparece.
- [ ] **Step 2:** `npx vitest run web/temarios.test.ts` → FAIL.
- [ ] **Step 3:** implementar. Hay que exportar `cobertura` y `fijarErrores`. La comparación usa `normalizarTexto` en los dos lados y una regex con la palabra escapada y `(?<![\p{L}\p{N}])…(?![\p{L}\p{N}])` con flag `u`.
- [ ] **Step 4:** `npx vitest run` → PASS.

---

### Task 2: Servidor: cobertura en el flujo de revisar

**Files:**
- Modify: `web/flujo.js` (`cargarListas` también junta `senales`; revisar; `vista`), `web/prompts.js` (`promptRevisarTemario`), `web/eliminar.js` (`rutasTemario`).
- Test: `web/flujo.test.ts`, `web/prompts.test.ts`, `web/eliminar.test.ts`.

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `promptRevisarTemario({…, errores})`. `errores` es `[{criterio, tipo:'falta'|'otro_nivel', texto}]`. Si no está vacío, añade la línea «La web ya calculó estos errores; escribe una propuesta con cambios para cada uno (tipo falta, o sobra/cambiar si es de otro nivel). Tu `clase` no cuenta: los errores los decide la web.» seguida de `bloqueDatos(JSON.stringify(errores), 4000)`.

- [ ] **Step 1: tests que fallan** en `flujo.test.ts`, en `describe('revisión objetiva')`. Las listas de prueba de `ponerLista` llevan `[buscar: …]`.
  - **Revisar:**
    - el prompt contiene el bloque de errores con el criterio que falta;
    - al terminar, ese criterio sale como `error`, de Claude si escribió la falta y `auto` si no;
    - un «error» propio de Claude sale como `sugerencia`;
    - el registro dice «Descarté …» cuando se descarta algo.
  - **Repetibilidad:** dos revisiones seguidas, con Claude escribiendo cosas distintas, dan el mismo conjunto de criterios con `clase: 'error'`.
  - **Revisión anterior:** la previa queda en `decks/<T>.revision.anterior.json`; una revisión que sale mal no la toca.
  - **`leerTemario`:** una sugerencia `auto` tiene `vista.error === 'Sin cambios propuestos: añade el punto al temario o ignórala.'`.
  - **Ignorar:** se puede ignorar una `auto`; la siguiente revisión no la repite.
  - **`rutasTemario`** incluye `revision.anterior.json` (en `eliminar.test.ts`).
  - **`promptRevisarTemario`** con `errores` lleva el bloque y sin él no lo lleva (en `prompts.test.ts`).
- [ ] **Step 2:** los tests → FAIL.
- [ ] **Step 3:** implementar.
  - **Antes de Claude:** en revisar, `cobertura(tem, l.senales, l.puntos, tem.level)`.
  - **Al validar bien:** primero se copia la revisión anterior, la que había antes de este trabajo, `propuestasAntes`, si existía. Después van `filtrarRevision` y luego `fijarErrores`. Se escribe una sola vez y se registra el total descartado.
  - **Vista:** con `auto` y sin cambios, el texto nuevo; si no, `SIN_CAMBIOS` como hoy.
- [ ] **Step 4:** `npx vitest run` → PASS.

---

### Task 3: Skill `temario` §5

**Files:** Modify `.claude/skills/temario/SKILL.md`. Test `engine/tests/test_skills_docs.py`: ajustarlo solo si comprueba frases viejas.

- [ ] **Step 1:** editar §5:
  - los errores los decide la web con las palabras `[buscar]` de las listas;
  - el prompt trae los errores calculados, y Claude escribe una propuesta con `cambios` para cada uno, con `criterio` igual y `tipo` falta (o sobra/cambiar si es de otro nivel);
  - todo lo demás que proponga es `sugerencia`;
  - no hay que buscar más «faltas» por su cuenta salvo en puntos sin `[buscar]`, y esas quedan como sugerencia.

  Además, actualizar la línea «La web descarta…».
- [ ] **Step 2:** pytest y vitest → PASS.

---

### Task 4: Palabras clave en las 6 listas y calibración con el A1 real

**Files:** Modify `assets/mcer/A1.md` … `C2.md` (solo añadir `[buscar: …]`; no cambiar textos ni ids) y la cabecera de cada lista (una línea que explique `[buscar]`). Crear `scripts/cobertura.js`: CLI de solo lectura, `node scripts/cobertura.js <Temario>`, que imprime las faltas y lo de otro nivel con `cargarListas`/`cobertura`.

- [ ] **Step 1:** escribir las palabras de cada punto G y V, y de los P cuando se pueda. Van en inglés y en español, como aparecerían en un temario («family, familia, mother, father»). En niveles ≥ B1, solo palabras **específicas** de la estructura («would have», «third conditional»), nunca palabras comunes como «will», «can» o «have».
- [ ] **Step 2:** `node scripts/cobertura.js Temario_Ingles_A1`. Lo esperado:
  - **faltas:** incluyen `A1-V6` (familia), `A1-V16` (transporte), `A1-G20` (I'd like), `A1-G27` (will/planes) y `A1-G26` (conectores);
  - **ningún error absurdo:** por ejemplo, un punto que el temario sí enseña de forma literal;
  - **otroNivel:** vacío o justificable.

  Ajustar las palabras hasta que cuadre y anotar en el informe la salida final.
- [ ] **Step 3:** `leerLista` lee bien las 6 listas (comando de la Task 4 del plan anterior), y `npx vitest run` → PASS.
