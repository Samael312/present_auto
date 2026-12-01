# Presentaciones

Automatiza presentaciones de clase (16:9) para la profe de inglés: `.pptx` 100 % editable con animaciones + `.pdf`.
Mismos patrones que `video-automation`: la IA escribe un plan (`decks/<NOMBRE>.deck.json`), un motor Python lo valida y construye, preview, pausa, exportar.

Diseño: [`docs/superpowers/specs/2026-11-30-presentaciones-fase1-design.md`](docs/superpowers/specs/2026-11-30-presentaciones-fase1-design.md).

## Estructura

```
deck.config.json       profesora, límites, idioma por nivel, imágenes, animaciones
.env                   OPENAI_API_KEY (copia .env.example)
.claude/skills/        deck-base, deck-router, deck-improve, deck-edit, analyze-reference
engine/                motor Python (python -m engine <comando>)
  layouts/             un módulo por layout
  tests/               pytest
assets/fonts/          Poppins y DM Sans (OFL)
decks/                 planes <NOMBRE>.deck.json
media/input/<PLAN>/    entradas: .pptx .pdf .md .txt, plantillas
media/reference/       presentaciones de referencia
media/cache/images/    imágenes generadas/descargadas
media/output/<NOMBRE>/ NOMBRE.pptx, NOMBRE.pdf, NOMBRE_preview.png
media/work/<NOMBRE>/   temporales
docs/superpowers/      specs y planes
```

## Instalar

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

| Comando (`.venv\Scripts\python -m engine …`) | Hace |
|---|---|
| `verify` | revisa .venv, PowerPoint, fuentes y `.env` |
| `extract <archivo> [--name N]` | original → `media/work/N/` (content.json + PNG) |
| `validate N` | valida `decks/N.deck.json` |
| `images N` | resuelve imágenes (caché) |
| `build N` | validate + imágenes + `.pptx` en `media/output/N/` |
| `preview N` | build + PNG por diapositiva + `N_preview.png` |
| `export N` | build + `.pdf` junto al `.pptx` |

Tests: `.venv\Scripts\python -m pytest engine/tests -q`.
