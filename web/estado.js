// Estado por presentación y por curso: decks/<N>.estado.json (+ decks/<N>.log). Sin red ni procesos.
// Patrón copiado de video-automation/web/estado.js. Se prueba en web/estado.test.ts.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// en_cola: la profe pidió algo con el servidor ocupado; arranca solo cuando quede libre (sobrevive a reinicios)
const FASES_DECK = ['nueva', 'estructurando', 'estructura', 'planificando', 'revision', 'exportando', 'listo', 'error', 'necesita_accion', 'interrumpido', 'en_cola'];
const FASES_CURSO = ['estructurando', 'estructura', 'listo', 'error', 'necesita_accion', 'interrumpido', 'en_cola'];
const FASES_TEMARIO = ['generando', 'cambiando', 'revisando', 'listo', 'error', 'interrumpido', 'en_cola'];
const EN_CURSO = ['estructurando', 'planificando', 'exportando', 'generando', 'cambiando', 'revisando'];
const TIPOS = ['tema', 'guion', 'mejorar', 'clase', 'curso', 'temario'];
// reexportar: volver a exportar una clase ya lista (p. ej. tras cambiar la paleta del nivel)
const ACCIONES = ['aprobar', 'cambios', 'preview', 'reintentar', 'cancelar', 'reexportar'];
const NOMBRE_SEGURO = /^[A-Za-z0-9_-]{1,120}$/;
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CAMBIOS = 50;
const MAX_TEXTO = 6000;
const MAX_LOG = 400;

const nombreSeguro = (x) => typeof x === 'string' && NOMBRE_SEGURO.test(x);
const esObjeto = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const texto = (x, max = MAX_TEXTO) => (typeof x === 'string' ? x.slice(0, max) : '');
const textoONull = (x, max = MAX_TEXTO) => (typeof x === 'string' && x.trim() ? x.slice(0, max) : null);
const fechaValida = (x) => (typeof x === 'string' && x.length <= 40 && !Number.isNaN(Date.parse(x)) ? x : '');

const decksDir = (root) => path.join(root, 'decks');
const deckPath = (root, n) => path.join(decksDir(root), `${n}.deck.json`);
const coursePath = (root, n) => path.join(decksDir(root), `${n}.course.json`);
const temarioPath = (root, n) => path.join(decksDir(root), `${n}.temario.json`);
const estadoPath = (root, n) => (nombreSeguro(n) ? path.join(decksDir(root), `${n}.estado.json`) : null);
const logPath = (root, n) => (nombreSeguro(n) ? path.join(decksDir(root), `${n}.log`) : null);
const RESERVADOS = /^(CON|PRN|AUX|NUL|COM\d|LPT\d)$/i;

/** Texto → nombre válido de carpeta/archivo en Windows (con acentos, sin : / ? " etc.). Igual que paths.windows_name. */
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

/** {curso, modulo} del deck si es clase de un curso; con varios, gana el .course.json más reciente. Igual que paths.course_of. */
function cursoDe(root, n, {excluir = null} = {}) {
  let mejor = null;
  let archivos;
  try {
    archivos = fs.readdirSync(decksDir(root)).filter((f) => f.endsWith('.course.json'));
  } catch {
    return null;
  }
  for (const f of archivos) {
    const curso = f.slice(0, -'.course.json'.length);
    if (curso === excluir) continue;
    let c, mt;
    try {
      const p = path.join(decksDir(root), f);
      c = JSON.parse(fs.readFileSync(p, 'utf8'));
      mt = fs.statSync(p).mtimeMs;
    } catch {
      continue;
    }
    const it = c && Array.isArray(c.items) ? c.items.find((i) => i && i.deck === n) : null;
    if (!it) continue;
    const modulo = nombreWindows((typeof it.group === 'string' && it.group) || 'Sin módulo');
    if (!mejor || mt > mejor.mt || (mt === mejor.mt && curso > mejor.curso)) mejor = {curso, modulo, mt};
  }
  return mejor && {curso: mejor.curso, modulo: mejor.modulo};
}

/** media/output/<N>/, o media/output/<curso>/<módulo>/<N>/ si el deck es una clase de un curso. */
function outputDir(root, n, opciones) {
  const c = cursoDe(root, n, opciones);
  return c ? path.join(root, 'media', 'output', c.curso, c.modulo, n) : path.join(root, 'media', 'output', n);
}

function mtime(f) {
  try {
    return fs.statSync(f).mtimeMs;
  } catch {
    return null;
  }
}

/** Fase de un deck sin estado, por sus archivos (misma regla que engine/course.py course_status). */
function faseDeArchivos(root, nombre) {
  const plan = mtime(deckPath(root, nombre));
  if (plan === null) return 'nueva';
  const pdf = mtime(path.join(outputDir(root, nombre), `${nombre}.pdf`));
  return pdf !== null && pdf >= plan ? 'listo' : 'revision';
}

function sanearEntrada(r) {
  const e = esObjeto(r) ? r : {};
  const clase = Number.isInteger(e.clase) || (typeof e.clase === 'string' && e.clase.trim()) ? e.clase : null;
  return {
    texto: textoONull(e.texto),
    archivo: textoONull(e.archivo, 200),
    plantilla: textoONull(e.plantilla, 200),
    nivel: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(e.nivel) ? e.nivel : null,
    clase,
    curso: nombreSeguro(e.curso) ? e.curso : null,
  };
}

/** Limpia un estado (leído o mezclado): nunca lanza, conserva lo válido. */
function sanear(raw, nombre, faseDefecto) {
  const r = esObjeto(raw) ? raw : {};
  const tipo = TIPOS.includes(r.tipo) ? r.tipo : null;
  const fases = tipo === 'curso' ? FASES_CURSO : tipo === 'temario' ? FASES_TEMARIO : FASES_DECK;
  const cambios = (Array.isArray(r.cambios) ? r.cambios : [])
    .filter((c) => esObjeto(c) && typeof c.texto === 'string' && c.texto.trim())
    .map((c) => ({texto: c.texto.slice(0, 1500), en: fechaValida(c.en)}))
    .slice(-MAX_CAMBIOS);
  const ua = esObjeto(r.ultimaAccion) && typeof r.ultimaAccion.accion === 'string'
    ? {accion: r.ultimaAccion.accion.slice(0, 40), datos: esObjeto(r.ultimaAccion.datos) ? r.ultimaAccion.datos : {}}
    : null;
  return {
    version: 1,
    nombre,
    tipo,
    entrada: sanearEntrada(r.entrada),
    fase: fases.includes(r.fase) ? r.fase : faseDefecto(tipo),
    sessionId: typeof r.sessionId === 'string' && RE_UUID.test(r.sessionId) ? r.sessionId : null,
    estructura: texto(r.estructura),
    resumen: texto(r.resumen),
    cambios,
    mensaje: texto(r.mensaje, 500),
    accion: textoONull(r.accion, 2000),
    error: textoONull(r.error, 4000),
    trabajo: typeof r.trabajo === 'string' && r.trabajo ? r.trabajo.slice(0, 100) : null,
    ultimaAccion: ua,
    cola: esObjeto(r.cola) && typeof r.cola.accion === 'string' && typeof r.cola.desde === 'string'
      ? {accion: r.cola.accion.slice(0, 40), datos: esObjeto(r.cola.datos) ? r.cola.datos : {}, desde: r.cola.desde.slice(0, 40), en: Number(r.cola.en) || 0}
      : null,
    fondo: r.fondo === true, // curso: adelantar clases en segundo plano
    actualizado: fechaValida(r.actualizado),
    // temario: `nuevo` = Claude acabó y la profe aún no lo abrió; `base` = temarios en que se apoya al generar;
    // `cambioEnCurso` = Claude empezó a cambiar el archivo y aún no acabó bien ni se deshizo (el .prev es la versión buena)
    ...(tipo === 'temario' ? {nuevo: r.nuevo === true, base: (Array.isArray(r.base) ? r.base : []).filter(nombreSeguro).slice(0, 6), cambioEnCurso: r.cambioEnCurso === true} : {}),
  };
}

function leerRaw(root, nombre) {
  try {
    return JSON.parse(fs.readFileSync(estadoPath(root, nombre), 'utf8'));
  } catch {
    return null;
  }
}

/** Estado saneado; sin archivo → fase deducida de los archivos. null si el nombre no es seguro. */
function leerEstado(root, nombre) {
  if (!estadoPath(root, nombre)) return null;
  let raw = leerRaw(root, nombre);
  const esCurso = fs.existsSync(coursePath(root, nombre));
  if (!raw && esCurso) raw = {tipo: 'curso', fase: 'listo'};
  else if (!raw && fs.existsSync(temarioPath(root, nombre))) raw = {tipo: 'temario', fase: 'listo'};
  const defecto = (tipo) => (tipo === 'curso' ? (esCurso ? 'listo' : 'estructurando') : faseDeArchivos(root, nombre));
  return sanear(raw, nombre, defecto);
}

function escribirAtomico(file, contenido) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, contenido);
    fs.renameSync(tmp, file);
  } catch (err) {
    try {
      fs.rmSync(tmp, {force: true});
    } catch {
      /* ya no está */
    }
    throw err;
  }
}

/** Mezcla `patch` con el estado actual, sanea, escribe atómicamente y devuelve el estado nuevo. */
function guardarEstado(root, nombre, patch) {
  const file = estadoPath(root, nombre);
  if (!file) throw new Error('Nombre de presentación no válido.');
  const actual = leerRaw(root, nombre) || {};
  const p = esObjeto(patch) ? patch : {};
  const mezcla = {...actual, ...p, entrada: {...(actual.entrada || {}), ...(p.entrada || {})}, actualizado: new Date().toISOString()};
  const esCurso = mezcla.tipo === 'curso';
  const estado = sanear(mezcla, nombre, () => (esCurso ? 'estructurando' : mezcla.tipo === 'temario' ? 'listo' : 'nueva'));
  fs.mkdirSync(path.dirname(file), {recursive: true});
  escribirAtomico(file, `${JSON.stringify(estado, null, 2)}\n`);
  return estado;
}

function nombresCon(root, sufijo) {
  try {
    return fs.readdirSync(decksDir(root)).filter((f) => f.endsWith(sufijo)).map((f) => f.slice(0, -sufijo.length)).filter(nombreSeguro);
  } catch {
    return [];
  }
}

/** Al arrancar: todo lo que estaba en curso pasa a `interrumpido`. Devuelve los nombres cambiados. */
function marcarInterrumpidos(root) {
  const out = [];
  for (const n of nombresCon(root, '.estado.json')) {
    const raw = leerRaw(root, n);
    if (raw && EN_CURSO.includes(raw.fase)) {
      guardarEstado(root, n, {fase: 'interrumpido', trabajo: null, mensaje: 'Se cerró la web mientras trabajaba.'});
      out.push(n);
    }
  }
  return out;
}

/** ¿Se puede hacer `accion` en este estado? hayPreview: si existe la hoja de preview (por defecto sí). */
function transicionValida(estado, accion, {hayPreview = true} = {}) {
  const f = estado && estado.fase;
  switch (accion) {
    case 'aprobar':
      return f === 'estructura' || (f === 'revision' && hayPreview);
    case 'cambios':
      return ['estructura', 'revision', 'listo'].includes(f);
    case 'preview':
      return f === 'revision' && !hayPreview;
    case 'reintentar':
      return ['error', 'interrumpido', 'necesita_accion'].includes(f);
    case 'cancelar':
      return EN_CURSO.includes(f) || f === 'en_cola';
    case 'reexportar':
      return f === 'listo';
    default:
      return false;
  }
}

function leerJson(f) {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
}

function tituloDe(root, nombre, estado) {
  const deck = leerJson(deckPath(root, nombre));
  if (deck && deck.meta && typeof deck.meta.topic === 'string') return deck.meta.topic;
  const t = estado && estado.entrada && estado.entrada.texto;
  if (t) {
    const lineas = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lineas.length) return (/^unidad\s+\d+/i.test(lineas[0]) && lineas[1] ? `${lineas[0]} · ${lineas[1]}` : lineas[0]).slice(0, 120);
  }
  return nombre.replace(/_/g, ' ');
}

/** Nombres de temarios: con .temario.json o con estado de tipo temario (p. ej. generándose). */
function nombresTemario(root) {
  const conArchivo = nombresCon(root, '.temario.json');
  const deEstado = nombresCon(root, '.estado.json').filter((n) => {
    const raw = leerRaw(root, n);
    return raw && raw.tipo === 'temario';
  });
  return [...new Set([...conArchivo, ...deEstado])];
}

/** Decks y cursos (de la web y de la terminal), sin duplicados, más recientes primero. Sin temarios. */
function listar(root) {
  const temarios = new Set(nombresTemario(root));
  const nombres = new Set([...nombresCon(root, '.deck.json'), ...nombresCon(root, '.course.json'), ...nombresCon(root, '.estado.json')]
    .filter((n) => !temarios.has(n) || fs.existsSync(deckPath(root, n)) || fs.existsSync(coursePath(root, n))));
  // deck → curso que lo nombra (también clases hechas antes de existir el curso)
  const deCurso = new Map();
  for (const c of nombresCon(root, '.course.json')) {
    try {
      const j = JSON.parse(fs.readFileSync(coursePath(root, c), 'utf8'));
      for (const it of Array.isArray(j.items) ? j.items : []) if (it && nombreSeguro(it.deck) && !deCurso.has(it.deck)) deCurso.set(it.deck, {curso: c, clase: it.class});
    } catch {
      /* curso roto: sus clases salen sueltas */
    }
  }
  const out = [];
  for (const n of nombres) {
    const e = leerEstado(root, n);
    const dc = deCurso.get(n);
    const tipo = fs.existsSync(coursePath(root, n)) ? 'curso' : e.tipo || 'deck';
    const actualizado = e.actualizado || new Date(mtime(deckPath(root, n)) || mtime(coursePath(root, n)) || 0).toISOString();
    out.push({nombre: n, tipo, fase: e.fase, titulo: tituloDe(root, n, e), actualizado, curso: e.entrada.curso || (dc ? dc.curso : null), clase: e.entrada.clase ?? (dc ? dc.clase : null)});
  }
  return out.sort((a, b) => String(b.actualizado).localeCompare(String(a.actualizado)));
}

const FASES_PENDIENTES = ['estructura', 'revision', 'necesita_accion', 'error', 'interrumpido'];

/** Temarios que Claude acabó y la profe aún no abrió, con la forma de `listar`. */
function temariosNuevos(root) {
  return nombresTemario(root).map((n) => ({n, e: leerEstado(root, n)})).filter(({e}) => e.tipo === 'temario' && e.nuevo).map(({n, e}) => {
    const t = leerJson(temarioPath(root, n));
    const titulo = t && typeof t.title === 'string' && t.title.trim() ? t.title.slice(0, 120) : n.replace(/_/g, ' ');
    return {nombre: n, tipo: 'temario', fase: e.fase, titulo, actualizado: e.actualizado, curso: null, clase: null};
  });
}

/** Presentaciones (y temarios nuevos) que esperan algo de la profe (más antiguas primero). */
function pendientes(root) {
  return [...listar(root).filter((d) => d.tipo !== 'curso' && FASES_PENDIENTES.includes(d.fase)), ...temariosNuevos(root)]
    .sort((a, b) => String(a.actualizado).localeCompare(String(b.actualizado)));
}

function lineasDeLog(file) {
  try {
    return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l !== '').slice(-MAX_LOG);
  } catch {
    return [];
  }
}

const RECORTE_CADA = 100;
const sinRecortar = new Map();

/** Añade una línea al log; de vez en cuando lo recorta a las últimas MAX_LOG. */
function agregarLog(root, nombre, linea) {
  const file = logPath(root, nombre);
  if (!file) throw new Error('Nombre de presentación no válido.');
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.appendFileSync(file, `${String(linea).replace(/[\r\n]+/g, ' ').slice(0, 2000)}\n`);
  const n = (sinRecortar.get(file) || 0) + 1;
  if (n >= RECORTE_CADA) {
    sinRecortar.set(file, 0);
    escribirAtomico(file, `${lineasDeLog(file).join('\n')}\n`);
  } else sinRecortar.set(file, n);
}

function leerLog(root, nombre, max = 200) {
  const file = logPath(root, nombre);
  if (!file) return [];
  return lineasDeLog(file).slice(-(Number.isInteger(max) && max > 0 ? max : 200));
}

module.exports = {
  FASES_DECK, FASES_CURSO, FASES_TEMARIO, EN_CURSO, TIPOS, ACCIONES, NOMBRE_SEGURO, nombreSeguro,
  deckPath, coursePath, temarioPath, nombresTemario, outputDir, cursoDe, nombreWindows, faseDeArchivos, leerEstado, guardarEstado, marcarInterrumpidos,
  transicionValida, listar, pendientes, agregarLog, leerLog, escribirAtomico,
};
