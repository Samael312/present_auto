// Paletas de color por nivel (assets/paletas.json) y la elección de cada nivel (assets/estilos.json).
// La derivación repite IGUAL engine/paletas.py: los vectores de engine/tests/fixtures/paletas_vectores.json
// obligan a que den lo mismo (web/estilos.test.ts). Sin red ni procesos.
const fs = require('fs');
const path = require('path');
const est = require('./estado');

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const ORIGINAL = 'original';
const BUNDLED = path.join(__dirname, '..', 'assets', 'paletas.json');
const HEX = /^#[0-9A-Fa-f]{6}$/;
const WORD_HEX = /^[0-9A-Fa-f]{6}$/;
const WORD_KEYS = ['banda', 'titulo', 'zebra', 'borde'];
const COLORES = ['principal', 'oscuro', 'claro', 'tinte50', 'tinte100'];
const DANADO = 'assets/estilos.json está dañado: todos los niveles usan «original» hasta que guardes uno.';

const esObjeto = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const esColor = (v) => typeof v === 'string' && HEX.test(v);
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (cs) => `#${cs.map((c) => c.toString(16).toUpperCase().padStart(2, '0')).join('')}`;

/** p entero en %; destino 0 (negro) o 255 (blanco). Aritmética entera, empates hacia arriba. */
const mezclar = (h, destino, p) => hex(rgb(h).map((c) => Math.floor((c * (100 - p) + destino * p + 50) / 100)));

function lin(c) {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** Contraste WCAG 2.x del texto blanco sobre h. */
function contrasteBlanco(h) {
  const [r, g, b] = rgb(h);
  return 1.05 / (0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) + 0.05);
}

/** h si llega a 4.5:1 con blanco; si no, el primer mezclar(h, negro, 5k) que llegue (siempre desde h). */
function corregirContraste(h) {
  const H = h.toUpperCase();
  if (contrasteBlanco(H) >= 4.5) return H;
  for (let k = 1; k <= 20; k++) {
    const d = mezclar(H, 0, 5 * k);
    if (contrasteBlanco(d) >= 4.5) return d;
  }
  return '#000000';
}

const derivados = (p) => ({oscuro: mezclar(p, 0, 25), claro: mezclar(p, 255, 30), tinte50: mezclar(p, 255, 92), tinte100: mezclar(p, 255, 80)});

/** Copia de la paleta; con un principal válido distinto del suyo, ese principal corregido y sus derivados (sin `word`). */
function derivar(paleta, principal) {
  const p = JSON.parse(JSON.stringify(paleta));
  if (!esColor(principal)) return p;
  const P = principal.toUpperCase();
  if (P === String(paleta.principal).toUpperCase()) return p;
  const fixed = corregirContraste(P);
  Object.assign(p, {principal: fixed}, derivados(fixed));
  delete p.word;
  return p;
}

/** {banda, titulo, zebra, borde} (hex sin #), como engine/paletas.colores_word. */
function coloresWord(p) {
  if (esObjeto(p.word)) return {...p.word};
  return {banda: p.oscuro.slice(1), titulo: p.tinte100.slice(1), zebra: p.tinte50.slice(1), borde: p.tinte100.slice(1)};
}

const colores = (v, n) => Array.isArray(v) && v.length === n && v.every(esColor);

function paletaValida(p) {
  if (!esObjeto(p) || typeof p.id !== 'string' || !p.id || typeof p.nombre !== 'string' || !p.nombre) return false;
  if (!COLORES.every((k) => esColor(p[k]))) return false;
  if (!colores(p.fondo, 3) || !colores(p.acentos, 5)) return false;
  if ('rosa' in p && !esColor(p.rosa)) return false;
  const w = p.word;
  if (w !== undefined && w !== null && !(esObjeto(w) && WORD_KEYS.every((k) => typeof w[k] === 'string' && WORD_HEX.test(w[k])))) return false;
  return true;
}

function leerJson(f) {
  try {
    return {ok: true, data: JSON.parse(fs.readFileSync(f, 'utf8'))};
  } catch (e) {
    return {ok: false, falta: e && e.code === 'ENOENT'};
  }
}

function parsePaletas(r) {
  const out = {};
  const items = r.ok && esObjeto(r.data) ? r.data.paletas : null;
  for (const p of Array.isArray(items) ? items : []) if (paletaValida(p)) out[p.id] = p;
  return out[ORIGINAL] ? out : null;
}

/** {id: paleta} (en el orden del archivo) de <root>/assets/paletas.json; si falta o está dañado, el del repo. */
function cargarPaletas(root, bundled = BUNDLED) {
  return parsePaletas(leerJson(path.join(root, 'assets', 'paletas.json'))) || parsePaletas(leerJson(bundled));
}

const estilosPath = (root) => path.join(root, 'assets', 'estilos.json');
const original = () => ({paleta: ORIGINAL, principal: null, cambiado: null});

/** Entrada de un nivel, limpia; «original» si no vale (mismas reglas que paleta_de_nivel). */
function entradaLimpia(e, pals) {
  if (!esObjeto(e) || typeof e.paleta !== 'string' || !Object.prototype.hasOwnProperty.call(pals, e.paleta)) return original();
  const cambiado = typeof e.cambiado === 'string' && !Number.isNaN(Date.parse(e.cambiado)) ? e.cambiado : null;
  return {paleta: e.paleta, principal: esColor(e.principal) ? e.principal.toUpperCase() : null, cambiado};
}

/** {niveles: {A1..C2: {paleta, principal|null, cambiado|null}}, error?}. Dañado → todo «original» + error. */
function leerEstilos(root, pals = cargarPaletas(root)) {
  const r = leerJson(estilosPath(root));
  const niveles = {};
  for (const n of LEVELS) niveles[n] = original();
  if (!r.ok) return r.falta ? {niveles} : {niveles, error: DANADO};
  if (!esObjeto(r.data)) return {niveles, error: DANADO};
  const raw = esObjeto(r.data.niveles) ? r.data.niveles : {};
  for (const n of LEVELS) niveles[n] = entradaLimpia(raw[n], pals);
  return {niveles};
}

/** Paleta del nivel ya derivada y corregida (como engine/paletas.paleta_de_nivel). */
function paletaDeNivel(root, nivel) {
  const pals = cargarPaletas(root);
  const e = LEVELS.includes(nivel) ? leerEstilos(root, pals).niveles[nivel] : original();
  return derivar(pals[e.paleta], e.principal);
}

/** Principal que cuenta: null si es el de la paleta (así «#1e6fa8» sobre océano no es un cambio). */
const principalEfectivo = (pals, paleta, principal) => (principal && principal.toUpperCase() !== pals[paleta].principal.toUpperCase() ? principal.toUpperCase() : null);

/** Guarda la elección de un nivel. `cambiado` (ISO) solo si cambia de verdad la paleta o el principal. */
function guardarNivel(root, nivel, datos) {
  if (!LEVELS.includes(nivel)) return {ok: false, error: 'Nivel no válido: usa A1, A2, B1, B2, C1 o C2.'};
  const d = esObjeto(datos) ? datos : null;
  if (!d) return {ok: false, error: 'Faltan la paleta y el color.'};
  const pals = cargarPaletas(root);
  if (typeof d.paleta !== 'string' || !Object.prototype.hasOwnProperty.call(pals, d.paleta)) return {ok: false, error: 'Esa paleta no existe.'};
  if (d.principal !== undefined && d.principal !== null && !esColor(d.principal)) return {ok: false, error: 'El color tiene que ser #RRGGBB (por ejemplo #1E6FA8).'};
  const principal = d.principal ? d.principal.toUpperCase() : null;

  const file = estilosPath(root);
  const r = leerJson(file);
  const danado = (!r.ok && !r.falta) || (r.ok && !esObjeto(r.data));
  const base = r.ok && esObjeto(r.data) ? r.data : {};
  const raw = esObjeto(base.niveles) ? base.niveles : {};
  const antes = entradaLimpia(raw[nivel], pals);
  const cambia = antes.paleta !== d.paleta || principalEfectivo(pals, antes.paleta, antes.principal) !== principalEfectivo(pals, d.paleta, principal);
  const entrada = {paleta: d.paleta, principal, cambiado: cambia ? new Date().toISOString() : antes.cambiado};
  const nuevo = {...base, version: 1, niveles: {...raw, [nivel]: entrada}};
  try {
    fs.mkdirSync(path.dirname(file), {recursive: true});
    if (danado) fs.copyFileSync(file, `${file}.danado`); // se guarda lo que había antes de reescribirlo
    est.escribirAtomico(file, `${JSON.stringify(nuevo, null, 2)}\n`);
  } catch {
    // p. ej. EPERM en Windows si el motor tiene el archivo abierto
    return {ok: false, status: 409, error: 'No pude guardar; repite en un momento.'};
  }
  return {ok: true, nivel, entrada, cambiado: cambia};
}

function mtime(f) {
  try {
    return fs.statSync(f).mtimeMs;
  } catch {
    return null;
  }
}
function leer(f) {
  const r = leerJson(f);
  return r.ok ? r.data : null;
}

/** Exactamente engine/build.py _use_template: con plantilla el motor no usa la paleta (o falla si falta el archivo). */
function conPlantilla(deck) {
  return esObjeto(deck) && deck.mode === 'homogeneizar' && Boolean(deck.template);
}

const OCUPADAS = [...est.EN_CURSO, 'en_cola'];

/**
 * Material exportado de cada nivel:
 * {A1..C2: {viejos, total, temarios: [{nombre, libre}], clases: [{nombre, libre}]}}.
 * - temarios: del nivel y con Word o PDF; clases: del nivel, sin plantilla y con PDF.
 * - viejos: PDF con fecha anterior a `cambiado` del nivel. Límite conocido: un export que ya corría cuando cambió
 *   la paleta (el motor la leyó al empezar) acaba con un PDF posterior a `cambiado` y cuenta como nuevo.
 * - libre: Aplicar lo volvería a exportar ahora (clase en `listo`; nada en curso ni en cola). total = cuántos libres.
 * activo(nombre): ¿hay un trabajo corriendo con ese nombre? (gestor.activoDe).
 */
function material(root, {activo = () => false, estilos = leerEstilos(root)} = {}) {
  const out = {};
  for (const n of LEVELS) out[n] = {viejos: 0, total: 0, temarios: [], clases: []};
  const viejo = (nivel, pdf) => {
    const c = estilos.niveles[nivel].cambiado;
    return pdf !== null && c !== null && pdf < Date.parse(c);
  };
  const temarios = est.nombresTemario(root);
  for (const t of temarios) {
    const tem = leer(est.temarioPath(root, t));
    const nivel = esObjeto(tem) ? tem.level : null;
    if (!LEVELS.includes(nivel)) continue;
    const dir = path.join(root, 'media', 'output', 'Temarios', t);
    const pdf = mtime(path.join(dir, `${t}.pdf`));
    if (pdf === null && mtime(path.join(dir, `${t}.docx`)) === null) continue;
    const libre = !OCUPADAS.includes(est.leerEstado(root, t).fase) && !activo(t);
    out[nivel].temarios.push({nombre: t, libre});
    if (viejo(nivel, pdf)) out[nivel].viejos++;
    if (libre) out[nivel].total++;
  }
  const esTemario = new Set(temarios);
  for (const d of est.listar(root)) {
    if (d.tipo === 'curso' || esTemario.has(d.nombre)) continue;
    const deck = leer(est.deckPath(root, d.nombre));
    const nivel = esObjeto(deck) && esObjeto(deck.meta) ? deck.meta.level : null;
    if (!LEVELS.includes(nivel) || conPlantilla(deck)) continue;
    const pdf = mtime(path.join(est.outputDir(root, d.nombre), `${d.nombre}.pdf`));
    if (pdf === null) continue;
    const libre = d.fase === 'listo' && !activo(d.nombre);
    out[nivel].clases.push({nombre: d.nombre, libre});
    if (viejo(nivel, pdf)) out[nivel].viejos++;
    if (libre) out[nivel].total++;
  }
  return out;
}

/** Lo que da GET /api/estilos. */
function resumen(root, {activo, bundled} = {}) {
  const pals = cargarPaletas(root, bundled);
  if (!pals) return {ok: false, status: 500, error: 'El archivo de paletas está dañado.'};
  const estilos = leerEstilos(root, pals);
  const mat = material(root, {activo, estilos});
  const niveles = {};
  for (const n of LEVELS) niveles[n] = fichaNivel(pals, estilos.niveles[n], mat[n]);
  return {paletas: Object.values(pals), niveles, ...(estilos.error ? {error: estilos.error} : {})};
}

function fichaNivel(pals, e, m) {
  const efectivo = derivar(pals[e.paleta], e.principal);
  const propio = principalEfectivo(pals, e.paleta, e.principal);
  return {paleta: e.paleta, principal: e.principal, efectivo, corregido: Boolean(propio) && corregirContraste(propio) !== propio,
    cambiado: e.cambiado, viejos: m.viejos, total: m.total};
}

/** La ficha de un nivel, igual que en resumen(). */
function nivelResumen(root, nivel, {activo} = {}) {
  return resumen(root, {activo}).niveles?.[nivel];
}

module.exports = {
  LEVELS, ORIGINAL, esColor, mezclar, contrasteBlanco, corregirContraste, derivados, derivar, coloresWord, paletaValida,
  cargarPaletas, leerEstilos, paletaDeNivel, guardarNivel, conPlantilla, material, resumen, nivelResumen,
};
