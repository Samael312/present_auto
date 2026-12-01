// Subidas (media/input), descargas seguras (media/output/<N>/) y clases de un curso. Sin red ni procesos.
// Se prueba en web/files.test.ts.
const fs = require('fs');
const path = require('path');
const {safeName} = require('./lib');
const est = require('./estado');

const EXT_SUBIDA = ['pptx', 'pdf', 'md', 'txt', 'potx', 'docx'];
const MAX_SUBIDA = 100 * 1024 * 1024;
const TIPOS_DESCARGA = {
  pptx: {mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', descarga: true},
  pdf: {mime: 'application/pdf', descarga: true},
  preview: {mime: 'image/png', descarga: false},
  slide: {mime: 'image/png', descarga: false},
};

function validarSubida({ext, bytes} = {}) {
  if (!EXT_SUBIDA.includes(String(ext || '').toLowerCase())) return {ok: false, error: 'Ese tipo de archivo no sirve. Sube un pptx, pdf, docx, md, txt o potx.'};
  if (bytes !== undefined && (!Number.isFinite(bytes) || bytes <= 0)) return {ok: false, error: 'El archivo está vacío.'};
  if (bytes !== undefined && bytes > MAX_SUBIDA) return {ok: false, error: 'El archivo es demasiado grande (máximo 100 MB).'};
  return {ok: true};
}

/** Ruta libre en media/input para un archivo subido: nombre saneado y sufijo _2, _3… si ya existe. */
function rutaSubida(inputDir, nombreTexto, ext) {
  const e = String(ext).toLowerCase();
  let base;
  try {
    base = safeName(nombreTexto);
  } catch {
    base = 'archivo';
  }
  let nombre = base;
  for (let n = 2; fs.existsSync(path.join(inputDir, `${nombre}.${e}`)); n++) nombre = `${base}_${n}`;
  return {archivo: `media/input/${nombre}.${e}`, ruta: path.join(inputDir, `${nombre}.${e}`), nombre};
}

/** Diapositivas con PNG. Con deck.json, nunca más que sus slides (PowerPoint no borra PNG viejos al acortar). */
function contarSlides(dir, root, nombre) {
  let n;
  try {
    n = fs.readdirSync(dir).filter((f) => /^slide_\d+\.png$/.test(f)).length;
  } catch {
    return 0;
  }
  try {
    const d = JSON.parse(fs.readFileSync(est.deckPath(root, nombre), 'utf8'));
    if (d && Array.isArray(d.slides)) n = Math.min(n, d.slides.length);
  } catch {
    /* sin plan legible: todos los PNG */
  }
  return n;
}

/** Archivo descargable de media/output/<N>/; null si algo no cuadra o no existe. */
function resolverDescarga(root, nombre, tipo, n) {
  if (!est.nombreSeguro(nombre) || !Object.prototype.hasOwnProperty.call(TIPOS_DESCARGA, tipo)) return null;
  const dir = path.join(root, 'media', 'output', nombre);
  let rel;
  if (tipo === 'pptx' || tipo === 'pdf') rel = `${nombre}.${tipo}`;
  else if (tipo === 'preview') rel = `${nombre}_preview.png`;
  else {
    const i = typeof n === 'number' ? n : /^\d{1,3}$/.test(String(n)) ? Number(n) : NaN;
    if (!Number.isInteger(i) || i < 1 || i > contarSlides(path.join(dir, 'preview'), root, nombre)) return null;
    rel = path.join('preview', `slide_${String(i).padStart(2, '0')}.png`);
  }
  const ruta = path.resolve(dir, rel);
  if (!ruta.startsWith(path.resolve(dir) + path.sep)) return null;
  try {
    if (!fs.statSync(ruta).isFile()) return null;
  } catch {
    return null;
  }
  const t = TIPOS_DESCARGA[tipo];
  return {ruta, mime: t.mime, descarga: t.descarga ? path.basename(ruta) : null};
}

function archivosDe(root, nombre) {
  const dir = path.join(root, 'media', 'output', nombre);
  const hay = (f) => fs.existsSync(path.join(dir, f));
  return {preview: hay(`${nombre}_preview.png`), pptx: hay(`${nombre}.pptx`), pdf: hay(`${nombre}.pdf`), slides: contarSlides(path.join(dir, 'preview'), root, nombre)};
}

function leerCurso(root, curso) {
  if (!est.nombreSeguro(curso)) return null;
  try {
    const c = JSON.parse(fs.readFileSync(est.coursePath(root, curso), 'utf8'));
    return c && Array.isArray(c.items) ? c : null;
  } catch {
    return null;
  }
}

/** Clases del curso con la fase de su deck (estado si existe; si no, por archivos). */
function clasesDe(root, curso) {
  const c = leerCurso(root, curso);
  if (!c) return [];
  return c.items
    .filter((it) => it && est.nombreSeguro(it.deck))
    .map((it) => {
      const a = archivosDe(root, it.deck);
      return {clase: it.class, tema: String(it.topic || ''), grupo: typeof it.group === 'string' ? it.group : '', deck: it.deck, fase: est.leerEstado(root, it.deck).fase, pdf: a.pdf, pptx: a.pptx, preview: a.preview};
    });
}

const RESERVADOS = /^(CON|PRN|AUX|NUL|COM\d|LPT\d)$/i;

/** Texto → nombre válido de carpeta/archivo en Windows (con acentos, sin : / ? " etc.). */
function nombreWindows(texto, max = 80) {
  let t = String(texto || '')
    .replace(/[\u0000-\u001f]/g, ' ')
    .replace(/\s*[:/\\|]\s*/g, ' - ')
    .replace(/[<>"?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .replace(/[ .]+$/, '');
  if (!t) t = 'Sin nombre';
  return RESERVADOS.test(t) ? `_${t}` : t;
}

/**
 * Copia el PDF y el PowerPoint de cada clase lista a media/output/<curso>/<módulo>/<n> - <tema>.<ext>.
 * Solo copia lo nuevo o cambiado. Devuelve las rutas copiadas.
 */
function organizarCurso(root, curso) {
  const c = leerCurso(root, curso);
  if (!c) return [];
  const base = path.join(root, 'media', 'output', curso);
  const copiados = [];
  for (const it of c.items) {
    if (!it || !est.nombreSeguro(it.deck)) continue;
    const modulo = nombreWindows(it.group || 'Sin módulo');
    const num = /^\d+$/.test(String(it.class)) ? String(it.class).padStart(2, '0') : nombreWindows(String(it.class), 20);
    const nombre = nombreWindows(`${num} - ${it.topic || it.deck}`, 100);
    for (const ext of ['pdf', 'pptx']) {
      const src = path.join(root, 'media', 'output', it.deck, `${it.deck}.${ext}`);
      let st;
      try {
        st = fs.statSync(src);
      } catch {
        continue;
      }
      const dst = path.join(base, modulo, `${nombre}.${ext}`);
      try {
        const d = fs.statSync(dst);
        if (d.size === st.size && d.mtimeMs >= st.mtimeMs) continue;
      } catch {
        /* no existe todavía */
      }
      try {
        fs.mkdirSync(path.dirname(dst), {recursive: true});
        fs.copyFileSync(src, dst);
        copiados.push(dst);
      } catch {
        /* PowerPoint puede tener el archivo abierto: se reintenta en la próxima vuelta */
      }
    }
  }
  return copiados;
}

module.exports = {EXT_SUBIDA, MAX_SUBIDA, validarSubida, rutaSubida, resolverDescarga, archivosDe, leerCurso, clasesDe, nombreWindows, organizarCurso};
