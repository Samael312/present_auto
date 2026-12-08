// Orquestador de presentaciones y cursos: une estado, trabajos, prompts de Claude y el motor Python.
// Patrón de video-automation/web/flujo.js. Se prueba en web/flujo.test.ts con Claude y comandos falsos.
// Cada operación devuelve {ok:true, nombre, trabajo, hecho} (hecho = promesa del trabajo en segundo plano)
// o {ok:false, status, error}.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const lib = require('./lib');
const jobs = require('./jobs');
const est = require('./estado');
const files = require('./files');
const prompts = require('./prompts');
const eliminar = require('./eliminar');
const {crearPapelera} = require('./papelera');
const temarios = require('./temarios');
const estilos = require('./estilos');

const MIN = 60 * 1000;
const REQ_CLAUDE = ['claude', 'sesion', 'python'];
const REQ_MOTOR = ['python', 'engine'];
const TIPOS_CREAR = ['tema', 'guion', 'mejorar'];
const NIVELES = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const MAX_CLASES = 40; // igual que engine/course.py MAX_ITEMS

/** Comando corto (sin trabajo ni SSE): {code, stdout}. */
function correrSimpleReal(cmd, args, {cwd, timeoutMs = 90 * 1000} = {}) {
  const {execFile} = require('child_process');
  return new Promise((resolve) => {
    execFile(cmd, args, {cwd, windowsHide: true, timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, env: {...process.env, PYTHONIOENCODING: 'utf-8'}}, (err, stdout, stderr) => {
      resolve({code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: `${stdout || ''}${err && !stdout ? stderr || err.message : ''}`});
    });
  });
}

/** Mensaje del motor sin la línea "FALLO en el paso". */
const causaMotor = (out) => String(out || '').split(/\r?\n/).filter((l) => l.trim() && !/^FALLO en el paso/.test(l)).slice(-8).join('\n') || 'El motor falló sin decir por qué.';

/** Valida y limpia las clases editadas por la profe. Lanza Error con el problema en español. */
function limpiarClases(items) {
  if (!Array.isArray(items) || items.length < 1) throw new Error('El curso necesita al menos una clase.');
  if (items.length > MAX_CLASES) throw new Error(`Como mucho ${MAX_CLASES} clases por curso: divide el esquema en dos.`);
  const vistos = new Set();
  return items.map((it, i) => {
    const n = i + 1;
    if (!it || typeof it !== 'object') throw new Error(`La clase ${n} está vacía.`);
    const txt = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
    let clase = it.class;
    if (typeof clase === 'string' && /^\d{1,3}$/.test(clase.trim())) clase = Number(clase.trim());
    if (!(Number.isInteger(clase) && clase >= 1 && clase <= 999) && !(typeof clase === 'string' && clase.trim() && clase.length <= 20)) throw new Error(`La fila ${n} no tiene número de clase.`);
    if (vistos.has(String(clase))) throw new Error(`La clase ${clase} está repetida.`);
    vistos.add(String(clase));
    const topic = txt(it.topic, 120);
    if (!topic) throw new Error(`La clase ${clase} no tiene tema.`);
    const out = {class: clase, topic, notes: typeof it.notes === 'string' ? it.notes.trim().slice(0, 1500) : ''};
    const module = txt(it.module, 60);
    const group = txt(it.group, 120);
    if (module) out.module = module;
    if (group) out.group = group;
    if (typeof it.unit_id === 'string' && /^u\d{1,4}$/.test(it.unit_id)) out.unit_id = it.unit_id;
    return out;
  });
}
const RE_ENTRADA = {guion: /^media\/input\/[A-Za-z0-9_-]{1,120}\.(md|txt|docx|pdf)$/, mejorar: /^media\/input\/[A-Za-z0-9_-]{1,120}\.(pptx|pdf)$/, plantilla: /^media\/input\/[A-Za-z0-9_-]{1,120}\.(pptx|potx)$/};
const FASE_TRABAJO = {estructura: 'estructurando', resumen: 'planificando'};

const err = (status, error, extra = {}) => ({ok: false, status, error, ...extra});

/** Línea de registro para eventos de Claude (herramientas y errores de herramienta). */
function lineaDeEvento(ev) {
  if (!ev || typeof ev !== 'object' || !ev.message || !Array.isArray(ev.message.content)) return null;
  for (const p of ev.message.content) {
    if (ev.type === 'assistant' && p.type === 'tool_use') {
      const i = p.input || {};
      const detalle = String(i.command || i.file_path || i.path || i.pattern || '').replace(/\s+/g, ' ').slice(0, 160);
      return `> ${p.name}${detalle ? ` ${detalle}` : ''}`;
    }
    if (ev.type === 'user' && p.type === 'tool_result' && p.is_error) {
      const t = typeof p.content === 'string' ? p.content : Array.isArray(p.content) ? p.content.map((c) => c.text || '').join(' ') : '';
      return `! ${String(t).replace(/\s+/g, ' ').slice(0, 220)}`;
    }
  }
  return null;
}

function crearFlujo(opts) {
  const {
    root,
    gestor,
    python = path.join(root, '.venv', 'Scripts', 'python.exe'),
    claudeEnv = () => lib.claudeEnv(),
    resolveClaude = () => lib.resolveClaude(),
    correrComando = jobs.correrComando,
    correrClaude = jobs.correrClaude,
    faltantes = async () => [],
    uuid = () => crypto.randomUUID(),
    correrSimple = correrSimpleReal,
    papelera = crearPapelera(),
  } = opts;

  // Nombres que se están eliminando ahora mismo: nada puede arrancar sobre ellos.
  const eliminando = new Set();
  const enBorrado = (n) => err(409, `«${n.replace(/_/g, ' ')}» se está eliminando. Espera un momento.`);

  const existe = (n) => ['deck.json', 'estado.json', 'course.json'].some((s) => fs.existsSync(path.join(root, 'decks', `${n}.${s}`)));
  // un nombre nuevo de deck o curso tampoco puede ser el de un temario (compartirían estado y registro)
  const usado = (n) => existe(n) || fs.existsSync(est.temarioPath(root, n));
  const hayPreview = (n) => files.archivosDe(root, n).preview;
  const libre = (base) => {
    let n = base;
    for (let i = 2; usado(n); i++) n = `${base}_${i}`;
    return n;
  };

  // Comprobación sin await: entre ella y lanzar() no hay huecos donde arranque otro trabajo.
  const ocupado = () => (gestor.activoPesado() ? err(409, 'Espera a que termine el trabajo en curso.') : null);

  /** Servidor ocupado: deja la petición en cola (fase en_cola); procesarCola() la lanza al quedar libre. */
  function encolar({nombre, accion, datos = {}, desde, reintento = false, extra = {}}) {
    est.guardarEstado(root, nombre, {...extra, fase: 'en_cola', cola: {accion, datos: {...datos, reintento}, desde, en: Date.now()}, error: null, accion: null, mensaje: ''});
    return {ok: true, nombre, trabajo: null, enCola: true, hecho: Promise.resolve()};
  }

  /** Requisitos + sitio libre. Con `cola`, si está ocupado no da 409: encola. */
  async function puerta(req, cola, {valido} = {}) {
    if (cola && gestor.activoPesado()) return encolar(cola);
    const no = await chequear(req);
    const mal = valido && valido(); // tras el await el contexto pudo cambiar: no escribir nada
    if (mal) return mal;
    if (no && cola && !no.faltantes && gestor.activoPesado()) return encolar(cola);
    return no;
  }

  /** Sin await: entre esto y lanzar() no arranca nada más. Ocupado → en cola. */
  const sitio = (cola) => (gestor.activoPesado() ? encolar(cola) : null);

  async function chequear(req) {
    const pesado = gestor.activoPesado();
    if (pesado) return err(409, `Espera a que termine ${pesado.nombre || 'el trabajo en curso'}.`);
    const f = await faltantes(req);
    if (f.length) return err(409, 'Falta algo en este PC para hacerlo.', {faltantes: f});
    return null;
  }

  // ----- un trabajo -----
  function lanzar(nombre, tipoTrabajo, cuerpo) {
    const job = gestor.crear({tipo: tipoTrabajo, plan: null, nombre, pesado: true});
    const seg = {pct: 0, mensaje: ''};
    const c = {
      estado: (patch) => {
        const e = est.guardarEstado(root, nombre, patch);
        job.emitir({type: 'estado', estado: e});
        return e;
      },
      log: (l) => {
        try {
          est.agregarLog(root, nombre, l);
          job.emitir({type: 'log', linea: l});
        } catch {
          /* el log no debe tumbar el trabajo */
        }
      },
      progreso: (m, pct) => {
        if (typeof pct === 'number') seg.pct = Math.max(seg.pct, Math.min(100, pct));
        if (m) seg.mensaje = m;
        job.emitir({type: 'progreso', mensaje: seg.mensaje, pct: seg.pct || null, inicio: job.inicio});
      },
    };
    // progreso del motor: media/work/<N>/progress.json (lo escribe engine preview/export mientras corre)
    const progFile = path.join(root, 'media', 'work', nombre, 'progress.json');
    let visto = 0;
    const tick = setInterval(() => {
      let prog;
      try {
        prog = JSON.parse(fs.readFileSync(progFile, 'utf8'));
      } catch {
        return;
      }
      if (!prog || typeof prog.t !== 'number' || prog.t * 1000 < job.inicio - 2000 || prog.t === visto) return;
      visto = prog.t;
      const h = lib.hitoDeMotor(prog);
      if (h) c.progreso(h.mensaje, h.pct);
    }, 1000);
    const hecho = (async () => {
      try {
        await cuerpo(job, c);
      } catch (e) {
        c.estado({fase: 'error', error: lib.friendlyError(String(e && e.message)), trabajo: null});
      } finally {
        clearInterval(tick);
        const fin = est.leerEstado(root, nombre);
        job.emitir({type: 'fin', ok: fin.fase !== 'error' && !fin.error});
        job.terminar();
      }
    })();
    return {ok: true, nombre, trabajo: job.id, hecho};
  }

  /**
   * Corre Claude y deja la fase según lo que devuelva. espera: 'estructura' | 'resumen'.
   * Temarios: `alFallar()` deshace lo de Claude antes de escribir una fase que no sea la buena,
   * `accionEsError` convierte NECESITA_ACCION en error y `sinBloque` nombra lo que falta sin RESUMEN.
   */
  async function pasoClaude(job, c, nombre, {sessionId, resume, prompt, espera, faseOk, desde, validar, alFallar = null, accionEsError = false, sinBloque = 'el preview', protegidas = []}) {
    const mal = (patch) => {
      if (alFallar) alFallar();
      return c.estado(patch);
    };
    const r = resolveClaude();
    if (!r) return mal({fase: 'error', error: 'Claude Code no está instalado en este PC (no encuentro claude).', trabajo: null});
    c.log(`== Claude (${espera}) ==`);
    // Sonnet basta para proponer o retocar la estructura; el plan y el preview, con Opus
    const modelo = espera === 'estructura' ? 'sonnet' : 'opus';
    const run = await correrClaude(job, [...r.prefijo, ...prompts.argsClaude({sessionId, resume, modelo, protegidas})], prompt, {
      cwd: root, env: claudeEnv(), comando: r.cmd, shell: false, timeoutMs: 30 * MIN,
      onEvento: (ev) => {
        const m = lib.progressMessage(ev);
        const h = espera === 'resumen' ? lib.hitoDeEvento(ev) : null;
        if (m || h) c.progreso(m, h === null ? undefined : h);
        const l = lineaDeEvento(ev);
        if (l) c.log(l);
      },
    });
    if (job.cancelado) return mal({fase: desde, trabajo: null, mensaje: 'Cancelado.'});
    const s = prompts.parseSalida(run && run.result);
    for (const d of s.denegaciones) c.log(`Permiso denegado: ${d.herramienta} ${d.detalle}`.trim());
    const sid = (run && run.result && run.result.session_id) || sessionId || resume || null;
    if (!run || !run.result) return mal({fase: 'error', error: lib.friendlyError((run && run.stderr) || 'Claude no respondió.'), trabajo: null});
    if (run.result.is_error) return mal({fase: 'error', error: lib.friendlyError(run.result.result || run.stderr), trabajo: null});
    if (s.accion && accionEsError) return mal({fase: 'error', error: s.accion, accion: null, trabajo: null, sessionId: sid});
    if (s.accion) return c.estado({fase: 'necesita_accion', accion: s.accion, error: null, trabajo: null, sessionId: sid});
    const bloque = espera === 'estructura' ? s.estructura : s.resumen;
    const problema = !bloque ? 'sin' : validar ? await validar() : null;
    if (problema) {
      const den = s.denegaciones.length ? ` Claude no tuvo permiso para: ${s.denegaciones.map((d) => `${d.herramienta} ${d.detalle}`.trim()).join('; ')}.` : '';
      const que = espera === 'estructura' ? 'la estructura' : problema === 'sin' ? sinBloque : problema;
      return mal({fase: 'error', error: `Claude terminó sin preparar ${que}.${den} Mira el registro y reintenta.`, trabajo: null, sessionId: sid});
    }
    return c.estado({fase: faseOk, [espera]: bloque, accion: null, error: null, mensaje: '', trabajo: null, sessionId: sid});
  }

  /** Corre el motor (export | preview) sin Claude. */
  /** faseError: a qué fase va si falla (reexportar vuelve a `listo`: el PDF de antes sigue valiendo). */
  async function pasoMotor(job, c, nombre, cmd, {faseOk, desde, faseError = 'error'}) {
    c.log(`== engine ${cmd} ==`);
    c.progreso(cmd === 'export' ? 'Exportando el PDF con PowerPoint…' : 'Construyendo el preview…');
    const r = await correrComando(job, python, ['-m', 'engine', cmd, nombre], {
      cwd: root, shell: false, timeoutMs: 10 * MIN,
      onLine: (l) => {
        if (String(l).trim()) {
          c.log(String(l).trim().slice(0, 300));
        }
      },
    });
    if (job.cancelado) return c.estado({fase: desde, trabajo: null, mensaje: 'Cancelado.'});
    if (r.code === 0) return c.estado({fase: faseOk, error: null, accion: null, mensaje: '', trabajo: null});
    const causa = (r.cola || []).filter((l) => String(l).trim()).slice(-12).join('\n');
    const sinPP = /PowerPoint/i.test(causa) && /no (está|hay|disponible)|unavailable/i.test(causa);
    return c.estado({fase: faseError, error: sinPP ? 'Sin PowerPoint no puedo hacer el PDF; el .pptx está en la carpeta.' : causa || 'El motor falló sin decir por qué.', trabajo: null});
  }

  // ----- arranque de un deck nuevo -----
  function promptInicial(e) {
    const {entrada: en, tipo, nombre} = e;
    if (tipo === 'tema') return prompts.promptCrearTema({nombre, texto: en.texto, nivel: en.nivel, clase: en.clase});
    if (tipo === 'guion') return prompts.promptCrearGuion({nombre, archivo: en.archivo, nivel: en.nivel, clase: en.clase});
    if (tipo === 'mejorar') return prompts.promptMejorar({nombre, archivo: en.archivo, plantilla: en.plantilla, nivel: en.nivel, clase: en.clase});
    if (tipo === 'clase') return prompts.promptClase({curso: en.curso, clase: en.clase, nombre});
    if (tipo === 'curso') return prompts.promptCurso({nombre, texto: en.texto, archivo: en.archivo, nivel: en.nivel});
    throw new Error('tipo no válido');
  }

  function arrancar(nombre) {
    const e = est.leerEstado(root, nombre);
    const prompt = promptInicial(e); // valida (puede lanzar)
    const espera = e.tipo === 'mejorar' ? 'resumen' : 'estructura';
    const faseOk = e.tipo === 'mejorar' ? 'revision' : 'estructura';
    const sessionId = uuid();
    est.guardarEstado(root, nombre, {fase: FASE_TRABAJO[espera], sessionId, error: null, accion: null, ultimaAccion: {accion: 'crear', datos: {}}});
    return lanzar(nombre, 'crear', async (job, c) => {
      c.estado({trabajo: job.id});
      const validar = espera === 'resumen' ? () => (hayPreview(nombre) ? null : 'el preview') : null;
      await pasoClaude(job, c, nombre, {sessionId, prompt, espera, faseOk, desde: 'interrumpido', validar});
    });
  }

  async function crear(datos = {}) {
    const d = datos && typeof datos === 'object' ? datos : {};
    if (!TIPOS_CREAR.includes(d.tipo)) return err(400, 'Tipo de presentación no válido.');
    let nombre;
    const entrada = {nivel: d.nivel || null, clase: d.clase === '' || d.clase === undefined ? null : Number(d.clase)};
    try {
      if (d.tipo === 'tema') {
        entrada.texto = prompts.limpiarTexto(d.texto);
        nombre = lib.nombreDeTema(entrada.texto, usado);
      } else {
        if (typeof d.archivo !== 'string' || !RE_ENTRADA[d.tipo].test(d.archivo) || !fs.existsSync(path.join(root, d.archivo))) return err(400, 'No encuentro el archivo subido.');
        entrada.archivo = d.archivo;
        if (d.plantilla) {
          if (d.tipo !== 'mejorar' || !RE_ENTRADA.plantilla.test(d.plantilla) || !fs.existsSync(path.join(root, d.plantilla))) return err(400, 'No encuentro la plantilla.');
          entrada.plantilla = d.plantilla;
        }
        nombre = libre(lib.safeName(path.basename(d.archivo)));
      }
      promptInicial({tipo: d.tipo, nombre, entrada}); // valida nivel/clase antes de guardar nada
    } catch (e) {
      return err(400, String(e.message || e).replace(/^./, (x) => x.toUpperCase()));
    }
    const q = {nombre, accion: 'crear', desde: 'interrumpido', extra: {tipo: d.tipo, entrada}};
    const no = (await puerta(REQ_CLAUDE, q)) || sitio(q);
    if (no) return no;
    est.guardarEstado(root, nombre, {tipo: d.tipo, entrada, fase: 'nueva'});
    return arrancar(nombre);
  }

  /** Reconoce un esquema subido con `engine outline` (sin Claude): {ok, titulo, nivel, items}. */
  async function leerEsquema(datos = {}) {
    const d = datos && typeof datos === 'object' ? datos : {};
    if (typeof d.archivo !== 'string' || !RE_ENTRADA.guion.test(d.archivo) || !fs.existsSync(path.join(root, d.archivo))) return err(400, 'No encuentro el esquema subido.');
    const r = await correrSimple(python, ['-m', 'engine', 'outline', d.archivo], {cwd: root});
    if (r.code !== 0) return err(400, causaMotor(r.stdout));
    try {
      const j = JSON.parse(String(r.stdout).trim().split(/\r?\n/).pop());
      return {ok: true, titulo: j.title || '', nivel: NIVELES.includes(j.level) ? j.level : null, items: Array.isArray(j.items) ? j.items : []};
    } catch {
      return err(400, 'No entendí la respuesta del motor al leer el esquema.');
    }
  }

  /** Nombre del deck de una clase; `usados` evita repetir (y se actualiza). */
  function nombreDeckDe(it, usados) {
    const b = lib.safeName(it.module ? `${it.module} ${it.topic}` : `Clase ${it.class} ${it.topic}`);
    let deck = b;
    // un deck que ya existe con ese nombre es esa misma clase hecha antes: se reutiliza
    for (let k = 2; usados.has(deck) || fs.existsSync(est.coursePath(root, deck)) || fs.existsSync(est.temarioPath(root, deck)); k++) deck = `${b}_${k}`;
    usados.add(deck);
    return deck;
  }

  /** Curso desde clases ya revisadas por la profe: escribe course.json, lo valida y queda listo. */
  async function crearCursoDirecto(d) {
    if (!NIVELES.includes(d.nivel)) return err(400, 'Elige el nivel del curso.');
    let tem = null;
    if (d.temario !== undefined && d.temario !== null) {
      if (!est.nombreSeguro(d.temario)) return err(400, 'Nombre no válido.');
      if (eliminando.has(d.temario)) return enBorrado(d.temario);
      tem = leerT(d.temario);
      if (!tem) return err(404, 'No encuentro ese temario.');
    }
    let items;
    let nombre;
    try {
      items = limpiarClases(d.items);
      if (d.archivo && (typeof d.archivo !== 'string' || !RE_ENTRADA.guion.test(d.archivo) || !fs.existsSync(path.join(root, d.archivo)))) return err(400, 'No encuentro el esquema subido.');
      const base = d.archivo ? path.basename(d.archivo) : typeof d.titulo === 'string' && d.titulo.trim() ? d.titulo : 'Curso';
      nombre = libre(lib.safeName(base));
      const usados = new Set([nombre]);
      const idsTem = new Set(tem ? temarios.aClases(tem).map((c) => c.unit_id) : []);
      for (const it of items) {
        if (!tem || !idsTem.has(it.unit_id)) delete it.unit_id; // solo un curso de temario lleva unit_id (y de sus unidades)
        it.deck = nombreDeckDe(it, usados);
      }
    } catch (x) {
      return err(400, String(x.message || x));
    }
    const source = tem ? {kind: 'temario', temario: d.temario, synced: tem.updated} : d.archivo ? {file: d.archivo, kind: 'outline'} : null;
    const curso = {version: 1, name: nombre, source, meta: {level: d.nivel}, items};
    const file = est.coursePath(root, nombre);
    fs.writeFileSync(file, `${JSON.stringify(curso, null, 2)}\n`, 'utf8');
    const v = await correrSimple(python, ['-m', 'engine', 'validate-course', nombre], {cwd: root});
    if (v.code !== 0) {
      fs.rmSync(file, {force: true});
      return err(400, `El curso no pasó la validación:\n${causaMotor(v.stdout)}`);
    }
    est.guardarEstado(root, nombre, {tipo: 'curso', entrada: {archivo: d.archivo || null, nivel: d.nivel}, fase: 'listo', fondo: d.fondo !== false});
    files.organizarCurso(root, nombre); // las clases ya hechas entran en su módulo
    return {ok: true, nombre, trabajo: null, hecho: Promise.resolve()};
  }

  async function crearCurso(datos = {}) {
    const d = datos && typeof datos === 'object' ? datos : {};
    if (Array.isArray(d.items)) return crearCursoDirecto(d);
    const entrada = {nivel: d.nivel || null};
    let nombre;
    try {
      if (d.archivo) {
        if (!RE_ENTRADA.guion.test(d.archivo) || !fs.existsSync(path.join(root, d.archivo))) return err(400, 'No encuentro el esquema subido.');
        entrada.archivo = d.archivo;
        nombre = libre(lib.safeName(path.basename(d.archivo)));
      } else {
        entrada.texto = prompts.limpiarTexto(d.texto);
        nombre = lib.nombreDeTema(entrada.texto, usado);
      }
      promptInicial({tipo: 'curso', nombre, entrada});
    } catch (e) {
      return err(400, String(e.message || e).replace(/^./, (x) => x.toUpperCase()));
    }
    const q = {nombre, accion: 'crear', desde: 'interrumpido', extra: {tipo: 'curso', entrada}};
    const no = (await puerta(REQ_CLAUDE, q)) || sitio(q);
    if (no) return no;
    est.guardarEstado(root, nombre, {tipo: 'curso', entrada, fase: 'estructurando'});
    return arrancar(nombre);
  }

  async function clase(curso, n, {fondo = false} = {}) {
    if (!est.nombreSeguro(curso)) return err(400, 'Nombre no válido.');
    const c = files.leerCurso(root, curso);
    if (!c) return err(404, 'No encuentro ese curso.');
    const it = c.items.find((x) => String(x.class) === String(n));
    if (!it || !est.nombreSeguro(it.deck)) return err(404, 'No encuentro esa clase en el curso.');
    const nombre = it.deck;
    if (eliminando.has(curso) || eliminando.has(nombre)) return enBorrado(curso);
    if (existe(nombre) && est.leerEstado(root, nombre).fase !== 'nueva') return {ok: true, nombre, trabajo: null, hecho: Promise.resolve()};
    const extra = {tipo: 'clase', entrada: {curso, clase: it.class}};
    const q = {nombre, accion: 'crear', desde: 'interrumpido', extra};
    // tras cualquier await se vuelve a mirar si el curso sigue ahí: nada se escribe después de eliminar
    const valido = () => {
      if (eliminando.has(curso) || eliminando.has(nombre)) return enBorrado(curso);
      const c2 = files.leerCurso(root, curso);
      return c2 && c2.items.some((x) => x.deck === nombre) ? null : err(404, 'No encuentro esa clase en el curso.');
    };
    const no = fondo ? (await chequear(REQ_CLAUDE)) || ocupado() : await puerta(REQ_CLAUDE, q, {valido});
    const invalido = valido();
    if (invalido) return invalido;
    if (no) return no;
    const enCola = fondo ? null : sitio(q);
    if (enCola) return enCola;
    est.guardarEstado(root, nombre, {...extra, fase: 'nueva'});
    return arrancar(nombre);
  }

  // ----- acciones sobre un deck o curso existente -----
  async function ejecutar(nombre, e, accion, datos, {reintento = false} = {}) {
    if (e.tipo === 'temario') return ejecutarTemario(nombre, accion, datos, e.fase);
    const desde = e.fase;
    const esCurso = e.tipo === 'curso';
    const guardarUA = (extra = {}) => est.guardarEstado(root, nombre, {ultimaAccion: {accion, datos: {...datos, desde}}, error: null, accion: null, ...extra});

    const enCola = {nombre, accion, datos, desde, reintento: true}; // los cambios ya quedaron apuntados
    // reexportar (listo → exportando → listo): el mismo paso del motor que aprobar desde revisión
    if ((accion === 'aprobar' && desde === 'revision') || (accion === 'reexportar' && !esCurso)) {
      const no = (await puerta(REQ_MOTOR, enCola)) || sitio(enCola);
      if (no) return no;
      guardarUA({fase: 'exportando'});
      const faseError = accion === 'reexportar' ? 'listo' : 'error';
      return lanzar(nombre, 'exportar', (job, c) => pasoMotor(job, c, nombre, 'export', {faseOk: 'listo', desde, faseError}));
    }
    if (accion === 'preview') {
      const no = (await puerta(REQ_MOTOR, enCola)) || sitio(enCola);
      if (no) return no;
      guardarUA({fase: 'planificando'});
      return lanzar(nombre, 'preview', (job, c) => pasoMotor(job, c, nombre, 'preview', {faseOk: 'revision', desde}));
    }

    // el resto usa Claude
    let prompt;
    let espera;
    let faseOk;
    let validar = null;
    try {
      if (accion === 'aprobar' && esCurso) {
        prompt = prompts.promptAprobarCurso({nombre});
        espera = 'resumen';
        faseOk = 'listo';
        validar = () => (files.leerCurso(root, nombre) ? null : 'el curso (no existe decks/' + nombre + '.course.json)');
      } else if (accion === 'aprobar') {
        prompt = prompts.promptAprobarEstructura();
        espera = 'resumen';
        faseOk = 'revision';
      } else if (accion === 'cambios') {
        const texto = prompts.limpiarTexto(datos.texto, 1500);
        const deEstructura = desde === 'estructura';
        prompt = e.sessionId
          ? prompts.promptCambios({texto, fase: desde})
          : prompts.promptCambiosSinSesion({nombre, texto, fase: desde, resumen: e.resumen});
        espera = deEstructura ? 'estructura' : 'resumen';
        faseOk = deEstructura ? 'estructura' : 'revision';
        if (!reintento) est.guardarEstado(root, nombre, {cambios: [...est.leerEstado(root, nombre).cambios, {texto, en: new Date().toISOString()}]});
      } else return err(400, 'Acción no válida.');
    } catch (x) {
      return err(400, String(x.message || x).replace(/^./, (y) => y.toUpperCase()));
    }
    if (espera === 'resumen' && !esCurso) validar = () => (hayPreview(nombre) ? null : 'el preview');
    const no = (await puerta(REQ_CLAUDE, enCola)) || sitio(enCola);
    if (no) return no;
    const fase = esCurso ? 'estructurando' : FASE_TRABAJO[espera];
    const sesion = e.sessionId ? {resume: e.sessionId} : {sessionId: uuid()};
    guardarUA({fase, ...(sesion.sessionId ? {sessionId: sesion.sessionId} : {})});
    return lanzar(nombre, accion, async (job, c) => {
      c.estado({trabajo: job.id});
      await pasoClaude(job, c, nombre, {...sesion, prompt, espera, faseOk, desde, validar});
    });
  }

  async function accionComun(nombre, accion, datos = {}, {curso}) {
    if (!est.nombreSeguro(nombre)) return err(400, 'Nombre no válido.');
    if (eliminando.has(nombre)) return enBorrado(nombre);
    if (!est.ACCIONES.includes(accion)) return err(400, 'Acción no válida.');
    if (!existe(nombre)) return err(404, curso ? 'No encuentro ese curso.' : 'No encuentro esa presentación.');
    const e = est.leerEstado(root, nombre);
    if ((e.tipo === 'curso') !== Boolean(curso)) return err(404, 'No encuentro eso.');
    const d = datos && typeof datos === 'object' ? datos : {};
    // reexportar es solo para clases: ni cursos ni temarios
    if (accion === 'reexportar' && (e.tipo === 'curso' || e.tipo === 'temario')) return err(400, 'Acción no válida.');

    if (accion === 'cancelar') {
      if (!est.transicionValida(e, 'cancelar')) return err(409, 'No hay nada que cancelar.');
      if (e.fase === 'en_cola') {
        const q = e.cola || {};
        est.guardarEstado(root, nombre, {fase: q.accion === 'crear' || !q.desde ? 'interrumpido' : q.desde, cola: null, mensaje: 'Cancelado.'});
        return {ok: true, nombre, trabajo: null, hecho: Promise.resolve()};
      }
      const job = gestor.activoDe(null, nombre);
      if (job) job.cancelar();
      else {
        const ua = e.ultimaAccion;
        est.guardarEstado(root, nombre, {fase: ua && ua.accion !== 'crear' && ua.datos.desde ? ua.datos.desde : 'interrumpido', trabajo: null, mensaje: 'Cancelado.'});
      }
      return {ok: true, nombre, trabajo: null, hecho: Promise.resolve()};
    }
    if (accion === 'reintentar') {
      if (!est.transicionValida(e, 'reintentar')) return err(409, 'Esa acción no se puede hacer ahora.');
      const ua = e.ultimaAccion;
      if (!ua || ua.accion === 'crear') {
        const q = {nombre, accion: 'crear', desde: e.fase};
        const no = (await puerta(REQ_CLAUDE, q)) || sitio(q);
        if (no) return no;
        try {
          return arrancar(nombre);
        } catch (x) {
          return err(400, String(x.message || x));
        }
      }
      const previo = {...e, fase: ua.datos.desde};
      return ejecutar(nombre, previo, ua.accion, ua.datos, {reintento: true});
    }
    if (!est.transicionValida(e, accion, {hayPreview: curso ? true : hayPreview(nombre)})) return err(409, 'Esa acción no se puede hacer ahora.');
    return ejecutar(nombre, e, accion, d);
  }

  /** Lanza lo más antiguo en cola si el servidor está libre. Devuelve el resultado o null. */
  async function procesarCola() {
    if (gestor.activoPesado()) return null;
    const nombres = [...est.listar(root).filter((d) => d.fase === 'en_cola').map((d) => d.nombre), ...est.nombresTemario(root)];
    const enCola = nombres.map((n) => ({nombre: n, e: est.leerEstado(root, n)}))
      .filter((x) => x.e.fase === 'en_cola')
      .filter((x) => x.e.cola && !eliminando.has(x.nombre))
      .sort((a, b) => a.e.cola.en - b.e.cola.en);
    if (!enCola.length) return null;
    const {nombre, e} = enCola[0];
    const q = e.cola;
    let r;
    try {
      if (q.accion === 'crear') {
        est.guardarEstado(root, nombre, {cola: null});
        r = arrancar(nombre);
      } else {
        const {reintento, ...datos} = q.datos || {};
        est.guardarEstado(root, nombre, {fase: q.desde, cola: null});
        r = await ejecutar(nombre, est.leerEstado(root, nombre), q.accion, datos, {reintento: Boolean(reintento)});
      }
    } catch (x) {
      r = err(400, String((x && x.message) || x));
    }
    if (r && !r.ok) {
      if (r.status === 409 && !r.faltantes && gestor.activoPesado()) return r; // se volvió a encolar
      est.guardarEstado(root, nombre, {fase: 'error', cola: null, error: r.error || 'No se pudo empezar.', trabajo: null});
    }
    return r;
  }

  /** Cursos con `fondo`: prepara la siguiente clase si hay menos de `adelanto` esperando a la profe. */
  async function adelantar({adelanto = 2} = {}) {
    if (gestor.activoPesado()) return null;
    const ESPERAN = ['estructura', 'revision', 'necesita_accion', 'error', 'interrumpido', 'estructurando', 'planificando', 'exportando', 'en_cola'];
    const cursos = est.listar(root).filter((d) => d.tipo === 'curso' && d.fase === 'listo')
      .filter((d) => !eliminando.has(d.nombre) && est.leerEstado(root, d.nombre).fondo)
      .sort((a, b) => String(a.actualizado).localeCompare(String(b.actualizado)));
    for (const c of cursos) {
      const clases = files.clasesDe(root, c.nombre);
      if (clases.filter((x) => ESPERAN.includes(x.fase)).length >= adelanto) continue;
      const sig = clases.find((x) => x.fase === 'nueva');
      if (!sig) continue;
      return clase(c.nombre, sig.clase, {fondo: true});
    }
    return null;
  }

  /** Enciende o apaga el segundo plano de un curso. */
  function fondoCurso(curso, activo) {
    if (eliminando.has(curso)) return enBorrado(curso);
    if (!est.nombreSeguro(curso) || !files.leerCurso(root, curso)) return err(404, 'No encuentro ese curso.');
    est.guardarEstado(root, curso, {fondo: Boolean(activo)});
    return {ok: true, nombre: curso, trabajo: null, hecho: Promise.resolve()};
  }

  // ----- estilos: «Aplicar a todo <nivel>» -----
  /**
   * Vuelve a exportar lo exportado del nivel: temarios (Word y PDF) y clases en `listo` sin plantilla.
   * El primero arranca si el servidor está libre; el resto entra en la cola. Lo ocupado se salta.
   * {ok, encolados, saltados, hecho} (hecho: acaba cuando acaba lo que arrancó ya).
   */
  const aplicando = new Set(); // niveles con un «Aplicar» a medias: un segundo a la vez podría encolar lo que ya arrancó
  async function aplicarEstilos(nivel) {
    if (!estilos.LEVELS.includes(nivel)) return err(400, 'Nivel no válido: usa A1, A2, B1, B2, C1 o C2.');
    if (aplicando.has(nivel)) return err(409, 'Ya estoy poniendo ese nivel en la cola; espera un momento.');
    aplicando.add(nivel);
    try {
      return await aplicarNivel(nivel);
    } finally {
      aplicando.delete(nivel);
    }
  }
  async function aplicarNivel(nivel) {
    const m = estilos.material(root, {activo: (n) => Boolean(gestor.activoDe(null, n))})[nivel];
    let encolados = 0;
    let saltados = 0;
    const hechos = [];
    const pasos = [...m.temarios.map((t) => ({...t, fn: () => exportarTemario(t.nombre, 'pdf')})),
      ...m.clases.map((c) => ({...c, fn: () => accionComun(c.nombre, 'reexportar', {}, {curso: false})}))];
    for (const p of pasos) {
      if (!p.libre || eliminando.has(p.nombre)) {
        saltados++;
        continue;
      }
      let r;
      try {
        r = await p.fn();
      } catch (x) {
        r = err(400, String((x && x.message) || x));
      }
      if (r && r.ok) {
        encolados++;
        if (r.hecho) hechos.push(r.hecho);
      } else {
        if (r && r.faltantes && !encolados) return r; // falta algo en el PC (Python, el motor…): nada arrancará
        saltados++;
      }
    }
    return {ok: true, nombre: nivel, encolados, saltados, hecho: Promise.all(hechos)};
  }

  // ----- eliminar (a la papelera de Windows) -----
  const tituloDe = (n) => {
    const x = est.listar(root).find((d) => d.nombre === n);
    return (x && x.titulo) || n.replace(/_/g, ' ');
  };
  /** Primer nombre con trabajo en marcha o en cola, o null. */
  const enMarcha = (nombres) => nombres.find((n) => {
    if (gestor.activoDe(null, n)) return true;
    const f = est.leerEstado(root, n).fase;
    return est.EN_CURSO.includes(f) || f === 'en_cola';
  }) || null;
  const esperar = (n) => err(409, `Espera a que acabe «${tituloDe(n)}» o cancélalo antes de eliminar.`);

  async function eliminarDeck(n) {
    if (!est.nombreSeguro(n)) return err(400, 'Nombre no válido.');
    if (!existe(n) || fs.existsSync(est.coursePath(root, n))) return err(404, 'No encuentro esa presentación.');
    if (eliminando.has(n)) return enBorrado(n);
    const ocupada = enMarcha([n]);
    if (ocupada) return esperar(ocupada);
    eliminando.add(n);
    try {
      const r = await papelera.mover(eliminar.rutasDeck(root, n));
      return r.ok ? {ok: true, nombre: n} : err(409, r.error);
    } finally {
      eliminando.delete(n);
    }
  }

  async function eliminarCurso(c, modo) {
    if (!est.nombreSeguro(c)) return err(400, 'Nombre no válido.');
    if (!files.leerCurso(root, c)) return err(404, 'No encuentro ese curso.');
    if (modo !== 'solo' && modo !== 'todo') return err(400, 'Elige qué eliminar.');
    const decks = eliminar.decksDeCurso(root, c);
    const nombres = [c, ...decks];
    if (nombres.some((x) => eliminando.has(x))) return enBorrado(c);
    const ocupada = enMarcha(nombres);
    if (ocupada) return esperar(ocupada);
    nombres.forEach((x) => eliminando.add(x)); // antes de cualquier await
    try {
      const fondoAntes = est.leerEstado(root, c).fondo;
      est.guardarEstado(root, c, {fondo: false}); // que el segundo plano no arranque nada mientras se mueve
      const fallo = (msg) => {
        if (fondoAntes && fs.existsSync(est.coursePath(root, c))) est.guardarEstado(root, c, {fondo: true});
        return err(409, msg);
      };
      if (modo === 'solo') {
        const r = await eliminar.soltarClases(root, c, papelera);
        return r.ok ? {ok: true, nombre: c} : fallo(r.error);
      }
      const d = path.join(root, 'decks');
      const rutas = [
        ...decks.flatMap((n) => eliminar.rutasDeck(root, n)),
        path.join(root, 'media', 'output', c),
        est.coursePath(root, c),
        path.join(d, `${c}.estado.json`),
        path.join(d, `${c}.log`),
      ].filter((r, k, a) => fs.existsSync(r) && a.indexOf(r) === k);
      const r = await papelera.mover(rutas);
      return r.ok ? {ok: true, nombre: c} : fallo(r.error);
    } finally {
      nombres.forEach((x) => eliminando.delete(x));
    }
  }

  // ----- temarios (decks/<T>.temario.json) -----
  const tPrev = (t) => path.join(root, 'decks', `${t}.temario.prev.json`);
  const tRev = (t) => path.join(root, 'decks', `${t}.revision.json`);
  const tRevAnterior = (t) => path.join(root, 'decks', `${t}.revision.anterior.json`);
  const tCambio = (t) => path.join(root, 'decks', `${t}.cambio.json`);
  const tPrevInfo = (t) => path.join(root, 'decks', `${t}.prev.info.json`);
  const tIgn = (t) => path.join(root, 'decks', `${t}.ignoradas.json`);
  const rutaLista = (nivel) => path.join(root, 'assets', 'mcer', `${nivel}.md`);
  const ORIGENES = {revision: tRev, cambio: tCambio};
  const SIN_CAMBIOS = 'Ya no se puede aplicar: la propuesta no trae cambios.';
  const SIN_CAMBIOS_AUTO = 'Sin cambios propuestos: añade el punto al temario o ignórala.';
  const pendienteS = (s) => s && typeof s === 'object' && (s.estado === 'pendiente' || s.estado === undefined);
  const leerJsonDe = (f) => {
    try {
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      return j && typeof j === 'object' && !Array.isArray(j) ? j : null;
    } catch {
      return null;
    }
  };
  const escribirJson = (f, j) => fs.writeFileSync(f, `${JSON.stringify(j, null, 2)}\n`, 'utf8');
  const leerT = (t) => (est.nombreSeguro(t) ? leerJsonDe(est.temarioPath(root, t)) : null);
  const reservados = new Set(); // nombres de temario elegidos que aún no tienen archivo ni estado
  const libreT = (base) => {
    let n = base;
    for (let i = 2; reservados.has(n) || usado(n); i++) n = `${base}_${i}`;
    return n;
  };
  const trabajandoEn = (t) => {
    const f = est.leerEstado(root, t).fase;
    return est.EN_CURSO.includes(f) || f === 'en_cola' || Boolean(gestor.activoDe(null, t));
  };
  const enEsperaT = () => err(409, 'Espera a que acabe el trabajo con este temario.');
  const claudeEnT = () => err(409, 'Claude está trabajando en este temario; espera a que acabe.');
  const guardando = new Set(); // temarios que se están guardando (escribir + validar): nada más los toca
  const FASES_CLAUDE_T = ['generando', 'cambiando', 'revisando'];
  /** 409 si algo trabaja con el temario (con el texto de Claude si es Claude); null si está libre. */
  const ocupadoT = (t) => {
    if (FASES_CLAUDE_T.includes(est.leerEstado(root, t).fase)) return claudeEnT();
    return trabajandoEn(t) || guardando.has(t) ? enEsperaT() : null;
  };
  /** La marca de "cambio de Claude a medias" se quita: lo que hay en el archivo ya es lo bueno. */
  const cambioTerminado = (t) => {
    if (est.leerEstado(root, t).cambioEnCurso) est.guardarEstado(root, t, {cambioEnCurso: false});
  };

  /** Comprobaciones antes de lanzar algo sobre un temario que ya existe. */
  function puedeT(t) {
    if (!est.nombreSeguro(t)) return err(400, 'Nombre no válido.');
    if (eliminando.has(t)) return enBorrado(t);
    if (!fs.existsSync(est.temarioPath(root, t))) return err(404, 'No encuentro ese temario.');
    return ocupadoT(t);
  }

  async function validarT(t) {
    const v = await correrSimple(python, ['-m', 'engine', 'validate-temario', t], {cwd: root});
    return v.code === 0 ? null : causaMotor(v.stdout);
  }

  /** Lo que pidió la profe al generar, limpio. undefined si no hay nada. */
  function limpiarBrief(b) {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return undefined;
    const txt = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const ent = (v, max) => (Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= max ? Number(v) : null);
    const out = {};
    if (txt(b.texto, 3000)) out.texto = txt(b.texto, 3000);
    if (ent(b.modulos, 20)) out.modulos = ent(b.modulos, 20);
    if (ent(b.unidades, temarios.MAX_UNIDADES)) out.unidades = ent(b.unidades, temarios.MAX_UNIDADES);
    if (txt(b.publico, 200)) out.publico = txt(b.publico, 200);
    const obligados = (Array.isArray(b.obligados) ? b.obligados : []).map((o) => txt(o, 200)).filter(Boolean).slice(0, 40);
    if (obligados.length) out.obligados = obligados;
    return Object.keys(out).length ? out : undefined;
  }

  /** Lista de revisión del nivel: {ok, puntos} o 400 (falta o no se puede leer). */
  function cargarLista(nivel) {
    if (!NIVELES.includes(nivel)) return err(400, 'El temario no tiene un nivel válido (A1–C2).');
    const falta = err(400, `Falta la lista de revisión del nivel ${nivel} (assets/mcer/${nivel}.md).`);
    let texto;
    try {
      texto = fs.readFileSync(rutaLista(nivel), 'utf8');
    } catch {
      return falta;
    }
    const l = temarios.leerLista(texto, nivel);
    return l.ok ? l : err(400, l.error);
  }

  /** Lista del nivel (obligatoria) más los puntos y palabras clave de las listas de los otros niveles que se puedan leer. */
  function cargarListas(nivel) {
    const l = cargarLista(nivel);
    if (!l.ok) return l;
    const puntos = new Map(l.puntos);
    const senales = new Map(l.senales);
    for (const n of NIVELES) {
      if (n === nivel) continue;
      try {
        const o = temarios.leerLista(fs.readFileSync(rutaLista(n), 'utf8'), n);
        if (o.ok) {
          for (const [k, v] of o.puntos) puntos.set(k, v);
          for (const [k, v] of o.senales) senales.set(k, v);
        }
      } catch {
        /* sin lista de ese nivel */
      }
    }
    return {ok: true, puntos, senales};
  }

  /** Lo que la profe ignoró de revisiones anteriores (array; vacío si no hay o no se lee). */
  function leerIgnoradas(t) {
    try {
      const j = JSON.parse(fs.readFileSync(tIgn(t), 'utf8'));
      return Array.isArray(j) ? j.filter((i) => i && typeof i === 'object' && !Array.isArray(i)) : [];
    } catch {
      return [];
    }
  }

  /** Otros temarios del mismo nivel (versiones hermanas). */
  const hermanasDe = (t, nivel) => est.nombresTemario(root).filter((n) => n !== t && (leerT(n) || {}).level === nivel);

  /** Quita de la revisión recién escrita lo que no tiene criterio, prueba o ya se ignoró, fija los errores
   *  calculados (`cob`, de `cobertura`) y reescribe el archivo una sola vez. */
  function filtrarRevisionEscrita(t, puntos, cob, c) {
    const tem = leerT(t);
    const r = leerJsonDe(tRev(t));
    if (!tem || !r || !Array.isArray(r.sugerencias)) return;
    const objetos = r.sugerencias.filter((s) => s && typeof s === 'object' && !Array.isArray(s));
    const ignoradas = leerIgnoradas(t);
    const f = temarios.filtrarRevision(tem, {...r, sugerencias: objetos}, puntos, ignoradas, tem.level);
    const e = temarios.fijarErrores(tem, f.rev, cob, ignoradas);
    const n = f.descartadas + e.descartadas + (r.sugerencias.length - objetos.length);
    escribirJson(tRev(t), e.rev);
    if (n === 1) c.log('Descarté 1 propuesta (sin criterio, sin prueba, ya cubierta o ya ignorada).');
    else if (n > 1) c.log(`Descarté ${n} propuestas (sin criterio, sin prueba, ya cubiertas o ya ignoradas).`);
  }

  /** La revisión que acaba de escribir Claude: existe, es nueva, es JSON y es de esta versión del temario. */
  function revisionValida(t, desde) {
    let st;
    try {
      st = fs.statSync(tRev(t));
    } catch {
      return `la revisión (no está decks/${t}.revision.json)`;
    }
    if (st.mtimeMs < desde - 2000) return 'la revisión (no escribió una nueva)';
    const r = leerJsonDe(tRev(t));
    if (!r || !Array.isArray(r.sugerencias)) return 'la revisión (el archivo no es válido)';
    const tem = leerT(t);
    if (!tem || r.temario_updated !== tem.updated) return 'la revisión (no es de la versión actual del temario)';
    return null;
  }

  /** Las propuestas que acaba de escribir Claude: archivo nuevo, ids c1…, de esta versión y al menos una aplicable. */
  function cambioValido(t, desde) {
    let st;
    try {
      st = fs.statSync(tCambio(t));
    } catch {
      return `el cambio (no está decks/${t}.cambio.json)`;
    }
    if (st.mtimeMs < desde - 2000) return 'el cambio (no escribió uno nuevo)';
    const r = leerJsonDe(tCambio(t));
    const sug = r && Array.isArray(r.sugerencias) ? r.sugerencias : [];
    const ids = sug.map((s) => (s && typeof s === 'object' ? s.id : null));
    const idsOk = ids.every((id) => typeof id === 'string' && /^c\d+$/.test(id)) && new Set(ids).size === ids.length;
    if (!sug.length || !idsOk) return 'el cambio (el archivo no es válido)';
    const tem = leerT(t);
    if (!tem || r.temario_updated !== tem.updated) return 'el cambio (no es de la versión actual del temario)';
    const alguna = sug.some((s) => Array.isArray(s.cambios) && s.cambios.length > 0 && temarios.aplicarTodas(tem, s.cambios).ok);
    return alguna ? null : 'el cambio (ninguna propuesta se puede aplicar)';
  }

  /** Lanza (o deja en cola) generar | cambio | revisar | exportar. Los datos ya vienen validados. */
  async function ejecutarTemario(t, accion, datos = {}, desde = 'listo') {
    const d = datos && typeof datos === 'object' ? datos : {};
    const file = est.temarioPath(root, t);
    const extra = {tipo: 'temario', ...(accion === 'generar' ? {entrada: {nivel: d.nivel}, base: d.base || []} : {})};
    const q = {nombre: t, accion, datos: d, desde, extra};
    const valido = () => {
      if (eliminando.has(t)) return enBorrado(t);
      return accion !== 'generar' && !fs.existsSync(file) ? err(404, 'No encuentro ese temario.') : null;
    };
    const ua = {ultimaAccion: {accion, datos: {...d, desde}}, error: null, accion: null, mensaje: ''};

    if (accion === 'exportar') {
      const no = (await puerta(REQ_MOTOR, q, {valido})) || valido() || sitio(q);
      if (no) return no;
      est.guardarEstado(root, t, {...extra, ...ua, fase: desde === 'error' ? 'listo' : desde});
      const pdf = d.formato === 'pdf';
      return lanzar(t, 'exportar', async (job, c) => {
        c.estado({trabajo: job.id});
        c.log('== engine export-temario ==');
        c.progreso(pdf ? 'Haciendo el Word y el PDF…' : 'Haciendo el Word…');
        const r = await correrComando(job, python, ['-m', 'engine', 'export-temario', t, ...(pdf ? ['--pdf'] : [])], {
          cwd: root, shell: false, timeoutMs: 10 * MIN,
          onLine: (l) => String(l).trim() && c.log(String(l).trim().slice(0, 300)),
        });
        if (job.cancelado) return c.estado({fase: 'listo', trabajo: null, mensaje: 'Cancelado.'});
        if (r.code === 0) return c.estado({fase: 'listo', error: null, trabajo: null});
        const causa = (r.cola || []).filter((l) => String(l).trim()).slice(-12).join('\n');
        return c.estado({fase: 'error', error: causa || 'El motor falló sin decir por qué.', trabajo: null});
      });
    }

    let prompt;
    let fase;
    let validar;
    let puntos = null; // revisar: puntos de la lista del nivel, para filtrar lo que escriba Claude
    let cob = null; // revisar: errores calculados por la web (cobertura) antes de llamar a Claude
    try {
      if (accion === 'generar') {
        const l = cargarLista(d.nivel);
        if (!l.ok) return l;
        // un base que se eliminó mientras esperaba en cola ya no cuenta
        const base = (Array.isArray(d.base) ? d.base : []).filter((b) => leerT(b));
        extra.base = base;
        prompt = prompts.promptGenerarTemario({nombre: t, nivel: d.nivel, variante: d.variante || undefined, base, brief: d.brief || undefined,
          lista: `assets/mcer/${d.nivel}.md`, hermanas: hermanasDe(t, d.nivel)});
        fase = 'generando';
        validar = async () => {
          const tem = leerT(t);
          if (!tem) return `el temario (no está decks/${t}.temario.json)`;
          const m = await validarT(t);
          if (m) return `un temario válido:\n${m}`;
          return tem.level === d.nivel ? null : `el temario (no es de nivel ${d.nivel})`;
        };
      } else if (accion === 'cambio') {
        prompt = prompts.promptCambioTemario({nombre: t, texto: d.texto});
        fase = 'cambiando';
      } else if (accion === 'revisar') {
        const tem = leerT(t);
        const l = cargarListas(tem && tem.level);
        if (!l.ok) return l;
        puntos = l.puntos;
        // lo ignorado no se pide a Claude ni vuelve como error
        cob = temarios.quitarIgnoradas(tem, temarios.cobertura(tem, l.senales, l.puntos, tem.level), leerIgnoradas(t));
        const errores = [...cob.faltas.map((f) => ({criterio: f.criterio, tipo: 'falta', texto: f.texto})),
          ...cob.otroNivel.map((o) => ({criterio: o.criterio, tipo: 'otro_nivel', texto: o.texto}))];
        const base = (tem && Array.isArray(tem.base) ? tem.base : []).filter((b) => leerT(b));
        const ignoradas = leerIgnoradas(t).filter((i) => temarios.ignoradaVigente(tem, i));
        prompt = prompts.promptRevisarTemario({nombre: t, base, lista: `assets/mcer/${tem.level}.md`, ignoradas, hermanas: hermanasDe(t, tem.level), errores});
        fase = 'revisando';
      } else return err(400, 'Acción no válida.');
    } catch (x) {
      return err(400, String(x.message || x).replace(/^./, (y) => y.toUpperCase()));
    }
    const no = (await puerta(REQ_CLAUDE, q, {valido})) || valido() || sitio(q);
    if (no) return no;
    est.guardarEstado(root, t, {...extra, ...ua, fase, nuevo: false});
    // revisar y cambio no pueden tocar el temario: se guarda tal cual para comprobarlo al acabar
    const soloLee = accion === 'revisar' || accion === 'cambio';
    const antesTemario = soloLee ? fs.readFileSync(file) : null;
    // cambio y revisar: las propuestas anteriores siguen si este sale mal (null = no había)
    const propuestas = soloLee ? (accion === 'cambio' ? tCambio(t) : tRev(t)) : null;
    let propuestasAntes = null;
    if (propuestas) {
      try {
        propuestasAntes = fs.readFileSync(propuestas);
      } catch {
        /* no había */
      }
    }
    // salió mal: lo que escribió Claude no se queda (generar: era suyo; cambio y revisar: vuelven las propuestas de antes). Idempotente.
    const deshacerClaude = () => {
      if (accion === 'generar') fs.rmSync(file, {force: true});
      if (propuestas) {
        if (propuestasAntes) fs.writeFileSync(propuestas, propuestasAntes);
        else fs.rmSync(propuestas, {force: true});
      }
    };
    return lanzar(t, accion, async (job, c) => {
      c.estado({trabajo: job.id});
      if (accion === 'revisar') {
        validar = () => {
          const m = revisionValida(t, job.inicio);
          if (!m) filtrarRevisionEscrita(t, puntos, cob, c);
          return m;
        };
      }
      if (accion === 'cambio') validar = () => cambioValido(t, job.inicio);
      let ok = false;
      try {
        await pasoClaude(job, c, t, {
          sessionId: uuid(), prompt, espera: 'resumen', faseOk: 'listo', desde: accion === 'generar' ? 'interrumpido' : desde, validar,
          alFallar: deshacerClaude, accionEsError: true, sinBloque: {revisar: 'la revisión', cambio: 'el cambio'}[accion] || 'el temario',
          // .prev ya está siempre protegido; cada trabajo solo escribe lo suyo (revisar y cambio, nunca el temario)
          protegidas: {revisar: ['decks/*.cambio.json', 'decks/*.temario.json'], cambio: ['decks/*.revision.json', 'decks/*.temario.json']}[accion] || ['decks/*.revision.json', 'decks/*.cambio.json'],
        });
        if (antesTemario) {
          let ahora = null;
          try {
            ahora = fs.readFileSync(file);
          } catch {
            /* lo borró: se vuelve a escribir */
          }
          if (!ahora || !ahora.equals(antesTemario)) {
            fs.writeFileSync(file, antesTemario);
            const al = accion === 'cambio' ? 'al preparar el cambio' : 'al revisarlo';
            if (!job.cancelado) c.estado({fase: 'error', error: `Claude cambió el temario ${al}; lo he dejado como estaba.`, trabajo: null});
          }
        }
        ok = !job.cancelado && est.leerEstado(root, t).fase === 'listo';
      } finally {
        if (!ok) deshacerClaude(); // también si algo lanzó: antes de que lanzar() escriba el error
      }
      if (ok && accion === 'revisar') {
        // la revisión de antes de este trabajo queda como anterior (una sola copia); solo si esta salió bien
        if (propuestasAntes) fs.writeFileSync(tRevAnterior(t), propuestasAntes);
      }
      if (ok) c.estado({nuevo: true}); // pendiente hasta que la profe lo abra
    });
  }

  /** Temario nuevo con Claude: {nivel, variante?, base?: string[], brief?}. */
  async function generarTemario(datos = {}) {
    const d = datos && typeof datos === 'object' ? datos : {};
    if (!NIVELES.includes(d.nivel)) return err(400, 'Elige el nivel del temario.');
    const variante = typeof d.variante === 'string' ? d.variante.replace(/\s+/g, ' ').trim() : '';
    if (variante.length > 40) return err(400, 'La variante es demasiado larga (como mucho 40 letras).');
    const base = d.base === undefined || d.base === null ? [] : d.base;
    if (!Array.isArray(base) || base.length > NIVELES.length) return err(400, 'Los temarios de base no son válidos.');
    const niveles = new Set();
    for (const b of base) {
      if (!est.nombreSeguro(b)) return err(400, 'Nombre no válido.');
      if (eliminando.has(b)) return enBorrado(b);
      const tb = leerT(b);
      if (!tb) return err(400, `No encuentro el temario «${b.replace(/_/g, ' ')}».`);
      const nb = NIVELES.indexOf(tb.level);
      if (nb < 0 || nb >= NIVELES.indexOf(d.nivel)) return err(400, `«${b.replace(/_/g, ' ')}» no es de un nivel inferior a ${d.nivel}.`);
      if (niveles.has(tb.level)) return err(400, `Elige un solo temario de base de nivel ${tb.level}.`);
      niveles.add(tb.level);
    }
    let nombre;
    try {
      nombre = libreT(lib.safeName(`Temario_Ingles_${d.nivel}${variante ? `_${variante}` : ''}`));
    } catch (x) {
      return err(400, String(x.message || x));
    }
    const datosG = {nivel: d.nivel, variante: variante || null, base, brief: limpiarBrief(d.brief) || null};
    reservados.add(nombre); // mientras se miran los requisitos, otro "Generar" no coge el mismo nombre
    try {
      return await ejecutarTemario(nombre, 'generar', datosG, 'interrumpido');
    } finally {
      reservados.delete(nombre);
    }
  }

  async function cambioTemario(t, texto) {
    const no = puedeT(t);
    if (no) return no;
    let limpio;
    try {
      limpio = prompts.limpiarTexto(texto, 1500);
    } catch (x) {
      return err(400, 'Escribe qué quieres cambiar.');
    }
    return ejecutarTemario(t, 'cambio', {texto: limpio}, est.leerEstado(root, t).fase);
  }

  async function revisarTemario(t) {
    const no = puedeT(t);
    return no || ejecutarTemario(t, 'revisar', {}, est.leerEstado(root, t).fase);
  }

  async function exportarTemario(t, formato) {
    if (!est.nombreSeguro(t)) return err(400, 'Nombre no válido.');
    if (formato !== 'docx' && formato !== 'pdf') return err(400, 'Elige Word o PDF.');
    const no = puedeT(t);
    return no || ejecutarTemario(t, 'exportar', {formato}, est.leerEstado(root, t).fase);
  }

  /** Vuelve a la versión de antes del último cambio aplicado; sus propuestas (y las que ese cambio dejó
   *  `no_aplicable`) vuelven a `pendiente`. */
  function deshacerTemario(t) {
    if (!est.nombreSeguro(t)) return err(400, 'Nombre no válido.');
    if (eliminando.has(t)) return enBorrado(t);
    const ocupado = ocupadoT(t);
    if (ocupado) return ocupado;
    if (!fs.existsSync(tPrev(t))) return err(404, 'No hay ningún cambio que deshacer.');
    const info = leerJsonDe(tPrevInfo(t)); // null si es un .prev antiguo: solo se restaura el temario
    const ahora = leerT(t);
    try {
      fs.renameSync(tPrev(t), est.temarioPath(root, t));
    } catch {
      return err(409, 'No pude deshacer el cambio. Repite en un momento.');
    }
    fs.rmSync(tPrevInfo(t), {force: true});
    cambioTerminado(t);
    const f = info && ORIGENES[info.origen];
    const ids = info && Array.isArray(info.ids) ? info.ids : [];
    const noIds = info && Array.isArray(info.noAplicables) ? info.noAplicables : [];
    const r = f ? leerJsonDe(f(t)) : null;
    if (r && Array.isArray(r.sugerencias)) {
      for (const s of r.sugerencias) {
        if (!s || typeof s !== 'object') continue;
        if ((ids.includes(s.id) && s.estado === 'aplicada') || (noIds.includes(s.id) && s.estado === 'no_aplicable')) s.estado = 'pendiente';
      }
      // si estaba al día con lo deshecho, vuelve a estarlo con lo restaurado
      const vuelto = leerT(t);
      if (ahora && vuelto && r.temario_updated === ahora.updated) r.temario_updated = vuelto.updated;
      escribirJson(f(t), r);
    }
    return {ok: true, nombre: t};
  }

  /** Guarda lo editado por la profe: normaliza, nunca reutiliza ids, `updated` = ahora y valida. */
  async function guardarTemario(t, nuevo) {
    return guardarConCerrojo(t, nuevo, null);
  }

  /** `deshacer`: {origen, ids, noAplicables?} = punto de deshacer de lo aplicado (y de lo que dejó `no_aplicable`);
   *  null = guardado a mano (borra el punto). */
  async function guardarConCerrojo(t, nuevo, deshacer) {
    if (!est.nombreSeguro(t)) return err(400, 'Nombre no válido.');
    if (eliminando.has(t)) return enBorrado(t);
    const actual = leerT(t);
    if (!actual) return err(404, 'No encuentro ese temario.');
    if (est.EN_CURSO.includes(est.leerEstado(root, t).fase)) return claudeEnT();
    if (guardando.has(t)) return enEsperaT();
    if (!nuevo || typeof nuevo !== 'object' || Array.isArray(nuevo)) return err(400, 'El temario no es válido.');
    // el editor manda el `updated` que cargó: si no es el de ahora, guardaría encima de otra versión (sin él se acepta)
    if (nuevo.updated !== undefined && nuevo.updated !== actual.updated) return err(409, 'El temario cambió mientras lo editabas. Recarga la página.');
    guardando.add(t);
    try {
      return await guardarSinCerrojo(t, actual, nuevo, deshacer);
    } finally {
      guardando.delete(t);
    }
  }

  async function guardarSinCerrojo(t, actual, nuevo, deshacer) {
    const file = est.temarioPath(root, t);
    let w;
    try {
      w = temarios.normalizar({...actual, ...nuevo, version: 1, name: t});
    } catch (x) {
      return err(400, String(x.message || x));
    }
    const idsDe = (x) => (Array.isArray(x.modules) ? x.modules : []).flatMap((m) => [m && m.id, ...(m && Array.isArray(m.units) ? m.units.map((u) => u && u.id) : [])]);
    const presentes = new Set(idsDe(w));
    const quitados = idsDe(actual).filter((id) => !presentes.has(id));
    const lista = (x) => (Array.isArray(x) ? x : []);
    w.idsUsados = [...new Set([...lista(actual.idsUsados), ...lista(nuevo.idsUsados), ...quitados])].filter((id) => typeof id === 'string' && /^[mu]\d+$/.test(id));
    // filas nuevas sin id: el siguiente libre
    for (const m of w.modules) {
      if (!m.id) m.id = temarios.nuevoId(w, 'm');
      for (const u of m.units) if (!u.id) u.id = temarios.nuevoId(w, 'u');
    }
    w.updated = new Date().toISOString();
    const antes = fs.readFileSync(file, 'utf8');
    escribirJson(file, w);
    const m = await validarT(t);
    if (m) {
      fs.writeFileSync(file, antes, 'utf8');
      return err(400, `El temario no pasó la validación:\n${m}`);
    }
    cambioTerminado(t); // lo guardado manda: un cambio de Claude a medias ya no se restaura encima
    if (deshacer) {
      // la versión de antes (ya validada la nueva) y qué propuestas se aplicaron
      fs.writeFileSync(tPrev(t), antes, 'utf8');
      escribirJson(tPrevInfo(t), {origen: deshacer.origen, ids: deshacer.ids, noAplicables: Array.isArray(deshacer.noAplicables) ? deshacer.noAplicables : []});
    } else {
      fs.rmSync(tPrev(t), {force: true});
      fs.rmSync(tPrevInfo(t), {force: true});
    }
    return {ok: true, nombre: t, temario: w};
  }

  /** Curso que sale de cada temario (por source.temario). */
  function cursosConTemario() {
    const m = new Map();
    let lista = [];
    try {
      lista = fs.readdirSync(path.join(root, 'decks')).filter((f) => f.endsWith('.course.json')).sort();
    } catch {
      return m;
    }
    for (const f of lista) {
      const c = f.slice(0, -'.course.json'.length);
      const j = files.leerCurso(root, c);
      const s = j && j.source;
      if (s && s.kind === 'temario' && est.nombreSeguro(s.temario) && !m.has(s.temario)) m.set(s.temario, c);
    }
    return m;
  }

  function listarTemarios() {
    const cursos = cursosConTemario();
    return est.nombresTemario(root).map((n) => {
      const tem = leerT(n);
      const e = est.leerEstado(root, n);
      const mods = tem && Array.isArray(tem.modules) ? tem.modules : [];
      return {
        nombre: n,
        nivel: (tem && NIVELES.includes(tem.level) ? tem.level : null) || e.entrada.nivel,
        variante: (tem && typeof tem.variant === 'string' && tem.variant) || null,
        titulo: (tem && typeof tem.title === 'string' && tem.title.trim()) || n.replace(/_/g, ' '),
        modulos: mods.length,
        unidades: mods.reduce((s, m) => s + (m && Array.isArray(m.units) ? m.units.length : 0), 0),
        actualizado: (tem && typeof tem.updated === 'string' && tem.updated) || e.actualizado || null,
        curso: cursos.get(n) || null,
        fase: e.fase,
      };
    }).sort((a, b) => String(b.actualizado).localeCompare(String(a.actualizado)));
  }

  /** Abre un temario: deja de ser "nuevo" y se olvidan los temarios base que ya no existen. */
  function leerTemario(t) {
    if (!est.nombreSeguro(t)) return err(400, 'Nombre no válido.');
    const tem = leerT(t);
    let estado = est.leerEstado(root, t);
    if (!tem && estado.tipo !== 'temario') return err(404, 'No encuentro ese temario.');
    if (estado.nuevo && !eliminando.has(t)) estado = est.guardarEstado(root, t, {nuevo: false});
    let bases = [];
    if (tem) {
      bases = (Array.isArray(tem.base) ? tem.base : []).map((n) => ({nombre: String(n), existe: Boolean(leerT(n))}));
      if (bases.some((b) => !b.existe) && !eliminando.has(t) && !guardando.has(t) && !est.EN_CURSO.includes(estado.fase)) {
        tem.base = bases.filter((b) => b.existe).map((b) => b.nombre);
        escribirJson(est.temarioPath(root, t), tem);
      }
    }
    const curso = cursosConTemario().get(t) || null;
    let zip = {listo: false, faltan: []};
    if (tem) {
      try {
        const z = datosZip(t);
        if (z && z.ok) zip = {listo: z.listo, faltan: z.faltan};
      } catch {
        zip = {listo: false, faltan: ['No pude comprobar si está todo listo.']};
      }
    }
    return {ok: true, nombre: t, temario: tem, revision: conCriterio(tem, conDescripcion(tem, leerJsonDe(tRev(t)))), cambio: conDescripcion(tem, leerJsonDe(tCambio(t))), estado, curso, bases, deshacer: fs.existsSync(tPrev(t)),
      enlazables: tem && !curso ? cursosSinTemario(tem.level) : [], zip};
  }

  /** Qué falta para bajar el nivel en .zip y, si está listo, sus entradas {nombre, ruta}
   *  (<T>/<T>.docx|pdf y las clases con sus carpetas de media/output/<curso>/; las sin módulo, en la raíz). */
  function datosZip(t) {
    if (!est.nombreSeguro(t)) return err(400, 'Nombre no válido.');
    if (!leerT(t)) return err(404, 'No encuentro ese temario.');
    const curso = cursosConTemario().get(t);
    if (!curso) return {ok: true, listo: false, faltan: ['Crea o enlaza un curso con este temario.'], entradas: []};
    const faltan = [];
    const docx = files.resolverTemario(root, t, 'docx');
    const pdf = files.resolverTemario(root, t, 'pdf');
    if (!docx || !pdf) faltan.push('Exporta el temario en Word y PDF.');
    const x = datosSync(curso);
    if (!x.ok) faltan.push(x.error);
    else if (x.cambios.some((c) => !c.hecha)) faltan.push('Lleva los cambios del temario al curso.');
    const entradas = docx && pdf ? [{nombre: `${t}/${t}.docx`, ruta: docx.ruta}, {nombre: `${t}/${t}.pdf`, ruta: pdf.ruta}] : [];
    const baseCurso = path.join(root, 'media', 'output', curso);
    const sinHacer = [];
    const c = files.leerCurso(root, curso);
    for (const it of (c ? c.items : [])) {
      if (!it) continue;
      const deck = it.deck;
      if (!est.nombreSeguro(deck)) {
        sinHacer.push(it.class);
        continue;
      }
      const dir = est.outputDir(root, deck);
      const relDir = path.relative(baseCurso, dir);
      const partes = relDir.split(path.sep);
      // la clase está también en otro curso más reciente y sus archivos viven allí: no cuenta
      const fuera = !relDir || partes[0] === '..' || path.isAbsolute(relDir);
      // con un trabajo en marcha (o en cola) sus archivos pueden cambiar a media descarga: cuenta como que falta
      if (fuera || trabajandoEn(deck) || est.faseDeArchivos(root, deck) !== 'listo' || !fs.existsSync(path.join(dir, `${deck}.pptx`))) {
        sinHacer.push(it.class);
        continue;
      }
      // clases sin módulo: en disco bajo "Sin módulo/<deck>/", en el zip directamente en <T>/<deck>/
      const sinGrupo = !(typeof it.group === 'string' && it.group);
      const rel = (sinGrupo && partes.length > 1 ? partes.slice(1) : partes).join('/');
      for (const ext of ['pptx', 'pdf']) entradas.push({nombre: `${t}/${rel}/${deck}.${ext}`, ruta: path.join(dir, `${deck}.${ext}`)});
    }
    if (sinHacer.length === 1) faltan.push(`Falta 1 clase: ${sinHacer[0]}.`);
    else if (sinHacer.length > 1) faltan.push(`Faltan ${sinHacer.length} clases: ${sinHacer.join(', ')}.`);
    const listo = faltan.length === 0;
    return {ok: true, listo, faltan, entradas: listo ? entradas : []};
  }

  /** Cursos de ese nivel que no vienen de ningún temario (para "Enlazar con un curso"). */
  function cursosSinTemario(nivel) {
    let lista = [];
    try {
      lista = fs.readdirSync(path.join(root, 'decks')).filter((f) => f.endsWith('.course.json')).sort();
    } catch {
      return [];
    }
    return lista.map((f) => f.slice(0, -'.course.json'.length)).filter((c) => {
      const j = files.leerCurso(root, c);
      return j && j.meta && j.meta.level === nivel && !(j.source && j.source.kind === 'temario');
    });
  }

  /** Copia de la revisión o del cambio con `descripcion` (frases), `vista` (antes → después sobre el temario de ahora)
   *  en cada sugerencia y `vieja` (el temario cambió desde que se hizo). No se guarda. */
  function conDescripcion(tem, rev) {
    if (!rev || !Array.isArray(rev.sugerencias)) return rev;
    const describir = (s) => {
      if (!tem || !Array.isArray(s.cambios)) return [];
      try {
        return temarios.describirCambios(tem, s.cambios);
      } catch {
        return [];
      }
    };
    const vista = (s) => {
      if (!Array.isArray(s.cambios) || !s.cambios.length) return {error: s.auto ? SIN_CAMBIOS_AUTO : SIN_CAMBIOS};
      if (!tem) return {error: 'No encuentro el temario.'};
      try {
        const v = temarios.vistaCambios(tem, s.cambios);
        return v.ok ? {items: v.items} : {error: v.error};
      } catch (x) {
        return {error: String((x && x.message) || x)};
      }
    };
    return {
      ...rev,
      vieja: Boolean(tem) && rev.temario_updated !== tem.updated,
      sugerencias: rev.sugerencias.map((s) => (s && typeof s === 'object' ? {...s, descripcion: describir(s), vista: vista(s)} : s)),
    };
  }

  /** Añade `criterioTexto` (texto del punto en la lista de su nivel) a cada sugerencia con `criterio`. No filtra ni guarda. */
  function conCriterio(tem, rev) {
    if (!tem || !rev || !Array.isArray(rev.sugerencias)) return rev;
    const l = cargarListas(tem.level);
    if (!l.ok) return rev;
    return {
      ...rev,
      sugerencias: rev.sugerencias.map((s) => (s && typeof s === 'object' && typeof s.criterio === 'string' && l.puntos.has(s.criterio)
        ? {...s, criterioTexto: l.puntos.get(s.criterio)} : s)),
    };
  }

  /** Ignoradas para escribir: {ok, lista} o 409 si el archivo existe y está dañado (no se pisa). */
  function ignoradasParaEscribir(t) {
    if (!fs.existsSync(tIgn(t))) return {ok: true, lista: []};
    const j = (() => {
      try {
        return JSON.parse(fs.readFileSync(tIgn(t), 'utf8'));
      } catch {
        return null;
      }
    })();
    if (!Array.isArray(j)) return err(409, `El archivo de ignoradas está dañado (decks/${t}.ignoradas.json).`);
    return {ok: true, lista: j.filter((i) => i && typeof i === 'object' && !Array.isArray(i))};
  }

  const conCriterioPropio = (s) => Boolean(s) && typeof s.criterio === 'string' && Boolean(s.criterio);

  /** Recuerda una sugerencia de revisión ignorada (sin duplicar: criterio + evidencia normalizada). */
  function recordarIgnorada(t, s, lista) {
    if (!conCriterioPropio(s)) return;
    const evidencia = typeof s.evidencia === 'string' ? s.evidencia : '';
    const clave = temarios.normalizarTexto(evidencia);
    if (lista.some((i) => i.criterio === s.criterio && temarios.normalizarTexto(i.evidencia) === clave)) return;
    const tem = leerT(t);
    const web = typeof s.evidenciaWeb === 'string' ? {evidenciaWeb: s.evidenciaWeb} : {};
    lista.push({criterio: s.criterio, evidencia, ...web, tipo: s.tipo, titulo: s.titulo, huella: tem ? temarios.huellaDe(tem, Array.isArray(s.cambios) ? s.cambios : []) : {}, fecha: new Date().toISOString()});
    fs.writeFileSync(tIgn(t), `${JSON.stringify(lista, null, 2)}\n`, 'utf8');
  }

  /** Comprobaciones comunes de aplicar/ignorar: devuelve {f, r} (archivo de origen y su contenido) o un error. */
  function abrirOrigen(t, origen) {
    if (!est.nombreSeguro(t)) return err(400, 'Nombre no válido.');
    if (eliminando.has(t)) return enBorrado(t);
    if (!Object.hasOwn(ORIGENES, origen)) return err(400, 'Origen no válido.');
    if (est.EN_CURSO.includes(est.leerEstado(root, t).fase)) return claudeEnT();
    if (guardando.has(t)) return enEsperaT();
    const f = ORIGENES[origen](t);
    return {ok: true, f, r: leerJsonDe(f)};
  }

  /** Reescribe el archivo de origen (releído: guardar pudo tardar) con los estados nuevos. */
  function marcarEstados(f, estados, actualizado) {
    const r = leerJsonDe(f);
    if (!r || !Array.isArray(r.sugerencias)) return;
    for (const s of r.sugerencias) if (s && typeof s === 'object' && Object.hasOwn(estados, s.id)) s.estado = estados[s.id];
    if (actualizado) r.temario_updated = actualizado;
    escribirJson(f, r);
  }

  /** Aplica o ignora una sugerencia de la revisión o del cambio. Aplicar = todas sus operaciones o ninguna. */
  async function sugerencia(t, id, accion, origen = 'revision') {
    if (accion !== 'aplicar' && accion !== 'ignorar') return err(400, 'Acción no válida.');
    if (origen === undefined || origen === null) origen = 'revision'; // sin origen = revisión (compatible)
    const o = abrirOrigen(t, origen);
    if (!o.ok) return o;
    const sug = o.r && Array.isArray(o.r.sugerencias) ? o.r.sugerencias.find((s) => s && typeof s === 'object' && s.id === id) : null;
    if (!sug) return err(404, 'No encuentro esa sugerencia.');
    if (accion === 'ignorar') {
      // se ignora lo pendiente (o lo que ya no se puede aplicar); lo aplicado o ignorado ya no
      if (!['pendiente', 'no_aplicable', undefined].includes(sug.estado)) return err(409, 'Esa sugerencia ya no está pendiente.');
      // la memoria de ignoradas se comprueba antes de marcar nada: si está dañada no se pisa
      const ign = origen === 'revision' && conCriterioPropio(sug) ? ignoradasParaEscribir(t) : null;
      if (ign && !ign.ok) return ign;
      marcarEstados(o.f, {[id]: 'ignorada'});
      if (ign) recordarIgnorada(t, sug, ign.lista);
      return {ok: true, nombre: t};
    }
    if (sug.estado === 'aplicada') return err(409, 'Esa sugerencia ya está aplicada.');
    const tem = leerT(t);
    if (!tem) return err(404, 'No encuentro ese temario.');
    const sinCambios = !Array.isArray(sug.cambios) || !sug.cambios.length;
    const r = sinCambios ? {ok: false, error: SIN_CAMBIOS} : temarios.aplicarTodas(tem, sug.cambios);
    if (!r.ok) {
      marcarEstados(o.f, {[id]: 'no_aplicable'});
      return err(409, r.error);
    }
    const alDia = o.r.temario_updated === tem.updated;
    const g = await guardarConCerrojo(t, r.t, {origen, ids: [id]});
    if (!g.ok) return g;
    // si el archivo era de la versión anterior, sigue siéndolo de esta (el cambio es suyo)
    marcarEstados(o.f, {[id]: 'aplicada'}, alDia ? g.temario.updated : null);
    return {ok: true, nombre: t, temario: g.temario};
  }

  /** Aplica en orden todas las pendientes de un origen; las que fallan quedan `no_aplicable`. Un solo punto de deshacer. */
  async function aplicarTodasSugerencias(t, origen) {
    const o = abrirOrigen(t, origen);
    if (!o.ok) return o;
    if (!o.r || !Array.isArray(o.r.sugerencias)) return err(404, 'No hay propuestas.');
    const tem = leerT(t);
    if (!tem) return err(404, 'No encuentro ese temario.');
    let w = tem;
    const estados = {};
    const ids = [];
    for (const s of o.r.sugerencias.filter(pendienteS)) {
      const r = Array.isArray(s.cambios) && s.cambios.length ? temarios.aplicarTodas(w, s.cambios) : {ok: false};
      if (r.ok) {
        w = r.t;
        ids.push(s.id);
        estados[s.id] = 'aplicada';
      } else estados[s.id] = 'no_aplicable';
    }
    const noIds = Object.keys(estados).filter((id) => estados[id] === 'no_aplicable');
    const noAplicables = noIds.length;
    let temario = tem;
    let actualizado = null;
    if (ids.length) {
      // deshacer devuelve a `pendiente` las aplicadas y las que quedaron `no_aplicable` en esta tanda
      const g = await guardarConCerrojo(t, w, {origen, ids, noAplicables: noIds});
      if (!g.ok) return g;
      temario = g.temario;
      if (o.r.temario_updated === tem.updated) actualizado = g.temario.updated;
    }
    if (Object.keys(estados).length) marcarEstados(o.f, estados, actualizado);
    return {ok: true, nombre: t, aplicadas: ids.length, noAplicables, temario};
  }

  async function importarTemario(datos = {}) {
    const d = datos && typeof datos === 'object' ? datos : {};
    if (typeof d.archivo !== 'string' || !RE_ENTRADA.guion.test(d.archivo) || !fs.existsSync(path.join(root, d.archivo))) return err(400, 'No encuentro el archivo subido.');
    if (d.nivel !== undefined && d.nivel !== null && d.nivel !== '' && !NIVELES.includes(d.nivel)) return err(400, 'Nivel no válido.');
    const nivel = NIVELES.includes(d.nivel) ? d.nivel : null;
    let nombre;
    try {
      nombre = libreT(lib.safeName(nivel ? `Temario_Ingles_${nivel}` : path.basename(d.archivo)));
    } catch (x) {
      return err(400, String(x.message || x));
    }
    reservados.add(nombre);
    try {
      const r = await correrSimple(python, ['-m', 'engine', 'import-temario', d.archivo, '--name', nombre, ...(nivel ? ['--level', nivel] : [])], {cwd: root});
      if (r.code !== 0) return err(400, causaMotor(r.stdout));
      let j = {};
      try {
        j = JSON.parse(String(r.stdout).trim().split(/\r?\n/).pop()) || {};
      } catch {
        /* el temario ya está escrito; solo falta el resumen */
      }
      return {ok: true, nombre, nivel: j.level || nivel, modulos: j.modules ?? null, unidades: j.units ?? null};
    } finally {
      reservados.delete(nombre);
    }
  }

  /** Datos para el editor de esquema: las clases del curso a partir del temario. */
  function cursoDeTemario(t) {
    if (!est.nombreSeguro(t)) return err(400, 'Nombre no válido.');
    if (eliminando.has(t)) return enBorrado(t);
    const tem = leerT(t);
    if (!tem) return err(404, 'No encuentro ese temario.');
    return {ok: true, titulo: typeof tem.title === 'string' ? tem.title : '', nivel: NIVELES.includes(tem.level) ? tem.level : null, items: temarios.aClases(tem)};
  }

  const cursoOcupado = (c) => {
    const f = est.leerEstado(root, c).fase;
    return est.EN_CURSO.includes(f) || f === 'en_cola' || Boolean(gestor.activoDe(null, c));
  };

  /** Escribe el curso, lo valida y, si no pasa, lo deja como estaba. */
  async function escribirCurso(c, curso) {
    const file = est.coursePath(root, c);
    const antes = fs.readFileSync(file, 'utf8');
    escribirJson(file, curso);
    const v = await correrSimple(python, ['-m', 'engine', 'validate-course', c], {cwd: root});
    if (v.code !== 0) {
      fs.writeFileSync(file, antes, 'utf8');
      return err(400, `El curso no pasó la validación:\n${causaMotor(v.stdout)}`);
    }
    return {ok: true, nombre: c};
  }

  /** Une un curso ya hecho con un temario: clase N ↔ unidad N. */
  async function enlazar(t, curso) {
    if (!est.nombreSeguro(t) || !est.nombreSeguro(curso)) return err(400, 'Nombre no válido.');
    if (eliminando.has(t) || eliminando.has(curso)) return enBorrado(eliminando.has(t) ? t : curso);
    const tem = leerT(t);
    if (!tem) return err(404, 'No encuentro ese temario.');
    const c = files.leerCurso(root, curso);
    if (!c) return err(404, 'No encuentro ese curso.');
    if (cursoOcupado(curso)) return err(409, 'Espera a que acabe el trabajo con este curso.');
    const porNumero = new Map(temarios.aClases(tem).map((u) => [u.class, u.unit_id]));
    const items = [];
    for (const it of c.items) {
      const u = porNumero.get(Number(it && it.class));
      if (!u) return err(400, `Las clases no casan con el temario (clase ${it && it.class}).`);
      items.push({...it, unit_id: u});
    }
    return escribirCurso(curso, {...c, source: {kind: 'temario', temario: t, synced: tem.updated}, items});
  }

  /** Curso + temario + diferencias. Una clase está hecha si tiene su .deck.json (o un trabajo en marcha). */
  function datosSync(curso) {
    if (!est.nombreSeguro(curso)) return err(400, 'Nombre no válido.');
    if (eliminando.has(curso)) return enBorrado(curso);
    const c = files.leerCurso(root, curso);
    if (!c) return err(404, 'No encuentro ese curso.');
    const s = c.source;
    if (!s || s.kind !== 'temario' || !est.nombreSeguro(s.temario)) return err(400, 'Este curso no viene de un temario.');
    if (eliminando.has(s.temario)) return enBorrado(s.temario);
    const tem = leerT(s.temario);
    if (!tem) return err(404, 'El temario de este curso ya no existe.');
    const hecha = (deck) => est.nombreSeguro(deck) && (fs.existsSync(est.deckPath(root, deck)) || trabajandoEn(deck));
    return {ok: true, c, tem, cambios: temarios.diffSync(tem, c, hecha).cambios};
  }

  function sync(curso) {
    const x = datosSync(curso);
    if (!x.ok) return x;
    return {ok: true, nombre: curso, cambios: x.cambios, temario: x.c.source.temario, synced: x.c.source.synced || null, updated: x.tem.updated};
  }

  /** Lleva al curso los cambios del temario (menos los de clases hechas) y lo deja al día. */
  async function aplicarSync(curso) {
    const x = datosSync(curso);
    if (!x.ok) return x;
    if (cursoOcupado(curso)) return err(409, 'Espera a que acabe el trabajo con este curso.');
    const usados = new Set([curso, ...x.c.items.map((i) => i && i.deck)]);
    const nuevo = temarios.aplicarSync(x.c, x.cambios, (it) => nombreDeckDe(it, usados));
    nuevo.source = {...x.c.source, synced: x.tem.updated};
    return escribirCurso(curso, nuevo);
  }

  async function eliminarTemario(t) {
    if (!est.nombreSeguro(t)) return err(400, 'Nombre no válido.');
    if (eliminando.has(t)) return enBorrado(t);
    if (!est.nombresTemario(root).includes(t)) return err(404, 'No encuentro ese temario.');
    if (guardando.has(t)) return enEsperaT();
    const ocupada = enMarcha([t]);
    if (ocupada) return esperar(ocupada);
    eliminando.add(t);
    try {
      const r = await papelera.mover(eliminar.rutasTemario(root, t));
      if (!r.ok) return err(409, r.error);
      eliminar.quitarDeBases(root, t, (n) => eliminando.has(n) || est.EN_CURSO.includes(est.leerEstado(root, n).fase));
      return {ok: true, nombre: t};
    } finally {
      eliminando.delete(t);
    }
  }

  return {
    eliminarDeck,
    eliminarCurso,
    procesarCola,
    adelantar,
    fondoCurso,
    crear,
    crearCurso,
    leerEsquema,
    clase,
    accion: (nombre, accion, datos) => accionComun(nombre, accion, datos, {curso: false}),
    accionCurso: (curso, accion, datos) => accionComun(curso, accion, datos, {curso: true}),
    // temarios
    listarTemarios,
    leerTemario,
    generarTemario,
    guardarTemario,
    cambioTemario,
    deshacerTemario,
    revisarTemario,
    sugerencia,
    aplicarTodasSugerencias,
    exportarTemario,
    importarTemario,
    aplicarEstilos,
    cursoDeTemario,
    enlazar,
    sync,
    aplicarSync,
    datosZip,
    eliminarTemario,
    /** cancelar | reintentar un trabajo de temario (mismo camino que los decks). */
    accionTemario: async (t, accion) => {
      if (accion !== 'cancelar' && accion !== 'reintentar') return err(400, 'Acción no válida.');
      if (!est.nombreSeguro(t)) return err(400, 'Nombre no válido.');
      if (est.leerEstado(root, t).tipo !== 'temario') return err(404, 'No encuentro ese temario.');
      return accionComun(t, accion, {}, {curso: false});
    },
  };
}

module.exports = {crearFlujo, lineaDeEvento, REQ_CLAUDE, REQ_MOTOR};
