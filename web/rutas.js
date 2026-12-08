// Rutas de la API (contrato: spec fase 3 §6). crearRutas(deps) -> {manejar(req, res)}.
// La tabla se recorre en orden y gana la primera que coincide en método y patrón; si ninguna, 404.
const fs = require('fs');
const path = require('path');
const est = require('./estado');
const files = require('./files');
const {send, readJson, allowed, servirEstatico} = require('./http');
const {escribirZip} = require('./zip');
const estilos = require('./estilos');

const ACCIONES = ['aprobar', 'cambios', 'preview', 'reintentar', 'cancelar', 'reexportar'];

/**
 * deps: {root, publicDir, host, port() , gestor, flujo, revisarRequisitos, abrirCarpeta}.
 * OJO: `port` es una FUNCIÓN que devuelve el puerto real.
 */
function crearRutas(deps) {
  const {root, publicDir, gestor, flujo, revisarRequisitos, abrirCarpeta} = deps;
  const inputDir = path.join(root, 'media', 'input');

  const responder = (res, r) => {
    if (!r.ok) return send(res, r.status || 400, {error: r.error, ...(r.faltantes ? {faltantes: r.faltantes} : {})});
    return send(res, r.trabajo ? 202 : 200, {nombre: r.nombre, trabajo: r.trabajo, ...(r.enCola ? {enCola: true} : {})});
  };
  const nombreOk = (n) => est.nombreSeguro(n);
  const tieneArchivo = (n) => ['deck.json', 'estado.json', 'course.json'].some((s) => fs.existsSync(path.join(root, 'decks', `${n}.${s}`)));
  // un temario (solo .temario.json o estado de temario) no es un deck ni un curso
  const existe = (n) => tieneArchivo(n) && (!est.nombresTemario(root).includes(n) || ['deck.json', 'course.json'].some((s) => fs.existsSync(path.join(root, 'decks', `${n}.${s}`))));
  // respuesta de los métodos de temarios: trabajo → 202; datos → 200 con el resultado; error → su estado
  const resp = (res, r) => (r.ok && !r.trabajo ? send(res, 200, r) : responder(res, r));
  const MAX_TEMARIO = 256 * 1024;
  const activo = (n) => Boolean(gestor.activoDe(null, n));

  function ficha(n) {
    const activo = gestor.activoDe(null, n);
    const item = est.listar(root).find((d) => d.nombre === n);
    return {titulo: item ? item.titulo : n.replace(/_/g, ' '), curso: item ? item.curso : null, estado: est.leerEstado(root, n), archivos: files.archivosDe(root, n), log: est.leerLog(root, n, 200), trabajo: activo ? activo.id : null};
  }

  /** POST /api/subidas?ext=pdf&nombre=<texto> (cuerpo binario) → media/input/<safe>.<ext>. */
  function subir(req, res, url) {
    const ext = String(url.searchParams.get('ext') || '').toLowerCase().replace(/^\./, '');
    const bytes = Number(req.headers['content-length']);
    const v = files.validarSubida({ext, bytes: Number.isFinite(bytes) ? bytes : undefined});
    if (!v.ok) return send(res, 400, {error: v.error});
    fs.mkdirSync(inputDir, {recursive: true});
    const {archivo, ruta} = files.rutaSubida(inputDir, url.searchParams.get('nombre') || 'archivo', ext);
    const tmp = `${ruta}.subiendo`;
    const out = fs.createWriteStream(tmp);
    let total = 0;
    let cortado = false;
    return new Promise((resolve) => {
      req.on('data', (c) => {
        total += c.length;
        if (total > files.MAX_SUBIDA && !cortado) {
          cortado = true;
          req.destroy();
          out.destroy();
          fs.rmSync(tmp, {force: true});
          send(res, 400, {error: 'El archivo es demasiado grande (máximo 100 MB).'});
          resolve();
        }
      });
      let listo = false;
      req.on('close', () => {
        // el navegador cortó la subida: no dejar el .subiendo abierto ni a medias
        if (listo || cortado || req.complete) return;
        cortado = true;
        out.destroy();
        fs.rmSync(tmp, {force: true});
        resolve();
      });
      req.pipe(out);
      out.on('finish', () => {
        listo = true;
        if (cortado) return resolve();
        if (total === 0) {
          fs.rmSync(tmp, {force: true});
          send(res, 400, {error: 'El archivo está vacío.'});
        } else {
          fs.renameSync(tmp, ruta);
          send(res, 200, {archivo});
        }
        resolve();
      });
      out.on('error', () => {
        fs.rmSync(tmp, {force: true});
        if (!res.headersSent) send(res, 500, {error: 'No pude guardar el archivo.'});
        resolve();
      });
    });
  }

  function servirArchivo(res, a) {
    const headers = {'Content-Type': a.mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Length': fs.statSync(a.ruta).size};
    if (a.descarga) headers['Content-Disposition'] = `attachment; filename="${a.descarga}"`;
    res.writeHead(200, headers);
    fs.createReadStream(a.ruta).pipe(res);
  }

  /** {nombre, cambios} si el curso viene de un temario; nunca falla. */
  function temarioDe(c) {
    try {
      const curso = files.leerCurso(root, c);
      if (!curso || !curso.source || curso.source.kind !== 'temario') return null;
      const r = flujo.sync(c);
      if (!r || !r.ok) return null;
      // al día con esta versión del temario (p. ej. tras llevar los cambios): sin aviso, aunque queden diferencias en clases
      if (r.synced && r.synced === r.updated) return {nombre: r.temario, cambios: 0};
      return {nombre: r.temario, cambios: r.cambios.filter((x) => !x.hecha).length};
    } catch {
      return null;
    }
  }

  /** Valida el nombre y ejecuta fn(nombre); su resultado sale por `resp`. */
  const conNombre = (fn) => async (req, res, [n, ...resto], url) => {
    if (!nombreOk(n)) return send(res, 400, {error: 'Nombre no válido.'});
    return resp(res, await fn(n, req, ...resto, url));
  };

  const G = 'GET';
  const U = 'PUT';
  const P = 'POST';
  const D = 'DELETE';
  const acc = ACCIONES.join('|');
  const rutas = [
    [G, /^\/api\/estado$/, async (req, res) => {
      const t = gestor.activoPesado();
      return send(res, 200, {requisitos: await revisarRequisitos(), trabajo: t ? t.resumen() : null});
    }],
    [G, /^\/api\/decks$/, (req, res) => send(res, 200, {
      decks: est.listar(root).map((d) => ({...d, miniatura: fs.existsSync(path.join(est.outputDir(root, d.nombre), 'preview', 'slide_01.png'))})),
    })],
    [G, /^\/api\/decks\/([^/]+)$/, (req, res, [n]) => {
      if (!nombreOk(n)) return send(res, 400, {error: 'Nombre no válido.'});
      if (!existe(n)) return send(res, 404, {error: 'No encuentro esa presentación.'});
      return send(res, 200, ficha(n));
    }],
    [P, /^\/api\/subidas$/, (req, res, _m, url) => subir(req, res, url)],
    [P, /^\/api\/decks$/, async (req, res) => responder(res, await flujo.crear(await readJson(req, 64 * 1024)))],
    [P, new RegExp(`^\\/api\\/decks\\/([^/]+)\\/(${acc})$`), async (req, res, [n, a]) => {
      if (!nombreOk(n)) return send(res, 400, {error: 'Nombre no válido.'});
      return responder(res, await flujo.accion(n, a, await readJson(req)));
    }],
    [G, /^\/api\/decks\/([^/]+)\/archivo\/(pptx|pdf|preview|slide)$/, (req, res, [n, tipo], url) => {
      const a = files.resolverDescarga(root, n, tipo, url.searchParams.get('n'));
      return a ? servirArchivo(res, a) : send(res, 404, {error: 'No encontrado'});
    }],
    [P, /^\/api\/decks\/([^/]+)\/abrir-carpeta$/, (req, res, [n]) => {
      if (!nombreOk(n)) return send(res, 400, {error: 'Nombre no válido.'});
      const dir = est.outputDir(root, n);
      if (!fs.existsSync(dir)) return send(res, 404, {error: 'Todavía no hay carpeta de salida.'});
      abrirCarpeta(dir);
      return send(res, 200, {ok: true});
    }],
    [G, /^\/api\/pendientes$/, (req, res) => send(res, 200, {pendientes: est.pendientes(root)})],
    [P, /^\/api\/cursos\/([^/]+)\/fondo$/, async (req, res, [c]) => {
      if (!nombreOk(c)) return send(res, 400, {error: 'Nombre no válido.'});
      const d = await readJson(req);
      return responder(res, flujo.fondoCurso(c, Boolean(d && d.activo)));
    }],
    [P, /^\/api\/esquemas$/, async (req, res) => {
      const r = await flujo.leerEsquema(await readJson(req));
      return r.ok ? send(res, 200, {titulo: r.titulo, nivel: r.nivel, items: r.items}) : send(res, r.status || 400, {error: r.error});
    }],
    [P, /^\/api\/cursos$/, async (req, res) => responder(res, await flujo.crearCurso(await readJson(req, 64 * 1024)))],
    [G, /^\/api\/cursos\/([^/]+)$/, (req, res, [c]) => {
      if (!nombreOk(c)) return send(res, 400, {error: 'Nombre no válido.'});
      if (!existe(c)) return send(res, 404, {error: 'No encuentro ese curso.'});
      return send(res, 200, {...ficha(c), clases: files.clasesDe(root, c), fondo: est.leerEstado(root, c).fondo, temario: temarioDe(c)});
    }],
    [P, new RegExp(`^\\/api\\/cursos\\/([^/]+)\\/(${acc})$`), async (req, res, [c, a]) => {
      if (!nombreOk(c)) return send(res, 400, {error: 'Nombre no válido.'});
      return responder(res, await flujo.accionCurso(c, a, await readJson(req)));
    }],
    [P, /^\/api\/cursos\/([^/]+)\/clases\/([^/]+)$/, async (req, res, [c, n]) => {
      if (!nombreOk(c) || !/^[A-Za-z0-9_-]{1,20}$/.test(n)) return send(res, 400, {error: 'Nombre no válido.'});
      return responder(res, await flujo.clase(c, n));
    }],
    [D, /^\/api\/decks\/([^/]+)$/, async (req, res, [n]) => {
      await readJson(req); // se ignora; solo fuerza la regla de JSON
      if (!nombreOk(n)) return send(res, 400, {error: 'Nombre no válido.'});
      const r = await flujo.eliminarDeck(n);
      return r.ok ? send(res, 200, {ok: true}) : responder(res, r);
    }],
    [D, /^\/api\/cursos\/([^/]+)$/, async (req, res, [c], url) => {
      await readJson(req);
      if (!nombreOk(c)) return send(res, 400, {error: 'Nombre no válido.'});
      const r = await flujo.eliminarCurso(c, url.searchParams.get('modo'));
      return r.ok ? send(res, 200, {ok: true}) : responder(res, r);
    }],
    // ----- temarios -----
    [G, /^\/api\/temarios$/, (req, res) => send(res, 200, {temarios: flujo.listarTemarios()})],
    [P, /^\/api\/temarios$/, async (req, res) => resp(res, await flujo.generarTemario(await readJson(req, 64 * 1024)))],
    [P, /^\/api\/temarios\/importar$/, async (req, res) => resp(res, await flujo.importarTemario(await readJson(req, 64 * 1024)))],
    [G, /^\/api\/temarios\/([^/]+)$/, conNombre((t) => flujo.leerTemario(t))],
    [U, /^\/api\/temarios\/([^/]+)$/, async (req, res, [t]) => {
      const d = await readJson(req, MAX_TEMARIO);
      if (!nombreOk(t)) return send(res, 400, {error: 'Nombre no válido.'});
      return resp(res, await flujo.guardarTemario(t, d));
    }],
    [D, /^\/api\/temarios\/([^/]+)$/, async (req, res, [t]) => {
      await readJson(req);
      if (!nombreOk(t)) return send(res, 400, {error: 'Nombre no válido.'});
      const r = await flujo.eliminarTemario(t);
      return r.ok ? send(res, 200, {ok: true}) : responder(res, r);
    }],
    [P, /^\/api\/temarios\/([^/]+)\/cambio$/, async (req, res, [t]) => {
      const d = await readJson(req);
      if (!nombreOk(t)) return send(res, 400, {error: 'Nombre no válido.'});
      return resp(res, await flujo.cambioTemario(t, d && d.texto));
    }],
    [P, /^\/api\/temarios\/([^/]+)\/revisar$/, async (req, res, [t]) => {
      await readJson(req);
      return conNombre((n) => flujo.revisarTemario(n))(req, res, [t]);
    }],
    [P, /^\/api\/temarios\/([^/]+)\/deshacer$/, async (req, res, [t]) => {
      await readJson(req);
      return conNombre((n) => flujo.deshacerTemario(n))(req, res, [t]);
    }],
    [P, /^\/api\/temarios\/([^/]+)\/(cancelar|reintentar)$/, async (req, res, [t, a]) => {
      await readJson(req);
      return conNombre((n) => flujo.accionTemario(n, a))(req, res, [t]);
    }],
    [P, /^\/api\/temarios\/([^/]+)\/exportar$/, async (req, res, [t]) => {
      const d = await readJson(req);
      return conNombre((n) => flujo.exportarTemario(n, d && d.formato))(req, res, [t]);
    }],
    [P, /^\/api\/temarios\/([^/]+)\/curso$/, async (req, res, [t]) => {
      await readJson(req);
      if (!nombreOk(t)) return send(res, 400, {error: 'Nombre no válido.'});
      const r = await flujo.cursoDeTemario(t);
      return r.ok ? send(res, 200, {titulo: r.titulo, nivel: r.nivel, items: r.items}) : responder(res, r);
    }],
    [P, /^\/api\/temarios\/([^/]+)\/enlazar$/, async (req, res, [t]) => {
      const d = await readJson(req);
      if (!nombreOk(t) || !nombreOk(d && d.curso)) return send(res, 400, {error: 'Nombre no válido.'});
      return resp(res, await flujo.enlazar(t, d.curso));
    }],
    [P, /^\/api\/temarios\/([^/]+)\/sugerencias\/([^/]+)$/, async (req, res, [t, id]) => {
      const d = await readJson(req);
      if (!nombreOk(t) || !/^[sc]\d+$/.test(id)) return send(res, 400, {error: 'Nombre no válido.'});
      return resp(res, await flujo.sugerencia(t, id, d && d.accion, d ? d.origen : undefined));
    }],
    [P, /^\/api\/temarios\/([^/]+)\/sugerencias$/, async (req, res, [t]) => {
      const d = await readJson(req);
      if (!nombreOk(t)) return send(res, 400, {error: 'Nombre no válido.'});
      if (!d || d.accion !== 'aplicar_todas') return send(res, 400, {error: 'Acción no válida.'});
      return resp(res, await flujo.aplicarTodasSugerencias(t, d.origen));
    }],
    [G, /^\/api\/temarios\/([^/]+)\/archivo\/(docx|pdf)$/, (req, res, [t, formato]) => {
      const a = files.resolverTemario(root, t, formato);
      return a ? servirArchivo(res, a) : send(res, 404, {error: 'No encontrado'});
    }],
    [G, /^\/api\/temarios\/([^/]+)\/zip$/, async (req, res, [t]) => {
      if (!nombreOk(t)) return send(res, 400, {error: 'Nombre no válido.'});
      const z = flujo.datosZip(t);
      if (!z.ok) return responder(res, z);
      if (!z.listo) return send(res, 409, {error: z.faltan.join(' ')});
      res.writeHead(200, {'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${t}.zip"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
      // escribirZip destruye la respuesta con el error si falla (o si el cliente corta): sin esto, 'error' tumbaría el proceso
      res.on('error', () => {});
      try {
        await escribirZip(z.entradas, res);
        res.end();
      } catch {
        if (!res.destroyed) res.destroy();
      }
    }],
    [G, /^\/api\/cursos\/([^/]+)\/sync$/, conNombre((c) => flujo.sync(c))],
    [P, /^\/api\/cursos\/([^/]+)\/sync$/, async (req, res, [c]) => {
      await readJson(req);
      return conNombre((n) => flujo.aplicarSync(n))(req, res, [c]);
    }],
    // ----- estilos por nivel -----
    [G, /^\/api\/estilos$/, (req, res) => {
      const r = estilos.resumen(root, {activo});
      return r.ok === false ? send(res, r.status, {error: r.error}) : send(res, 200, r);
    }],
    [U, /^\/api\/estilos\/([^/]+)$/, async (req, res, [nivel]) => {
      const d = await readJson(req);
      const r = estilos.guardarNivel(root, nivel, d);
      if (!r.ok) return send(res, r.status || 400, {error: r.error});
      return send(res, 200, {ok: true, nivel: estilos.nivelResumen(root, nivel, {activo})});
    }],
    [P, /^\/api\/estilos\/([^/]+)\/aplicar$/, async (req, res, [nivel]) => {
      await readJson(req);
      const r = await flujo.aplicarEstilos(nivel);
      if (!r.ok) return responder(res, r);
      return send(res, 200, {ok: true, encolados: r.encolados, saltados: r.saltados});
    }],
    [G, /^\/api\/trabajos\/([A-Za-z0-9]+)\/eventos$/, (req, res, [id]) => {
      const job = gestor.obtener(id);
      return job ? job.suscribir(req, res) : send(res, 404, {error: 'No encontrado'});
    }],
  ];

  async function manejar(req, res) {
    const host = deps.host;
    const port = deps.port();
    const url = new URL(req.url, `http://${host}:${port}`);
    const esSubida = req.method === 'POST' && url.pathname === '/api/subidas';
    if (!allowed(req, esSubida, {host, port})) return send(res, 403, {error: 'No permitido'});
    const p = url.pathname;
    try {
      if (servirEstatico(req, res, publicDir, p)) return;
      for (const [metodo, patron, fn] of rutas) {
        if (req.method !== metodo) continue;
        const m = patron.exec(p);
        if (m) return await fn(req, res, m.slice(1).map((x) => decodeURIComponent(x)), url);
      }
      return send(res, 404, {error: 'No encontrado'});
    } catch (e) {
      if (!res.headersSent) return send(res, e && e.message === 'Petición demasiado grande' ? 413 : 400, {error: String(e && e.message)});
      res.end();
    }
  }

  return {manejar};
}

module.exports = {crearRutas};
