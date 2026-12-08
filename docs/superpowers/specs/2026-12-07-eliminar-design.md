# Eliminar presentaciones y cursos (web)

Fecha: 2026-12-07. Estado: aprobado.

## Por qué

La web no deja borrar nada. La profe acumula pruebas, cursos duplicados (dos A1) y presentaciones que quiere rehacer.

## Objetivos

- Eliminar una presentación (suelta o clase de un curso).
- Eliminar un curso (carpeta), eligiendo cada vez: solo el curso, o el curso con sus presentaciones.
- Todo va a la **papelera de Windows**: se puede recuperar.

## No objetivos

- Papelera propia dentro de la web, deshacer desde la web.
- Borrar `media/cache/images` (compartida entre presentaciones) o `media/input`.

## Enfoque

Servidor manda a la papelera con PowerShell (`Microsoft.VisualBasic.FileIO.FileSystem.DeleteFile/DeleteDirectory` con `SendToRecycleBin`).
Descartados: `fs.rm` (borrado definitivo, la profe no lo quiere); paquete npm `trash` (dependencia extra para lo mismo).

## Diseño

### API
- `DELETE /api/decks/<N>`
- `DELETE /api/cursos/<C>?modo=solo|todo` (sin `modo` válido → 400).

### Presentación
A la papelera: `decks/N.deck.json`, `decks/N.estado.json`, `decks/N.log`, su carpeta de `media/output` (la que da `outputDir`) y `media/work/N/`.
Si es clase de un curso, el curso no se toca: la clase queda "sin hacer" y se puede volver a generar.

### Curso, modo `solo`
A la papelera `decks/C.course.json`. Las carpetas de sus clases se mueven a donde toquen ahora (`media/output/<N>/`, o al otro curso si la clase está en dos). Lo que quede de `media/output/<C>/` (vacío o restos) va a la papelera.

### Curso, modo `todo`
A la papelera el curso y cada presentación de sus clases (como arriba) y `media/output/<C>/`.

### Bloqueo
Si la presentación (o alguna clase del curso) tiene trabajo en marcha o en cola → error "Espera a que acabe…". Antes de borrar un curso se apaga su segundo plano.

### Web
- Botón "Eliminar" en el menú `⋯` de las fichas de "Mis presentaciones" y en las vistas de deck y curso.
- Confirmación propia (diálogo en la página, nunca `confirm()` del navegador): "Va a la papelera. Puedes recuperarla."
- Curso: el diálogo ofrece "Solo el curso (las clases quedan sueltas)" y "Curso y sus N presentaciones".
- Tras borrar: toast y vuelta a "Mis presentaciones"; contador de Pendientes se actualiza.

### Pruebas
vitest para rutas y flujo con una papelera falsa inyectada (como Claude y comandos falsos hoy).

## Para el constructor
Nombres de funciones, estructura del diálogo y estilos.
