// Trabajo en segundo plano: cada pocos segundos lanza lo que está en cola o adelanta clases de cursos,
// copia las clases listas a la carpeta del curso y avisa cuando algo espera a la profe.
// Corre en el servidor: sigue aunque se cierre el navegador. Se prueba en web/fondo.test.ts.
const est = require('./estado.js');
const fs = require('fs');
const files = require('./files.js');

/** Fases que piden algo a la profe → texto del aviso. */
const AVISOS = {
  estructura: 'Lista la estructura: revísala y apruébala.',
  revision: 'Listo el preview: revísalo y apruébalo.',
  necesita_accion: 'Claude necesita algo de ti.',
  error: 'Algo falló: entra para reintentar.',
  listo: 'Lista para descargar (PDF y PowerPoint).',
};

/** Temario: qué acabó (por la última acción) → texto del aviso. */
const AVISOS_TEMARIO = {
  generar: 'Temario listo: revísalo.',
  cambio: 'Claude cambió el temario: revísalo.',
  revisar: 'Revisión del temario lista: mira las sugerencias.',
  exportar: 'Temario exportado: entra para descargarlo.',
};

/** Temarios con su fase, si hay trabajo y el título (no salen en est.listar). */
function listarTemarios(root) {
  return est.nombresTemario(root).map((n) => {
    const e = est.leerEstado(root, n);
    let titulo = n.replace(/_/g, ' ');
    try {
      const t = JSON.parse(fs.readFileSync(est.temarioPath(root, n), 'utf8'));
      if (t && typeof t.title === 'string' && t.title.trim()) titulo = t.title.trim().slice(0, 120);
    } catch {
      /* aún sin archivo */
    }
    const trabajando = est.EN_CURSO.includes(e.fase) || e.fase === 'en_cola' || Boolean(e.trabajo);
    return {nombre: n, fase: e.fase, trabajando, titulo, mensaje: e.mensaje, accion: e.ultimaAccion && e.ultimaAccion.accion};
  });
}

/** Texto del aviso de un temario que dejó de trabajar; null si no hay que avisar (p. ej. cancelado). */
function avisoTemario(t) {
  if (t.fase === 'error') return AVISOS.error;
  if (t.fase !== 'listo' || t.mensaje === 'Cancelado.') return null;
  return AVISOS_TEMARIO[t.accion] || null;
}

/**
 * deps: {root, flujo: {procesarCola, adelantar}, avisar({titulo, texto, url}), base: 'http://localhost:3001/'}.
 * tick() no se solapa consigo mismo.
 */
function crearFondo({root, flujo, avisar = () => {}, base = 'http://localhost:3001/'}) {
  let previo = null;
  let previoT = null; // temarios: nombre → {trabajando, …}
  let corriendo = false;
  let timer = null;

  const avisarSeguro = (a) => {
    try {
      avisar(a);
    } catch {
      /* un aviso que falla no para el fondo */
    }
  };

  /** Un temario que trabajaba y ya no (exportar no cambia de fase: se mira el trabajo). */
  function revisarTemarios() {
    const lista = listarTemarios(root);
    if (previoT) {
      for (const t of lista) {
        const antes = previoT.get(t.nombre);
        if (!antes || !antes.trabajando || t.trabajando) continue;
        const texto = avisoTemario(t);
        if (texto) avisarSeguro({titulo: t.titulo, texto, url: `${base}#/temario/${t.nombre}`});
      }
    }
    previoT = new Map(lista.map((t) => [t.nombre, t]));
  }

  function revisarCambios() {
    revisarTemarios();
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
        if (AVISOS[d.fase]) avisarSeguro({titulo: d.titulo, texto: AVISOS[d.fase], url: `${base}#/deck/${d.nombre}`});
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

module.exports = {crearFondo, avisarWindows, AVISOS, AVISOS_TEMARIO};
