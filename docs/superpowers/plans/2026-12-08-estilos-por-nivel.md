# Estilos por nivel y menú plegable Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cada nivel (A1–C2) tiene su paleta de colores, que se aplica al Word/PDF del temario y a las presentaciones de sus clases. Desde la web se elige, se ve la vista previa y se vuelve a exportar todo el material del nivel. El menú lateral se pliega a iconos.

**Architecture:**
- **Datos:**
  - Las paletas están en `assets/paletas.json`, una sola fuente que leen el motor y la web.
  - La elección de cada nivel está en `assets/estilos.json`.
- **Derivación:** el cálculo de colores derivados y la corrección de contraste existe dos veces, en Python (`engine/paletas.py`) y en JS (`web/estilos.js`). Un archivo de vectores compartido obliga a que las dos den lo mismo.
- **Motor:** `build_deck` y `build_docx` usan la paleta del nivel.
- **Servidor:** expone las paletas, guarda la elección, cuenta el material viejo y mete en la cola las reexportaciones.
- **Front:** una vista «Estilos» nueva y el menú plegable.

**Tech Stack:** Python 3 (`engine/`, pytest, python-pptx, python-docx); Node 24 CommonJS (`web/*.js`, vitest); ES modules en `web/public/`.

**Spec:** `docs/superpowers/specs/2026-12-08-estilos-por-nivel-design.md`

## Global Constraints

- **Sin git:** nunca `git commit`, `add` ni `push` (CLAUDE.md). Dejar los archivos listos y proponer el mensaje.
- **Sin dependencias nuevas.** Los textos van en español.
- **Datos reales:** no tocar `decks/`, `media/` ni `assets/estilos.json` en tests ni verificaciones. Los tests usan un root temporal o `tmp_path`.
- **«original» no cambia nada:** con «original», o sin `assets/estilos.json`, los colores de las presentaciones son los de `Theme.platform()` y los del Word, las constantes actuales (`1B365D`, `D4E3EB`, `F0F4F8`, `CBD5E0`, `2D3748`, `718096`), byte a byte.
- **Plantilla propia:** una clase con plantilla propia (`_use_template`) ignora la paleta, nunca cuenta como vieja y «Aplicar a todo» se la salta.
- **Nivel:** sin nivel, o con un nivel fuera de A1–C2, se usa «original».
- **Color:** formato `#RRGGBB`.
- **Contraste:** el texto blanco sobre el principal debe llegar a 4.5:1 (luminancia relativa WCAG). Si no llega, se oscurece en pasos de 5 % hacia el negro hasta llegar. Se guarda lo que eligió la profe y se corrige al usarlo.
- **Al final de cada tarea:** `npx vitest run` y `.venv\Scripts\python -m pytest engine/tests -q` en verde.

## Review Focus

1. **Paridad Python/JS:** la misma paleta y el mismo principal dan exactamente los mismos colores derivados y corregidos en los dos lenguajes. Test con vectores compartidos en las Tasks 1 y 2.
2. **«original» idéntico a hoy:** sin `estilos.json`, el Word y la presentación salen con los mismos colores que antes. Test en la Task 1.
3. **`estilos.json` dañado o a medio escribir:** el motor y la web usan «original» y no fallan. La web avisa. Tests en las Tasks 1 y 2.
4. **«Aplicar a todo» con trabajos en marcha:** lo que ya está ocupado no se encola dos veces y lo demás entra en la cola. Test en la Task 2.
5. **Menú plegado con teclado y lector de pantalla:** cada icono es un enlace con nombre accesible y el botón de plegar tiene `aria-expanded`. Test o verificación en la Task 4.

---

### Task 1: Motor: paletas, tema y Word por nivel

**Files:**
- Create: `assets/paletas.json`, `engine/paletas.py`, `engine/tests/test_paletas.py` y `engine/tests/fixtures/paletas_vectores.json`.
- Modify: `engine/theme.py` (`Theme.from_paleta`), `engine/build.py` (elegir el tema por nivel), `engine/temario_docx.py` (colores por parámetro) y `engine/paths.py` (si hace falta, la ruta de `assets/estilos.json`).
- Test: `engine/tests/test_theme.py`, `engine/tests/test_temario_docx.py` y `engine/tests/test_build.py`, que deben seguir pasando.

**Interfaces:**
- Produces:
  - **`assets/paletas.json`:** `{"version":1,"paletas":[{"id","nombre","principal","oscuro","claro","tinte50","tinte100","fondo":[3],"acentos":[5],"word":{…}?}]}`.
    - Son 8: `original` (los valores de hoy, con bloque `word` = `{banda:"1B365D", titulo:"D4E3EB", zebra:"F0F4F8", borde:"CBD5E0"}`) y 7 más.
    - Ids de las 7: `oceano`, `bosque`, `ciruela`, `terracota`, `pizarra`, `mostaza`, `turquesa`.
    - Cada una pasa el contraste de su principal.
  - **`engine/paletas.py`:**
    - `cargar_paletas(root) -> dict[id, dict]`;
    - `leer_estilos(root) -> dict` (vacío si no existe o está dañado);
    - `derivar(paleta, principal|None) -> dict`, que calcula `oscuro`, `claro`, `tinte50` y `tinte100` si cambia el principal, mezclando con negro al 25 %, con blanco al 30 %, con blanco al 92 % y con blanco al 80 %;
    - `corregir_contraste(hex) -> hex`;
    - `paleta_de_nivel(root, nivel) -> dict` (ya derivada y corregida).
  - **Tema:** `Theme.from_paleta(p) -> Theme`.
    - Correspondencia: primary=principal, dark=oscuro, light=claro, pink50=tinte50, pink100=tinte100, rose=acentos[1], bg_gradient=fondo y accents=acentos.
    - Los demás colores son los de `platform()`.
    - Con «original» debe ser igual a `Theme.platform()`.
  - **Word:** `build_docx(t, out, colores=None)`, donde `colores` es `{banda, titulo, zebra, borde}`; sin él, las constantes actuales. Las paletas sin `word` lo calculan así: banda=oscuro, titulo=tinte100, zebra=tinte50, borde=tinte100.
  - **Llamadas:** `build_deck` (sin `theme` explícito y sin plantilla) usa `Theme.from_paleta(paleta_de_nivel(ROOT, deck.meta.level))`. `cli _export_temario` pasa los colores de `paleta_de_nivel(ROOT, t.level)`.
  - **Vectores:** `paletas_vectores.json` = `[{"paleta":id,"principal":hex|null,"esperado":{principal,oscuro,claro,tinte50,tinte100}}]`, con al menos 6 casos: uno con un principal claro que hay que corregir y otro con «original».

- [ ] **Step 1: tests que fallan**
  - «original» da `Theme.platform()`;
  - sin `estilos.json`, el tema de un deck A2 es el de hoy;
  - con `{"niveles":{"A2":{"paleta":"oceano"}}}` en un root temporal, el `primary` es el de océano;
  - un deck con plantilla ignora la paleta;
  - `build_docx` sin colores da los colores de hoy, y con colores, los nuevos (se comprueba el `w:fill` de la banda y de las filas alternas);
  - los vectores se cumplen;
  - un `estilos.json` dañado da «original».
- [ ] **Step 2:** pytest → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** `.venv\Scripts\python -m pytest engine/tests -q` → PASS.

---

### Task 2: Servidor: estilos, material viejo y «Aplicar a todo»

**Files:**
- Create: `web/estilos.js` y `web/estilos.test.ts`.
- Modify: `web/rutas.js` (rutas), `web/flujo.js` (reexportar), `web/estado.js` (acción `reexportar` si hace falta) y `web/rutas.test.ts`.

**Interfaces:**
- Consumes: `assets/paletas.json` y `engine/tests/fixtures/paletas_vectores.json` (Task 1).
- Produces:
  - **Funciones puras de `web/estilos.js`:**
    - `cargarPaletas(root)`;
    - `leerEstilos(root) -> {niveles, error?}`;
    - `derivar(paleta, principal)`;
    - `corregirContraste(hex)`;
    - `guardarNivel(root, nivel, {paleta, principal}) -> {ok}|{ok:false, error}`, que valida y pone `cambiado` (ISO) solo si algo cambia; escribe en un temporal y luego renombra.
  - **`GET /api/estilos`** → `{paletas, niveles: {A1..C2: {paleta, principal|null, efectivo: {…colores corregidos}, corregido: bool, cambiado|null, viejos: n, total: n}}, error?}`.
    - `viejos` cuenta los PDF exportados (temarios del nivel y clases del nivel sin plantilla) con fecha anterior a `cambiado`.
    - `total` es lo que «Aplicar» volvería a exportar.
  - **`PUT /api/estilos/:nivel`**, con cuerpo `{paleta, principal|null}` → 200, o 400 con `error` en español.
  - **`POST /api/estilos/:nivel/aplicar`** mete en la cola la reexportación de lo exportado de ese nivel:
    - temarios con `exportarTemario(t,'pdf')`;
    - clases en `listo` sin plantilla, con la nueva acción `reexportar` (`listo` → `exportando` → `listo`, el mismo paso que `aprobar` con `export`).
    - Lo que ya está en curso o en cola se salta.
    - Devuelve `{ok, encolados: n, saltados: n}`.
- [ ] **Step 1: tests que fallan**
  - los vectores compartidos se cumplen en JS;
  - `guardarNivel` valida el nivel, la paleta y el color, y pone `cambiado` solo si algo cambia;
  - un `estilos.json` dañado → `GET` da los niveles en «original» con `error`;
  - `viejos` cuenta bien con mtimes simulados en un root temporal;
  - «Aplicar» encola los temarios y las clases del nivel, se salta las clases con plantilla y lo que está ocupado, y no toca otros niveles;
  - `reexportar` desde `listo` lanza la exportación y desde otra fase da 409.
- [ ] **Step 2:** vitest → FAIL.
- [ ] **Step 3:** implementar. Para lanzar y encolar se reutiliza lo que ya existe (`puerta`, `encolar`, `lanzar` y `pasoMotor`).
- [ ] **Step 4:** `npx vitest run` → PASS.

---

### Task 3: Web: vista «Estilos»

**Files:**
- Create: `web/public/estilos.js`.
- Modify: `web/public/index.html` (vista `vista-estilos` y enlace del menú `data-ruta="estilos"`), `web/public/main.js` (ruta `#/estilos`) y `web/public/style.css`.
- Test: `web/front.test.ts`, para las funciones puras que se añadan.

**Interfaces:**
- Consumes: los endpoints de la Task 2.

- [ ] **Step 1:** construir la vista.
  - **Tarjetas:** una por nivel, con:
    - las muestras de las 8 paletas, como botones de radio accesibles;
    - `<input type="color">` para el principal y un botón «Volver al color de la paleta»;
    - la vista previa en vivo: una mini portada del Word (banda con el título y una tabla con filas alternas) y una mini diapositiva (fondo en degradado, título en el principal y acentos);
    - si el color se corrigió, el aviso «Oscurecido para que el texto se lea»;
    - la línea «N archivos con colores viejos»;
    - el botón «Aplicar a todo <nivel>», que pide confirmar («Se volverán a exportar N archivos en segundo plano.») y avisa de cuántos se encolaron.
  - **Guardado:** al elegir una paleta o soltar el color, se llama a `PUT` y se vuelve a pedir `GET`.
- [ ] **Step 2:** `npx vitest run` → PASS.
- [ ] **Step 3: verificación visual** en una instancia aparte (`PORT=3002`, sin tocar la de 3001) con un root temporal o una copia de `assets/estilos.json` que se restaura al acabar. Capturas a 1400 y 640 px.

---

### Task 4: Menú lateral plegable

**Files:** Modify `web/public/index.html`, `web/public/main.js` (o `ui.js`) y `web/public/style.css`. Test: `web/front.test.ts`, si hay lógica pura.

- [ ] **Step 1:**
  - **Botón:** arriba del menú, con `aria-expanded` y `aria-controls="nav"`, que alterna la clase `plegado` en `.lateral`.
  - **Barra plegada:** de unos 64 px, con un icono SVG en línea por enlace (Crear, Temarios, Mis presentaciones, Pendientes y Estilos) y el botón de tema.
  - **Accesibilidad:** el texto se esconde de forma visual pero el lector lo sigue leyendo, y hay un `title` como tooltip.
  - **Pendientes:** su cuenta se ve como un número pequeño sobre el icono.
  - **Estado:** se guarda en `localStorage` (`menuPlegado`).
  - **Móvil (≤ 760 px):** el menú sigue como hoy y el botón se oculta.
  - **Animación:** se respeta `prefers-reduced-motion`.
- [ ] **Step 2:** `npx vitest run` → PASS.
- [ ] **Step 3:** verificación visual en 3002: menú abierto, plegado y con foco de teclado, a 1400 y 640 px.
