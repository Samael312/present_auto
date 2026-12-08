// Subidas (media/input), descargas seguras (est.outputDir: media/output/<N>/ o la carpeta de su curso) y clases de un curso. Sin red ni procesos.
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
  const dir = est.outputDir(root, nombre);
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

const TIPOS_TEMARIO = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
};

/** Exportación de un temario (media/output/Temarios/<T>/<T>.docx|pdf); null si algo no cuadra o no existe. */
function resolverTemario(root, t, formato) {
  if (!est.nombreSeguro(t) || !Object.prototype.hasOwnProperty.call(TIPOS_TEMARIO, formato)) return null;
  const dir = path.resolve(root, 'media', 'output', 'Temarios', t);
  const ruta = path.resolve(dir, `${t}.${formato}`);
  if (!ruta.startsWith(dir + path.sep)) return null;
  let st;
  try {
    st = fs.statSync(ruta);
    if (!st.isFile()) return null;
  } catch {
    return null;
  }
  // un PDF de antes del último cambio del temario es viejo (exportar solo Word no lo rehace): no se sirve
  if (formato === 'pdf') {
    let updated = NaN;
    try {
      updated = Date.parse(JSON.parse(fs.readFileSync(est.temarioPath(root, t), 'utf8')).updated);
    } catch {
      /* sin temario legible: se sirve lo que hay */
    }
    if (st.mtimeMs < updated) return null;
  }
  return {ruta, mime: TIPOS_TEMARIO[formato], descarga: path.basename(ruta)};
}

function archivosDe(root, nombre) {
  const dir = est.outputDir(root, nombre);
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

const {nombreWindows} = est;

/** Borra un archivo o carpeta. unlinkSync/rmdirSync: fs.rmSync no borra rutas con acentos en Windows. */
function borrar(ruta) {
  let st;
  try {
    st = fs.lstatSync(ruta);
  } catch {
    return;
  }
  try {
    if (st.isDirectory()) {
      for (const f of fs.readdirSync(ruta)) borrar(path.join(ruta, f));
      fs.rmdirSync(ruta);
    } else fs.unlinkSync(ruta);
  } catch {
    /* abierto en PowerPoint: se reintenta en la próxima vuelta */
  }
}

/** Mueve el contenido de `src` a `dst` (lo de `src` gana si es más nuevo) y borra `src`. */
function fusionar(src, dst) {
  fs.mkdirSync(dst, {recursive: true});
  for (const f of fs.readdirSync(src)) {
    const a = path.join(src, f);
    const b = path.join(dst, f);
    if (fs.statSync(a).isDirectory()) {
      fusionar(a, b);
      continue;
    }
    let viejo = true;
    try {
      viejo = fs.statSync(b).mtimeMs < fs.statSync(a).mtimeMs;
    } catch {
      /* no existe en dst */
    }
    try {
      if (viejo) {
        borrar(b);
        fs.renameSync(a, b);
      }
    } catch {
      /* abierto: se queda en src hasta la próxima vuelta */
    }
  }
  borrar(src);
}

/**
 * Deja cada clase del curso en media/output/<curso>/<módulo>/<deck>/ (pptx, pdf y previews).
 * Mueve ahí las carpetas sueltas media/output/<deck>/ de antes y borra las copias viejas
 * "<n> - <tema>" del módulo. Devuelve las carpetas movidas.
 */
function organizarCurso(root, curso) {
  const c = leerCurso(root, curso);
  if (!c) return [];
  const base = path.join(root, 'media', 'output', curso);
  const movidos = [];
  for (const it of c.items) {
    if (!it || !est.nombreSeguro(it.deck)) continue;
    const dst = est.outputDir(root, it.deck);
    if (path.dirname(path.dirname(dst)) !== base) continue; // la clase vive en un curso más reciente
    const modulo = path.dirname(dst);
    const num = /^\d+$/.test(String(it.class)) ? String(it.class).padStart(2, '0') : nombreWindows(String(it.class), 20);
    const viejo = nombreWindows(`${num} - ${it.topic || it.deck}`, 100);
    if (viejo !== it.deck) {
      borrar(path.join(modulo, viejo));
      for (const ext of ['pdf', 'pptx']) borrar(path.join(modulo, `${viejo}.${ext}`));
    }
    const suelta = path.join(root, 'media', 'output', it.deck);
    if (suelta !== dst && fs.existsSync(suelta)) {
      try {
        fusionar(suelta, dst);
        movidos.push(dst);
      } catch {
        /* se reintenta en la próxima vuelta */
      }
    }
  }
  return movidos;
}

module.exports = {EXT_SUBIDA, MAX_SUBIDA, validarSubida, rutaSubida, resolverDescarga, resolverTemario, archivosDe, leerCurso, clasesDe, nombreWindows, organizarCurso, fusionar};
