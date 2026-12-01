// Trabajo en segundo plano: cada pocos segundos lanza lo que está en cola o adelanta clases de cursos,
// copia las clases listas a la carpeta del curso y avisa cuando algo espera a la profe.
// Corre en el servidor: sigue aunque se cierre el navegador. Se prueba en web/fondo.test.ts.
const est = require('./estado.js');
const files = require('./files.js');

/** Fases que piden algo a la profe → texto del aviso. */
const AVISOS = {
  estructura: 'Lista la estructura: revísala y apruébala.',
  revision: 'Listo el preview: revísalo y apruébalo.',
  necesita_accion: 'Claude necesita algo de ti.',
  error: 'Algo falló: entra para reintentar.',
  listo: 'Lista para descargar (PDF y PowerPoint).',
};

/**
 * deps: {root, flujo: {procesarCola, adelantar}, avisar({titulo, texto, url}), base: 'http://localhost:3001/'}.
 * tick() no se solapa consigo mismo.
 */
function crearFondo({root, flujo, avisar = () => {}, base = 'http://localhost:3001/'}) {
  let previo = null;
  let corriendo = false;
  let timer = null;

  function revisarCambios() {
    const lista = est.listar(root);
    const ahora = new Map(lista.map((d) => [d.nombre, d]));
    if (!previo) {
      // al arrancar: dejar al día las carpetas de los cursos, sin avisar de lo que ya esperaba
      for (const d of lista) if (d.tipo === 'curso') files.organizarCurso(root, d.nombre);
    } else {
      for (const d of lista) {
        const antes = previo.get(d.nombre);
        if (d.tipo === 'curso' || (antes && antes.fase === d.fase)) continue;
        if (d.fase === 'listo' && d.curso) files.organizarCurso(root, d.curso);
        if (AVISOS[d.fase]) {
          try {
            avisar({titulo: d.titulo, texto: AVISOS[d.fase], url: `${base}#/deck/${d.nombre}`});
          } catch {
            /* un aviso que falla no para el fondo */
          }
        }
      }
    }
    previo = ahora;
  }

  async function tick() {
    if (corriendo) return;
    corriendo = true;
    try {
      revisarCambios();
      const r = await flujo.procesarCola();
      if (!r) await flujo.adelantar();
    } catch (e) {
      console.error('Segundo plano:', (e && e.message) || e);
    } finally {
      corriendo = false;
    }
  }

  return {
    tick,
    iniciar(cada = 3000) {
      if (!timer) timer = setInterval(tick, cada);
      tick();
    },
    parar() {
      clearInterval(timer);
      timer = null;
    },
  };
}

/** Aviso de Windows (sale aunque el navegador esté cerrado). Al hacer clic abre la URL. */
function avisarWindows(root) {
  const {execFile} = require('child_process');
  const path = require('path');
  const script = path.join(root, 'scripts', 'avisar.ps1');
  return ({titulo, texto, url}) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
      {windowsHide: true, timeout: 20000, env: {...process.env, AVISO_TITULO: String(titulo).slice(0, 120), AVISO_TEXTO: String(texto).slice(0, 200), AVISO_URL: String(url).slice(0, 300)}},
      () => {});
  };
}

module.exports = {crearFondo, avisarWindows, AVISOS};
