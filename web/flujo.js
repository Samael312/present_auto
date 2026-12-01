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
  } = opts;

  const existe = (n) => ['deck.json', 'estado.json', 'course.json'].some((s) => fs.existsSync(path.join(root, 'decks', `${n}.${s}`)));
  const hayPreview = (n) => files.archivosDe(root, n).preview;
  const libre = (base) => {
    let n = base;
    for (let i = 2; existe(n); i++) n = `${base}_${i}`;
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
  async function puerta(req, cola) {
    if (cola && gestor.activoPesado()) return encolar(cola);
    const no = await chequear(req);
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
        job.emitir({type: 'fin', ok: est.leerEstado(root, nombre).fase !== 'error'});
        job.terminar();
      }
    })();
    return {ok: true, nombre, trabajo: job.id, hecho};
  }

  /** Corre Claude y deja la fase según lo que devuelva. espera: 'estructura' | 'resumen'. */
  async function pasoClaude(job, c, nombre, {sessionId, resume, prompt, espera, faseOk, desde, validar}) {
    const r = resolveClaude();
    if (!r) return c.estado({fase: 'error', error: 'Claude Code no está instalado en este PC (no encuentro claude).', trabajo: null});
    c.log(`== Claude (${espera}) ==`);
    // Sonnet basta para proponer o retocar la estructura; el plan y el preview, con Opus
    const modelo = espera === 'estructura' ? 'sonnet' : 'opus';
    const run = await correrClaude(job, [...r.prefijo, ...prompts.argsClaude({sessionId, resume, modelo})], prompt, {
      cwd: root, env: claudeEnv(), comando: r.cmd, shell: false, timeoutMs: 30 * MIN,
      onEvento: (ev) => {
        const m = lib.progressMessage(ev);
        const h = espera === 'resumen' ? lib.hitoDeEvento(ev) : null;
        if (m || h) c.progreso(m, h === null ? undefined : h);
        const l = lineaDeEvento(ev);
        if (l) c.log(l);
      },
    });
    if (job.cancelado) return c.estado({fase: desde, trabajo: null, mensaje: 'Cancelado.'});
    const s = prompts.parseSalida(run && run.result);
    for (const d of s.denegaciones) c.log(`Permiso denegado: ${d.herramienta} ${d.detalle}`.trim());
    const sid = (run && run.result && run.result.session_id) || sessionId || resume || null;
    if (!run || !run.result) return c.estado({fase: 'error', error: lib.friendlyError((run && run.stderr) || 'Claude no respondió.'), trabajo: null});
    if (run.result.is_error) return c.estado({fase: 'error', error: lib.friendlyError(run.result.result || run.stderr), trabajo: null});
    if (s.accion) return c.estado({fase: 'necesita_accion', accion: s.accion, error: null, trabajo: null, sessionId: sid});
    const bloque = espera === 'estructura' ? s.estructura : s.resumen;
    const problema = !bloque ? 'sin' : validar ? validar() : null;
    if (problema) {
      const den = s.denegaciones.length ? ` Claude no tuvo permiso para: ${s.denegaciones.map((d) => `${d.herramienta} ${d.detalle}`.trim()).join('; ')}.` : '';
      const que = espera === 'estructura' ? 'la estructura' : problema === 'sin' ? 'el preview' : problema;
      return c.estado({fase: 'error', error: `Claude terminó sin preparar ${que}.${den} Mira el registro y reintenta.`, trabajo: null, sessionId: sid});
    }
    return c.estado({fase: faseOk, [espera]: bloque, accion: null, error: null, mensaje: '', trabajo: null, sessionId: sid});
  }

  /** Corre el motor (export | preview) sin Claude. */
  async function pasoMotor(job, c, nombre, cmd, {faseOk, desde}) {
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
    return c.estado({fase: 'error', error: sinPP ? 'Sin PowerPoint no puedo hacer el PDF; el .pptx está en la carpeta.' : causa || 'El motor falló sin decir por qué.', trabajo: null});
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
        nombre = lib.nombreDeTema(entrada.texto, existe);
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

  /** Curso desde clases ya revisadas por la profe: escribe course.json, lo valida y queda listo. */
  async function crearCursoDirecto(d) {
    if (!NIVELES.includes(d.nivel)) return err(400, 'Elige el nivel del curso.');
    let items;
    let nombre;
    try {
      items = limpiarClases(d.items);
      if (d.archivo && (typeof d.archivo !== 'string' || !RE_ENTRADA.guion.test(d.archivo) || !fs.existsSync(path.join(root, d.archivo)))) return err(400, 'No encuentro el esquema subido.');
      const base = d.archivo ? path.basename(d.archivo) : typeof d.titulo === 'string' && d.titulo.trim() ? d.titulo : 'Curso';
      nombre = libre(lib.safeName(base));
      const usados = new Set([nombre]);
      for (const it of items) {
        const b = lib.safeName(it.module ? `${it.module} ${it.topic}` : `Clase ${it.class} ${it.topic}`);
        let deck = b;
        // un deck que ya existe con ese nombre es esa misma clase hecha antes: se reutiliza
        for (let k = 2; usados.has(deck) || fs.existsSync(est.coursePath(root, deck)); k++) deck = `${b}_${k}`;
        usados.add(deck);
        it.deck = deck;
      }
    } catch (x) {
      return err(400, String(x.message || x));
    }
    const curso = {version: 1, name: nombre, source: d.archivo ? {file: d.archivo, kind: 'outline'} : null, meta: {level: d.nivel}, items};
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
        nombre = lib.nombreDeTema(entrada.texto, existe);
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
    if (existe(nombre) && est.leerEstado(root, nombre).fase !== 'nueva') return {ok: true, nombre, trabajo: null, hecho: Promise.resolve()};
    const extra = {tipo: 'clase', entrada: {curso, clase: it.class}};
    const q = {nombre, accion: 'crear', desde: 'interrumpido', extra};
    const no = fondo ? (await chequear(REQ_CLAUDE)) || ocupado() : (await puerta(REQ_CLAUDE, q)) || sitio(q);
    if (no) return no;
    est.guardarEstado(root, nombre, {...extra, fase: 'nueva'});
    return arrancar(nombre);
  }

  // ----- acciones sobre un deck o curso existente -----
  async function ejecutar(nombre, e, accion, datos, {reintento = false} = {}) {
    const desde = e.fase;
    const esCurso = e.tipo === 'curso';
    const guardarUA = (extra = {}) => est.guardarEstado(root, nombre, {ultimaAccion: {accion, datos: {...datos, desde}}, error: null, accion: null, ...extra});

    const enCola = {nombre, accion, datos, desde, reintento: true}; // los cambios ya quedaron apuntados
    if (accion === 'aprobar' && desde === 'revision') {
      const no = (await puerta(REQ_MOTOR, enCola)) || sitio(enCola);
      if (no) return no;
      guardarUA({fase: 'exportando'});
      return lanzar(nombre, 'exportar', (job, c) => pasoMotor(job, c, nombre, 'export', {faseOk: 'listo', desde}));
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
    if (!est.ACCIONES.includes(accion)) return err(400, 'Acción no válida.');
    if (!existe(nombre)) return err(404, curso ? 'No encuentro ese curso.' : 'No encuentro esa presentación.');
    const e = est.leerEstado(root, nombre);
    if ((e.tipo === 'curso') !== Boolean(curso)) return err(404, 'No encuentro eso.');
    const d = datos && typeof datos === 'object' ? datos : {};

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
    const enCola = est.listar(root).filter((d) => d.fase === 'en_cola')
      .map((d) => ({nombre: d.nombre, e: est.leerEstado(root, d.nombre)}))
      .filter((x) => x.e.cola)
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
      .filter((d) => est.leerEstado(root, d.nombre).fondo)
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
    if (!est.nombreSeguro(curso) || !files.leerCurso(root, curso)) return err(404, 'No encuentro ese curso.');
    est.guardarEstado(root, curso, {fondo: Boolean(activo)});
    return {ok: true, nombre: curso, trabajo: null, hecho: Promise.resolve()};
  }

  return {
    procesarCola,
    adelantar,
    fondoCurso,
    crear,
    crearCurso,
    leerEsquema,
    clase,
    accion: (nombre, accion, datos) => accionComun(nombre, accion, datos, {curso: false}),
    accionCurso: (curso, accion, datos) => accionComun(curso, accion, datos, {curso: true}),
  };
}

module.exports = {crearFlujo, lineaDeEvento, REQ_CLAUDE, REQ_MOTOR};
