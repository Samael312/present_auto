# Revisión CEFR objetiva: lista fija por nivel, pruebas y errores vs sugerencias

Fecha: 2026-12-07 · Estado: borrador para aprobar

## Por qué

La profe pidió dos revisiones CEFR seguidas del mismo temario y salieron propuestas totalmente distintas. No sabe
si Claude encuentra errores reales o "busca errores por buscar". Causa: el prompt es abierto («compara con el MCER,
de 0 a 12 sugerencias»), no hay una vara fija, se mezclan errores objetivos con opiniones y no recuerda lo ignorado.

## Objetivos

1. Una **lista fija por nivel** (A1–C2), en archivos que la profe puede leer y corregir. La revisión recorre esa
   lista y nada más.
2. Cada propuesta **cita el punto de la lista** que incumple y **la prueba** (texto exacto del temario). Sin prueba,
   no hay propuesta.
3. Cada propuesta es **Error** (objetivo) o **Sugerencia** (opinión). En la web se ven separadas.
4. «**0 propuestas**» es una respuesta válida y buena.
5. La revisión **no repite** lo que la profe ya ignoró (salvo que esa parte del temario haya cambiado).

Éxito: dos revisiones seguidas del mismo temario dan los mismos **errores**; las sugerencias pueden variar algo.

## No objetivos

- No cambia «Pedir cambio a Claude».
- No hay doble revisión ni comprobaciones sin Claude (opciones B y C, descartadas por ahora).
- No se traducen ni se citan textos oficiales con derechos: la lista es un resumen propio.

## Anti-objetivos

- Una propuesta cuyo criterio no está en la lista, o cuya prueba no está en el temario, llega a la profe.
- La lista se vuelve una caja negra que la profe no puede tocar.

## Enfoques considerados

- **A. Lista fija + pruebas + Error/Sugerencia + memoria de ignoradas** ← elegido.
- B. Doble revisión con consenso: más fiable, el doble de tiempo. Se puede sumar después.
- C. Solo reglas automáticas: estable pero ciego a lo que no esté programado.

## Diseño

### Listas por nivel: `assets/mcer/<NIVEL>.md`

Markdown legible, en español, con ids estables por punto:

```markdown
# A1 — Lista de revisión

## Puede hacer (MCER)
- A1-P1: Presentarse y presentar a otros; preguntar y responder sobre datos personales.
- …

## Gramática (Core Inventory)
- A1-G1: Verbo to be: afirmativa, negativa, preguntas y respuestas cortas.
- …

## Vocabulario y temas
- A1-V1: Familia y relaciones cercanas.
- …
```

- Fuentes: descriptores «puede hacer» del MCER y el *British Council – EAQUALS Core Inventory for General English*,
  resumidos con palabras propias. Cabecera con las fuentes.
- La web lee el archivo; si falta el del nivel, revisar falla con «Falta la lista de revisión del nivel X
  (assets/mcer/X.md).»
- Se entrega **A1 primero** y la profe lo revisa antes de escribir A2–C2.

### Formato de la revisión (`decks/<T>.revision.json`), campos nuevos por sugerencia

```json
{"id": "s1", "clase": "error", "criterio": "A1-G4", "evidencia": "I'm a teacher",
 "tipo": "cambiar", "titulo": "…", "porque": "…", "donde": "…", "estado": "pendiente", "cambios": [ … ]}
```
- `clase`: `"error"` (incumple la lista de forma comprobable: falta un punto, un punto se usa antes de enseñarse,
  algo de otro nivel) o `"sugerencia"` (mejora opinable: orden, agrupación, redacción).
- `criterio`: id de la lista del nivel. Obligatorio.
- `evidencia`: cita literal del temario (título, gramática o vocabulario de una unidad o módulo). En `tipo: "falta"`
  puede ser `""` (lo que falta no está), y entonces el criterio basta.

### Comprobación en el servidor (`revisionValida` en `web/flujo.js`)

Tras escribir Claude la revisión, la web **filtra** (no falla) cada sugerencia:
- `criterio` debe existir en la lista del nivel;
- `clase` ∈ {error, sugerencia};
- si `evidencia` no está vacía, debe aparecer en el texto del temario (comparación sin mayúsculas, espacios
  normalizados y comillas tipográficas igualadas);
- `tipo: "falta"` es la única que admite `evidencia` vacía.

Las que no pasan se quitan del archivo y se apunta en el registro del trabajo «Descarté N propuestas sin criterio o
sin prueba». Si quedan 0, la revisión es válida (veredicto incluido).

### Memoria de ignoradas: `decks/<T>.ignoradas.json`

- Al **Ignorar** una sugerencia de revisión, se añade `{criterio, titulo, cambios, temario_updated, fecha}`.
- Al revisar, el prompt incluye (como datos, en `bloqueDatos`) la lista de ignoradas; la skill no vuelve a proponer
  lo mismo salvo que las unidades que tocaba hayan cambiado desde entonces.
- Deshacer una «ignorada» no existe hoy; no se añade.
- Se borra con el temario (papelera, como los demás archivos del temario).

### Skill `temario`, §5 Revisar (reescritura)

- Lee `assets/mcer/<NIVEL>.md` y recorre **cada punto** de la lista contra el temario.
- Propón solo lo que puedas atar a un punto y probar con una cita. Clasifica error / sugerencia.
- Como mucho 12; **0 es una respuesta válida**: si el temario cumple la lista, dilo en el veredicto.
- Errores primero. No repitas lo ignorado salvo que su parte del temario haya cambiado.
- `veredicto`: una frase con la cuenta («Cumple la lista A1; 2 errores, 1 sugerencia.»).

### Web

- **Resumen de la revisión**: «N errores · M sugerencias» (de las pendientes).
- **Modal**: chip «Error» (rojo) o «Sugerencia» (ciruela) junto al tipo; línea «Criterio: A1-G4 · <texto del punto>»
  y «Prueba: «…»» bajo el porqué. Orden: errores primero. Interruptor «Solo errores» en la cabecera del modal.
- El texto del criterio viene del servidor: `GET /api/temarios/:t` añade a cada sugerencia `criterioTexto`.
- Revisiones viejas sin `clase`/`criterio` se ven como hoy (sin chip ni criterio).

## Restricciones

- Sin dependencias nuevas. Textos en español. Todo lo de la profe y las ignoradas va en `bloqueDatos`.
- Tests vitest para: parseo de la lista, filtro de sugerencias (criterio, clase, evidencia), memoria de ignoradas,
  prompt con lista e ignoradas, `criterioTexto` en la API. `pytest engine/tests/test_skills_docs.py` en verde.

## Calls mías (revisar)

- Las propuestas sin criterio o sin prueba se **descartan** en silencio para la profe (solo registro), no hacen
  fallar la revisión.
- La lista es Markdown con ids `NIVEL-{P,G,V}n`; editable a mano.
- Ignorar es permanente para esa parte del temario hasta que cambie.
- «Solo errores» es un interruptor del modal, no se guarda.

## Decisiones tras la revisión del constructor (calls mías)

- **Huella de lo ignorado.** Al ignorar se guarda `huella`: `{<id>: hash(title|grammar|vocabulary)}` de cada
  unidad (o `{<id>: hash(title)}` de cada módulo) que nombran sus `cambios` y que existe hoy. Una ignorada **sigue
  vigente** mientras todas esas huellas coincidan con el temario actual. Una `falta` sin ids existentes queda
  vigente siempre (la profe decidió que no hace falta).
- **El servidor también filtra repeticiones**, no solo la skill: se descarta una sugerencia nueva si hay una
  ignorada vigente con el mismo `criterio` y (misma `evidencia` normalizada, o las dos `tipo: "falta"`).
- **Filtrar es un paso aparte.** `revisionValida` sigue validando como hoy (archivo, versión). Si pasa,
  `filtrarRevision(tem, rev, lista, ignoradas) -> {rev, descartadas}` (pura, en `web/temarios.js`) limpia y la web
  reescribe el archivo y apunta en el registro «Descarté N propuestas (sin criterio, sin prueba o ya ignoradas)».
  Con 0 propuestas la revisión es válida.
- **El veredicto no lleva cuentas.** La skill escribe una frase sin números; la web muestra las cuentas.
- **Texto del temario para la prueba:** cada campo (`title`, `grammar`, `vocabulary` de cada unidad, `title` de
  cada módulo, `title`/`subtitle`/`intro`) por separado; la evidencia debe estar **dentro de un solo campo**. Nivel
  = `tem.level`. Para `falta`, cualquier criterio de la lista vale.
- **Ignoradas solo de la revisión** (no de «Pedir cambio»). Ignorar dos veces no duplica (clave: `criterio` +
  evidencia normalizada). `ignoradas.json` entra en `rutasTemario` (papelera) igual que `revision.json`.
- **Revisiones viejas** (sin `clase`): sin chip, sin criterio; el resumen sigue con «N pendientes de M» y
  «Aplicar todas» igual que hoy. Las cuentas «errores · sugerencias» solo salen si alguna sugerencia trae `clase`.

## Ampliación aprobada: la lista también guía la creación y alinea versiones del mismo nivel

- **Generar** (`ejecutarTemario` accion `generar`, skill §3): el prompt da la ruta de `assets/mcer/<NIVEL>.md`.
  Claude debe cubrir **todos los puntos G** (gramática, obligatorio) y todos los P y V, adaptando temas, ejemplos y
  orden al público (variante/brief). Sin lista del nivel → `err(400, 'Falta la lista de revisión del nivel <N>
  (assets/mcer/<N>.md).')`, sin lanzar a Claude.
- **Versiones hermanas:** otros temarios del **mismo nivel** (distinta variante) que existan. Al generar se pasan
  sus rutas como referencia: misma gramática núcleo; vocabulario y orden pueden cambiar por el público.
- **Revisar** también recibe las rutas de las hermanas. Un punto de la lista que una hermana cubre y este no →
  sugerencia `clase: "error"`, `tipo: "falta"`, `criterio` = ese punto, `porque` nombra la hermana. Pasa el mismo
  filtro (criterio en la lista; `falta` sin evidencia).
- **No** se añade al temario un campo de cobertura por unidad (evita cambiar formato, validador y editor).

## Lo que queda al constructor

- Normalización exacta del texto para comparar la evidencia.
- Redacción concreta de la lista A1 (la revisa la profe).
