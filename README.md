# Presentaciones

Automatiza presentaciones de clase (16:9) para la profe de inglés: `.pptx` 100 % editable con animaciones + `.pdf`.
Mismos patrones que `video-automation`: la IA escribe un plan (`decks/<NOMBRE>.deck.json`), un motor Python lo valida y construye, preview, pausa, exportar.

Diseño: `docs/superpowers/specs/` (fase 1 motor, fase 2 crear desde guion/tema/esquema, fase 3 web local).

## Estructura

```
deck.config.json       profesora, límites, idioma por nivel, imágenes, animaciones
.env                   OPENAI_API_KEY (copia .env.example)
.claude/skills/        deck-base, deck-router, deck-improve, deck-create, deck-edit, analyze-reference
engine/                motor Python (python -m engine <comando>)
  layouts/             un módulo por layout
  tests/               pytest
web/                   web local (Node, 127.0.0.1:3001)
scripts/               instalar-fuentes.ps1
assets/fonts/          Poppins y DM Sans (OFL)
decks/                 planes <NOMBRE>.deck.json, cursos <C>.course.json, estado de la web <N>.estado.json
media/input/<PLAN>/    entradas: .pptx .pdf .md .txt, plantillas
media/reference/       presentaciones de referencia
media/cache/images/    imágenes generadas/descargadas
media/output/<NOMBRE>/ NOMBRE.pptx, NOMBRE.pdf, NOMBRE_preview.png
                       (clase de curso: media/output/<Curso>/<Módulo>/<NOMBRE>/)
media/work/<NOMBRE>/   temporales
docs/superpowers/      specs y planes
```

## Web (para la profe)

Doble clic en **`Iniciar-web.bat`**. La primera vez instala lo que falta (Node, Python, Claude Code, librerías, fuentes y `.env`); luego abre `http://localhost:3001`.
Hace falta PowerPoint instalado y haber iniciado sesión en Claude Code una vez (`claude` en una terminal).

Desde la web: mejorar una presentación subida, crear desde un tema o un guion, crear un curso; revisar la estructura y el preview, pedir cambios, exportar y descargar. Pruebas: `npm run test:web`.

Cursos desde un esquema (Word, PDF o texto): la web reconoce las clases y módulos, te deja editarlas y crea el curso. Luego:
- **Segundo plano**: mientras la ventana negra siga abierta, prepara la estructura de las siguientes clases (hasta 2 esperando tu aprobación). Se apaga por curso.
- **Cola**: si apruebas algo con otro trabajo en marcha, queda "en cola" y empieza solo.
- **Avisos**: notificación de Windows (clic → abre esa clase) y apartado **Pendientes** con contador.
- **Carpeta del curso**: cada clase se genera directamente en `media/output/<Curso>/<Módulo>/<deck>/` (p. ej. `Módulo 1 - Fundamentos…/Unidad_1_Alfabeto_Saludos_y_Cortesia/` con su `.pptx`, `.pdf` y previews). Las carpetas sueltas `media/output/<deck>/` de antes se mueven ahí solas. Si una clase está en dos cursos, gana el `.course.json` más reciente.

## Instalar (terminal)

```bash
py -3.13 -m venv .venv
.venv\Scripts\python -m pip install -r engine/requirements.txt
copy .env.example .env
```

## Uso rápido

1. Primera vez: `.venv\Scripts\python -m engine verify` (instala los TTF de `assets/fonts/` si los pide).
2. Deja el original en `media/input/` y en Claude Code: `/deck-improve media/input/<archivo>.pdf`
   (o `/deck-router <archivo>` si no sabes qué skill usar). Revisa la hoja de preview y responde "sí" para exportar.
3. Cambios: `/deck-edit <N> "slide 5 menos texto"`. Aprender estilo: `/analyze-reference`.

### Crear desde guion, tema o esquema

- Guion: `/deck-create media/input/<guion>.md [nivel] [clase N]`
- Tema: `/deck-create "Verbo To Have / Have got (Oraciones afirmativas)"` o pegando un bloque `Unidad 10 / título / puntos`
- Esquema (curso, una presentación por punto o unidad, de una en una): `/deck-create media/input/<esquema>.md --curso`
- Retomar un curso: `/deck-create <curso>`

Siempre hay pausa de estructura (antes del plan) y pausa de preview (antes de exportar).

| Comando (`.venv\Scripts\python -m engine …`) | Hace |
|---|---|
| `verify` | revisa .venv, PowerPoint, fuentes y `.env` |
| `outline <esquema>` | reconoce un esquema de curso (.docx/.pdf/.md/.txt: tabla con "Unidad", bloques `Unidad N` o lista) → clases en JSON |
| `extract <archivo> [--name N]` | original (`.pptx`/`.pdf`/`.md`/`.txt`/`.docx`) → `media/work/N/` (content.json + PNG) |
| `validate N` | valida `decks/N.deck.json` |
| `images N` | resuelve imágenes (caché) |
| `build N` | validate + imágenes + `.pptx` en `media/output/N/` |
| `preview N` | build + PNG por diapositiva + `N_preview.png` |
| `export N` | build + `.pdf` junto al `.pptx` |
| `validate-course C` | valida `decks/C.course.json` |
| `course C` | estado de cada clase del curso y la siguiente |
| `limpiar [--si]` | lista lo que sobra; con `--si` lo manda a la papelera |

Tests: `.venv\Scripts\python -m pytest engine/tests -q`.
