# Revisión exacta: los errores los decide el servidor

## Por qué

Dos revisiones CEFR del mismo temario dieron 10 errores la primera vez y 6 errores y 1 sugerencia la segunda.

- **Los errores reales:** de los 6 de la segunda pasada, 5 son reales. Comprobado: en el temario no aparece ni familia, ni transporte, ni «I'd like», ni planes con will, ni conectores. El sexto, pedir que repitan (A1-P15), está cubierto a medias.
- **De dónde sale la variación:** casi todos los errores son de tipo «falta». Una «falta» no tiene cita que el servidor pueda comprobar, así que Claude decide por su cuenta si cada punto está cubierto. Cada pasada decide distinto, sobre todo en los puntos cubiertos a medias.

**Objetivo:** con el mismo temario y las mismas listas, la revisión da **siempre los mismos errores**. Las sugerencias pueden variar, pero nunca cuentan como error.

## Enfoques

- **A (elegido):** el servidor decide los errores con palabras clave por punto. El resultado es exacto y reproducible, y las palabras se pueden revisar. Coste: escribir las palabras una vez; un punto cubierto a medias cuenta como cubierto.
- **B:** Claude rellena una tabla con todos los puntos y el servidor comprueba las citas. Varía menos, pero no es exacto: Claude aún puede saltarse un punto.
- **C:** hacer dos pasadas y quedarse con lo común. Es el doble de caro y sigue sin ser exacto.

## Diseño

### Palabras clave en las listas
- **Formato:** cada punto de `assets/mcer/<NIVEL>.md` puede acabar en `[buscar: palabra, otra palabra, …]`. Por ejemplo:
  `- A1-V6: Familia y relaciones cercanas. [buscar: family, familia, mother, father, brother, sister]`
- **Lectura:** `leerLista` separa el texto del punto y sus palabras. El texto que se ve en la web no incluye la parte `[buscar: …]`.
- **Comparación:** no distingue mayúsculas, normaliza los espacios y las comillas igual que la evidencia, y busca palabra o frase completa (límite de palabra; «car» no casa con «career»).
- **Dónde se busca:** en los títulos de módulo y de unidad, y en la gramática y el vocabulario de las unidades.
- **Puntos sin `[buscar]`:** nunca dan error automático.
- **Palabras iniciales:** las escribo yo para todos los puntos de las 6 listas, en inglés y en español, y la profe las puede editar. Las del nivel C2 y las de los puntos «Puede hacer» pueden ser más pobres; donde no se pueda, el punto queda sin `[buscar]`.

### Qué es un error (lo decide el servidor)
1. **Falta:** un punto del nivel con `[buscar]` donde ninguna palabra aparece en el temario.
2. **Otro nivel:** una palabra de un punto de **dos niveles o más por encima** que sí aparece en el temario. La evidencia es el campo donde aparece.
- **Nada más es error.** Todo lo que propone Claude por su cuenta pasa a `sugerencia`, también lo que marque como «error».

### Flujo de «Revisar»
1. **Antes de llamar a Claude**, el servidor calcula las faltas y lo que es de otro nivel (`cobertura(tem, listas, nivel)` en `web/temarios.js`, función pura).
2. **El prompt** lleva esa lista, dentro de `bloqueDatos`: «Estos puntos faltan / son de otro nivel: escribe una propuesta con `cambios` para cada uno; tu `clase` no cuenta.» Claude puede añadir sugerencias.
3. **Al terminar, el servidor fija el resultado:**
   - **Errores calculados:** cada uno sale como `clase: "error"`. Si Claude escribió una propuesta para ese `criterio` (tipo `falta` o `sobra`), se usan su título, su porqué y sus cambios. Si no, el servidor crea una propuesta sin cambios, con:
     - `titulo`: «Falta: <texto del punto>» u «Otro nivel: <texto del punto>»;
     - `porque`: «Ninguna unidad menciona: family, familia, …».
     La profe decide qué hacer con ella; no se puede aplicar sola.
   - **Propuestas de Claude:** las demás pasan a `sugerencia`. Se mantienen los filtros que ya hay (criterio que existe, evidencia literal, ignoradas, regla de niveles). Además se descarta cualquier `falta` de Claude cuyo punto el servidor da por cubierto.
4. **Ignoradas:** un error calculado que la profe ignoró no vuelve mientras su parte del temario no cambie. Es la regla de hoy.

### Revisión anterior
Antes de escribir una revisión nueva, la anterior se copia a `decks/<T>.revision.anterior.json`, una sola copia. `rutasTemario` la incluye, así que se borra con el temario. Por ahora no hay pantalla para compararlas.

### Skill `temario` §5
Explicar que los errores los decide la web y que Claude debe escribir una propuesta con cambios para cada punto que el prompt da como falta o de otro nivel. Lo demás que proponga Claude es sugerencia.

## Fuera de alcance
- La generación de temarios no cambia.
- No hay pantalla para comparar revisiones.
- No hay editor de palabras clave en la web: se editan en el archivo `.md`.

## Riesgos
- **Palabras clave malas:** pueden dar falsos «cubierto» o falsos «falta». Al menos el error es estable y se arregla editando la lista. Lo compruebo pasando el temario A1 real: deben salir los 5 errores reales y ninguno absurdo.
- **Palabras ambiguas:** una palabra muy común en un nivel alto (por ejemplo «will») daría falsos «otro nivel». Por eso las palabras de los niveles altos deben ser específicas («would have», «third conditional»).
