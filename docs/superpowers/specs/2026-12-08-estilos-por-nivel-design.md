# Estilos por nivel y menú plegable

## Por qué

La profe quiere distinguir el material de cada nivel a simple vista: todo lo de A2 con una paleta, todo lo de B1 con otra. Y quiere ganar espacio en la web plegando el menú lateral.

## Decisiones de la profe

- **Dónde se ve la paleta:** en el Word/PDF del temario y en las presentaciones de sus clases. La web no cambia de color.
- **Cómo se eligen los colores:** de unas paletas ya hechas y probadas, más un selector para ajustar el color principal.
- **Qué incluye el estilo:** solo los colores. Las fuentes y el diseño no cambian.
- **Menú:** se pliega a una barra de iconos y recuerda cómo lo dejaste.
- **Dónde se guarda:** un solo archivo con la paleta de cada nivel (enfoque A).
- **Al cambiar la paleta:** hay un botón que vuelve a exportar en segundo plano todo el material de ese nivel.

## Enfoques

- **A (elegido):** `assets/estilos.json`, con una paleta por nivel. Lo leen el motor (Word y presentaciones) y la web. Se cambia una vez y vale para todo el nivel.
- **B:** la paleta dentro de cada temario. Se descartó porque dos temarios A2 podrían salir con colores distintos.

## Diseño

### Datos
- **Archivo:** `assets/estilos.json` = `{"version": 1, "niveles": {"A2": {"paleta": "oceano", "principal": "#1E6FA8"}, …}}`.
  - Un nivel que no está en el archivo usa la paleta «original».
  - `principal` es opcional; sin él, se usa el de la paleta.
- **Paletas:** se definen en el motor, en `engine/paletas.py`, una sola vez. La web las pide al servidor.
  - Unas 8: `original` y 7 más, por ejemplo océano, bosque, ciruela, terracota, pizarra, mostaza y turquesa. Los nombres y los colores los elijo yo y la profe los puede cambiar.
  - Cada paleta tiene `principal`, `oscuro`, `claro`, `tinte50`, `tinte100`, el degradado de fondo (3 colores) y 5 acentos.
- **«original»:** reproduce lo de hoy. Las presentaciones salen en rosa (`Theme.platform()`) y el Word en azul marino (`1B365D`). Mientras la profe no elija otra paleta, nada cambia.
- **Ajuste del principal:** si la profe cambia `principal`, `oscuro`, `claro`, `tinte50` y `tinte100` se calculan a partir de él mezclando con negro y con blanco. El degradado y los acentos son los de la paleta.
  - **Contraste:** si el texto blanco sobre el principal no llega a 4.5:1, se oscurece el principal hasta que llegue, y la web lo avisa.

### Motor
- **Presentaciones:** `build_deck` usa la paleta del nivel del deck (`meta.level`) cuando el deck no tiene plantilla propia. Una plantilla propia sigue mandando sobre la paleta.
  - **Correspondencia con `Theme`:**
    - `primary` es el principal; `dark` y `light` son `oscuro` y `claro`;
    - `pink50` y `pink100` son los tintes;
    - `bg_gradient` es el degradado;
    - `accents` son los acentos;
    - `rose` es el segundo acento.
  - Los demás colores (`ink`, `muted`, `surface`…) no cambian.
- **Word del temario:** `build_docx` usa la paleta del nivel del temario.
  - La banda y las cabeceras van en `oscuro`; el texto claro de la banda, en `tinte100`.
  - Las filas alternas van en `tinte50`; el borde, en `tinte100` mezclado con gris.
  - Con «original» salen exactamente los colores de hoy.

### Web
- **Página «Estilos»:** una entrada nueva en el menú.
  - Una tarjeta por nivel, con su paleta actual.
  - Al elegir una paleta o mover el selector, se guarda en `assets/estilos.json` por `PUT /api/estilos`.
  - Vista previa en vivo, hecha con HTML y CSS (no hace falta el motor): una mini portada del temario y una mini diapositiva.
- **Aviso de material viejo:** cada nivel dice cuántos archivos exportados tienen colores anteriores al último cambio de paleta. Se compara la fecha del cambio, guardada en `estilos.json` como `cambiado` por nivel, con la fecha de cada PDF.
- **Botón «Aplicar a todo <nivel>»:** pone en la cola, en segundo plano, la exportación de:
  - cada temario de ese nivel (Word y PDF), si ya estaba exportado;
  - cada clase de ese nivel que ya tenía PDF.

  Usa la cola que ya existe, una clase detrás de otra. Lo que no estaba exportado no se toca: saldrá con la paleta nueva cuando se exporte.
- **Menú plegable:**
  - Un botón arriba del menú lo pliega a una barra de unos 64 px con iconos (Crear, Temarios, Mis presentaciones, Pendientes, Estilos y el botón claro/oscuro).
  - Plegado, cada icono tiene una etiqueta accesible y un tooltip, y la cuenta de Pendientes se ve como un punto o un número pequeño.
  - El estado se guarda en `localStorage`.
  - En móvil (≤ 760 px) no se pliega: sigue como hoy, arriba.

## Decisiones mías (tras la revisión del constructor)
- **«original» lleva colores distintos para el Word:** una paleta puede traer un bloque `word` (banda, título, filas alternas, borde) que manda sobre lo que se calcula. «original» lo usa para dar exactamente los colores de hoy (`1B365D`, `D4E3EB`, `F0F4F8`, `CBD5E0`). Las demás paletas lo calculan.
- **Nivel de cada archivo:** una presentación usa `meta.level` y un temario usa su `level`. Sin nivel, o con un nivel fuera de A1–C2, se usa «original».
- **Material viejo:**
  - Un archivo es viejo si su PDF es anterior a la fecha `cambiado` de su nivel. Elegir paleta por primera vez y cambiar solo el principal también cuentan como cambio.
  - Las clases con plantilla propia nunca cuentan como viejas y «Aplicar a todo» se las salta.
  - «Aplicar a todo» vuelve a exportar el temario (Word y PDF) y cada clase (.pptx y .pdf).
- **Cola:**
  - Cada archivo entra en la cola que ya existe, detrás de lo que haya. Se ve en «Pendientes» y se cancela uno a uno, como hoy.
  - Cada exportación lee la paleta en el momento en que se hace, así que si la paleta cambia a mitad de la tanda, lo que falta sale con la nueva.
  - Una exportación que falla deja su archivo como viejo.
- **Guardado:**
  - `PUT /api/estilos/:nivel` cambia un solo nivel. Pone la fecha `cambiado` solo si la paleta o el principal cambian de verdad.
  - El servidor valida el nivel, la paleta y el color (`#RRGGBB`), y responde 400 si algo no es válido.
- **Contraste:**
  - Se guarda el color que eligió la profe. La corrección (oscurecer hasta 4.5:1 con texto blanco) se aplica al usarlo, en la vista previa y al exportar, y la web avisa de que se corrigió.
  - Los tintes y el texto oscuro sobre ellos son legibles por construcción, porque los tintes son muy claros.
- **Motor:** no se tocan `layouts/*` ni `template.theme_from_template`. Con «original» siguen pasando los tests de hoy.

## Fuera de alcance
- Cambiar las fuentes o el diseño de las páginas.
- Que la web cambie de color según el nivel.
- Una paleta por temario o por clase.

## Lo que queda al constructor
- Los colores exactos de las 7 paletas, que deben pasar el contraste.
- Los iconos del menú (SVG en línea, sin dependencias).
- Cómo se ve el aviso de contraste.
