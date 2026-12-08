// Qué mandar a la papelera al borrar una presentación, un curso o un temario. No borra nada por sí mismo:
// calcula rutas y, en "solo", mueve las clases fuera del curso antes de pedir la papelera.
const fs = require('fs');
const path = require('path');
const est = require('./estado.js');
const files = require('./files.js'); // leerCurso

/** Rutas absolutas existentes de una presentación: carpetas primero, luego los json y el log. */
function rutasDeck(root, n) {
  if (!est.nombreSeguro(n)) return [];
  const d = path.join(root, 'decks');
  const todas = [
    est.outputDir(root, n),
    path.join(root, 'media', 'work', n),
    est.deckPath(root, n),
    path.join(d, `${n}.estado.json`),
    path.join(d, `${n}.log`),
  ];
  return todas.filter((r) => fs.existsSync(r));
}

/** Nombres de deck de las clases de un curso. */
function decksDeCurso(root, c) {
  const curso = files.leerCurso(root, c);
  if (!curso) return [];
  return curso.items.filter((it) => it && est.nombreSeguro(it.deck)).map((it) => it.deck);
}

/** Modo "solo": las clases salen del curso (a donde irían sin él) y el curso va a la papelera. */
async function soltarClases(root, c, papelera, renombrar = fs.renameSync) {
  const base = path.join(root, 'media', 'output', c) + path.sep;
  const sueltas = [];
  for (const n of decksDeCurso(root, c)) {
    const actual = est.outputDir(root, n);
    if (!actual.startsWith(base) || !fs.existsSync(actual)) continue;
    const destino = est.outputDir(root, n, {excluir: c});
    if (destino === actual) continue;
    // sobras de verdad en el destino: a la papelera antes (nada se borra definitivamente)
    if (fs.existsSync(destino)) {
      const r = await papelera.mover([destino]);
      if (!r.ok) return {ok: false, error: r.error};
    }
    // un solo rename atómico de la carpeta: si algo está abierto falla entero y no se mueve nada
    try {
      fs.mkdirSync(path.dirname(destino), {recursive: true});
      renombrar(actual, destino);
    } catch {
      return {ok: false, error: `Cierra «${n}» (está abierto, quizá en PowerPoint) y repite.`};
    }
    sueltas.push(n);
  }
  const d = path.join(root, 'decks');
  const rutas = [est.coursePath(root, c), path.join(d, `${c}.estado.json`), path.join(d, `${c}.log`), path.join(root, 'media', 'output', c)].filter((r) => fs.existsSync(r));
  const r = await papelera.mover(rutas);
  if (!r.ok) return {ok: false, error: r.error};
  // las clases ya no son del curso: que listar y la vista del deck no lo digan
  for (const n of sueltas) {
    try {
      const e = est.leerEstado(root, n);
      if (e && fs.existsSync(path.join(d, `${n}.estado.json`)) && e.entrada.curso === c) est.guardarEstado(root, n, {entrada: {curso: null, clase: null}});
    } catch { /* estado ilegible: no bloquea */ }
  }
  return {ok: true};
}

/** Rutas existentes de un temario: su carpeta de exportación y sus archivos en decks/. */
function rutasTemario(root, t) {
  if (!est.nombreSeguro(t)) return [];
  const d = path.join(root, 'decks');
  const todas = [
    path.join(root, 'media', 'output', 'Temarios', t),
    est.temarioPath(root, t),
    path.join(d, `${t}.temario.prev.json`),
    path.join(d, `${t}.revision.json`),
    path.join(d, `${t}.revision.anterior.json`),
    path.join(d, `${t}.ignoradas.json`),
    path.join(d, `${t}.cambio.json`),
    path.join(d, `${t}.prev.info.json`),
    path.join(d, `${t}.estado.json`),
    path.join(d, `${t}.log`),
  ];
  return todas.filter((r) => fs.existsSync(r));
}

/** Quita `t` de `base` de los demás temarios (salvo los de `saltar(n)`). Devuelve los cambiados. */
function quitarDeBases(root, t, saltar = () => false) {
  const out = [];
  for (const n of est.nombresTemario(root)) {
    if (n === t || saltar(n)) continue;
    const f = est.temarioPath(root, n);
    try {
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (!j || !Array.isArray(j.base) || !j.base.includes(t)) continue;
      j.base = j.base.filter((b) => b !== t);
      fs.writeFileSync(f, `${JSON.stringify(j, null, 2)}
`, 'utf8');
      out.push(n);
    } catch { /* temario ilegible: lo limpia leerTemario al abrirlo */ }
  }
  return out;
}

module.exports = {rutasDeck, decksDeCurso, soltarClases, rutasTemario, quitarDeBases};
