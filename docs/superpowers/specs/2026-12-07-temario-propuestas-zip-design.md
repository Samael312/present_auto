# Temarios: propuestas en modal (revisión CEFR y cambios de Claude) + exportar todo en .zip

Fecha: 2026-12-07 · Estado: borrador para aprobar

## Por qué

Hoy la profe no ve **qué cambiaría** una sugerencia de la revisión CEFR: solo un título, un porqué y, en
`reorganizar`, frases cortas. Y «Pedir cambio a Claude» reescribe el temario **directamente**, sin explicar el
porqué; solo queda «Deshacer». Quiere decidir cada cambio viendo antes → después y el porqué, con Aplicar /
Ignorar, y que nada cambie sin su sí.

Además, cuando el nivel está terminado (temario + todas sus presentaciones), quiere bajarlo **todo en un .zip**.

## Objetivos

1. Un **modal grande** que muestra propuestas de una en una: tipo, título, porqué, dónde, y **antes → después**
   de lo que toca. Botones Aplicar / Ignorar, navegar ← →.
2. El mismo modal para la **revisión CEFR** y para **«Pedir cambio a Claude»**.
3. «Pedir cambio a Claude» pasa a **propuesta primero**: Claude no toca el temario; escribe propuestas con su
   porqué. El temario solo cambia al pulsar Aplicar.
4. Botón **«Descargar todo (.zip)»** en el temario: temario (Word + PDF) + todas las presentaciones del curso
   enlazado (.pptx + .pdf) por módulo. Solo activo cuando todo está listo.

## No objetivos

- No cambia cómo se generan ni se importan temarios.
- No se edita el texto de una propuesta dentro del modal (se aplica y luego se retoca en el editor).
- No hay zip de cursos sueltos sin temario (solo desde la página del temario).

## Anti-objetivos (sería un fallo aunque funcione)

- Que algo cambie el temario sin que la profe pulse Aplicar.
- Que el modal enseñe un antes/después que no coincide con lo que de verdad hace Aplicar.
- Un zip con huecos sin avisar (clases a medias, temario viejo).

## Enfoques considerados

- **A. Modal, una propuesta por vez** ← elegido por la profe. Foco y antes/después claro. Tapa el temario: se
  compensa con «Ver en el temario».
- B. Panel lateral con tarjetas: más contexto, poco ancho para comparar, más trabajo.
- C. Propuestas dentro del editor: todo en su sitio, pero mezcla editar con decidir.

Para los cambios de Claude:
- 1. Aplicar directo y luego mostrar qué cambió (Mantener/Deshacer).
- **2. Propuesta primero** ← elegido: un solo modelo mental con la revisión, y nada cambia sin su sí.

## Diseño

### Formato de propuestas (uno solo para los dos orígenes)

Mismo formato que `sugerencias` de `decks/<T>.revision.json` (tipo, titulo, porque, donde, estado, cambios con
las operaciones de siempre). Nuevo archivo para los cambios pedidos:

`decks/<T>.cambio.json`
```json
{"version": 1, "temario_updated": "<updated del temario>", "fecha": "…Z",
 "pedido": "<texto de la profe>",
 "resumen": "Una frase: qué propone.",
 "sugerencias": [ {"id": "c1", "tipo": "cambiar", "titulo": "…", "porque": "…", "donde": "…",
                   "estado": "pendiente", "cambios": [ … ]} ]}
```
- `porque`: 1–2 frases sobre **por qué ese cambio cumple lo pedido** (no cita el MCER salvo que venga al caso).
- Ids `c1`, `c2`… Un pedido de varias cosas → varias propuestas; una reorganización → una sola con todas sus ops.
- Solo hay **un** cambio pedido vivo: pedir otro reemplaza `cambio.json` (si quedan pendientes, la web pide
  confirmar antes de lanzarlo).

### Skill `temario`, modo cambiar

Reescribir §4: **no toques el temario**; escribe `decks/<T>.cambio.json` con el formato de arriba y las mismas
reglas de operaciones que §5. Si lo pedido no se puede expresar con operaciones, `NECESITA_ACCION`.
§6: solo escribe `temario.json` (generar), `revision.json` (revisar) o `cambio.json` (cambiar).

### Servidor (`web/flujo.js`, `web/temarios.js`, `web/prompts.js`, `web/rutas.js`)

- `promptCambioTemario`: pide `cambio.json`, no tocar el temario.
- Trabajo `cambio`: igual que `revisar` (guarda el temario antes y lo restaura si Claude lo tocó); valida
  `cambio.json` (formato, ids, `temario_updated` = el actual). Fuera el `.prev` + `cambioEnCurso` de este paso.
- `sugerencia(t, id, accion)` sirve a los dos orígenes: `origen: 'revision' | 'cambio'` (ruta
  `POST /api/temarios/:t/sugerencias/:id` con `{accion, origen}`; sin `origen` = `revision`, compatible).
- **Deshacer**: antes de aplicar cualquier propuesta se guarda `decks/<T>.temario.prev.json`. «Deshacer último
  cambio» (ya existe) vuelve a esa copia. Guardar a mano desde el editor la borra (como hoy con el cambio).
- **Vista antes → después** por propuesta, calculada en el servidor con las mismas operaciones que usa Aplicar
  (`aplicarTodas` sobre una copia). Nueva función pura `vistaCambios(tem, cambios)` en `web/temarios.js`:
  ```js
  [{tipo: 'unidad', id: 'u2', numero: 2, estado: 'nueva'|'quitada'|'cambiada'|'movida',
    antes: {title, grammar, vocabulary, modulo} | null, despues: {…} | null},
   {tipo: 'modulo', id: 'm3', estado: 'nuevo'|'quitado'|'renombrado'|'movido', antes: {title, pos}, despues: {…}}]
  ```
  Compara por id el temario antes y después. Si no se puede aplicar → `{error}` y la propuesta sale como
  «Ya no se puede aplicar». Se añade como `vista` a cada sugerencia en `GET /api/temarios/:t` (para `revision` y
  para `cambio`), junto a la `descripcion` que ya existe.
- `GET /api/temarios/:t` añade `cambio` (con `vista`) y `zip: {listo: bool, faltan: [texto…]}`.

### Modal de propuestas (`web/public/temarios.js` + `ui.js` si hace falta un modal grande)

```
┌ Revisión CEFR · Propuesta 2 de 9 ───────────────────── [×] ┐
│ [Cambiar]  Adelantar a / an a la Unidad 2                     │
│ Por qué: En la U2 ya se dice "I'm a teacher", pero…           │
│ Dónde: Unidades 2 y 8                        Ver en el temario│
│ ┌ Unidad 2 · Identidad y Datos Personales ─────────────────┐ │
│ │ Gramática  Antes                │ Después                 │ │
│ │  To Be (afirmativas).           │ To Be (afirmativas) y   │ │
│ │                                 │ +artículo a/an+ …       │ │
│ └──────────────────────────────────────────────────────────┘ │
│ ← Anterior    [Ignorar]  [Aplicar]    Siguiente →   ● ● ○ ○ │
└───────────────────────────────────────────────────────────────┘
```
- Ancho ~min(960px, 95vw), alto máx. 90vh con scroll interno; en móvil, pantalla completa y antes/después uno
  bajo otro.
- Por cada elemento de `vista`: tarjeta con antes | después por campo cambiado. Diferencias **palabra a palabra**
  (añadido en verde subrayado, quitado en rojo tachado). Unidad nueva = solo «después»; quitada = solo «antes»
  tachado; movida = «Módulo X → Módulo Y».
- Cabecera: origen («Revisión CEFR» / «Tu pedido: …»), contador, puntos de estado (pendiente/aplicada/ignorada).
- Aplicar / Ignorar → pasa sola a la siguiente pendiente. Las ya decididas se ven con su sello y sin botones.
  Al acabar todas: «Listo: N aplicadas, M ignoradas» + Cerrar.
- **«Aplicar todas las pendientes»** (secundario, pide confirmar). Se aplican en orden; las que ya no se puedan
  quedan «Ya no se puede aplicar».
- **«Ver en el temario»**: cierra el modal, baja a la unidad y la resalta 2 s.
- Con cambios sin guardar en el editor: Aplicar pide guardar antes (como hoy).
- Teclado: ← → navegan, Esc cierra; foco atrapado dentro.

### Página del temario

- La sección «Revisión CEFR» queda como **resumen**: veredicto, fecha, «N pendientes de M», aviso si el temario
  cambió, y botón **«Ver propuestas»** (abre el modal). Igual para «Cambio pedido»: el pedido, el resumen y
  «Ver propuestas».
- Al terminar Claude una revisión o un cambio con esta página abierta, el modal **se abre solo**.
- El botón «Deshacer último cambio de Claude» pasa a «Deshacer último cambio aplicado».

### Exportar todo (.zip)

- Botón **«Descargar todo (.zip)»** en la cabecera, junto a Exportar Word/PDF.
- Activo solo si: hay curso enlazado; todas sus clases tienen .pptx y .pdf; el temario tiene Word y PDF
  exportados y no más viejos que el temario. Si no, apagado con el porqué debajo
  («Faltan 3 clases: 9, 14, 20», «Exporta el temario en Word y PDF»).
- `GET /api/temarios/:t/zip` → `<Temario>.zip`, hecho al vuelo (sin guardarlo):
  ```
  Temario_Ingles_A1/
    Temario_Ingles_A1.docx
    Temario_Ingles_A1.pdf
    Módulo 1 - …/Unidad_1_…/Unidad_1_….pptx + .pdf
    …
  ```
  Las carpetas de módulo/unidad son las mismas que ya hay en `media/output/<curso>/`.
- Zip escrito en JS sin dependencias (`zlib.deflateRawSync` + `zlib.crc32`, Node 24), nombres en UTF-8
  (bit 11) por los acentos. Función pura + tests.

## Restricciones

- Sin dependencias nuevas (el proyecto solo tiene vitest).
- Todo lo de la profe sigue siendo dato no confiable en los prompts (`bloqueDatos`).
- Rutas solo dentro de `media/output/` (las descargas seguras de `files.js`).
- Tests vitest para: `vistaCambios`, el zip (abre con un lector y CRC bien), `sugerencia` con `origen`,
  validación de `cambio.json`, `zip.listo/faltan`.

## Calls mías (revisar)

- Un solo cambio pedido vivo a la vez (`cambio.json` se reemplaza).
- Deshacer pasa a cubrir cualquier propuesta aplicada (antes solo el cambio de Claude).
- «Aplicar todas» existe pero es secundario y pide confirmar.
- El zip exige temario exportado y al día; no lo exporta solo.

## Decisiones tras la revisión del constructor (calls mías)

- **Deshacer y estados.** `.temario.prev.json` guarda también qué se aplicó: `{origen, ids[]}` en
  `decks/<T>.prev.info.json`. Deshacer devuelve esas propuestas a `pendiente`. «Aplicar todas» es **un** punto
  de deshacer (todas sus propuestas). Solo se deshace lo último.
- **Zip y curso desfasado.** Si el curso tiene cambios del temario sin llevar (`diffSync` con cambios no hechos),
  el zip está bloqueado: `faltan` dice «Lleva los cambios del temario al curso».
- **Clase lista = al día.** Una clase cuenta solo si su fase por archivos es `listo` (`faseDeArchivos`: .pptx y
  .pdf existen y no son más viejos que su `deck.json`). Si no, va en `faltan` con su número.
- **Renumerar no es cambio.** `vistaCambios` solo muestra lo que tocan las operaciones: unidad/módulo nuevo,
  quitado, campos editados, o movido por `mover_*`. Las unidades que solo cambian de número no salen.
- **Validar `cambio.json`.** El trabajo falla (Reintentar) si el formato o los ids no valen, o si **ninguna**
  propuesta se puede aplicar. Si alguna sí y otra no, sale bien y la mala se ve «Ya no se puede aplicar».
- **Cruce revisión ↔ cambio.** Aplicar de un origen solo toca su archivo. El otro muestra «El temario cambió desde
  esta propuesta» y su `vista` se recalcula sobre el temario actual; si una ya no aplica, sale como tal.
- **Nombres del zip.** Carpeta raíz y archivos del temario con el nombre del **temario**
  (`Temario_Ingles_A1/Temario_Ingles_A1.docx`); dentro, las carpetas de módulo/unidad tal como están en
  `media/output/<curso>/`. Clases sin módulo (`group: ''`) van en la raíz.

## Lo que queda al constructor

- Algoritmo de diff palabra a palabra (LCS simple vale).
- Estilos exactos del modal dentro de la paleta actual.
- Mensajes de error concretos.
