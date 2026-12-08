// Lógica pura de temarios: normalizar, operaciones de sugerencia y sincronización con el curso.
// No toca disco: recibe y devuelve objetos.

const crypto = require('node:crypto');

const MAX_UNIDADES = 40;
const MAX_TITULO = 120;
const MAX_TEXTO = 1500;
const ERR_CAMBIO = 'Ya no se puede aplicar: el temario cambió.';

const copia = (o) => JSON.parse(JSON.stringify(o));
const limpia = (s, max) => String(s == null ? '' : s).trim().slice(0, max);

/** Copia normalizada: textos recortados, `number` 1…N correlativo. Lanza Error en español. */
function normalizar(t) {
  const r = copia(t);
  r.modules = Array.isArray(r.modules) ? r.modules : [];
  let n = 0;
  for (const m of r.modules) {
    m.title = limpia(m.title, MAX_TITULO);
    if (!m.title) throw new Error('Falta el título de un módulo.');
    m.units = Array.isArray(m.units) ? m.units : [];
    for (const u of m.units) {
      n += 1;
      u.title = limpia(u.title, MAX_TITULO);
      if (!u.title) throw new Error(`Falta el título de la unidad ${n}.`);
      u.grammar = limpia(u.grammar, MAX_TEXTO);
      u.vocabulary = limpia(u.vocabulary, MAX_TEXTO);
      u.number = n;
    }
  }
  if (n > MAX_UNIDADES) throw new Error(`Un temario puede tener como máximo ${MAX_UNIDADES} unidades.`);
  if (Array.isArray(r.idsUsados)) r.idsUsados = [...new Set(r.idsUsados)];
  return r;
}

/** Siguiente id libre ('m' o 'u'): mayor que cualquiera en uso o ya usado antes. */
function nuevoId(t, pref) {
  const re = new RegExp(`^${pref}(\\d+)$`);
  const ids = [];
  for (const m of t.modules || []) {
    ids.push(m.id);
    for (const u of m.units || []) ids.push(u.id);
  }
  ids.push(...(t.idsUsados || []));
  let max = 0;
  for (const id of ids) {
    const x = re.exec(String(id));
    if (x) max = Math.max(max, Number(x[1]));
  }
  return `${pref}${max + 1}`;
}

const buscarModulo = (t, id) => t.modules.find((m) => m.id === id);
function buscarUnidad(t, id) {
  for (const m of t.modules) {
    const i = m.units.findIndex((u) => u.id === id);
    if (i >= 0) return {m, i, u: m.units[i]};
  }
  return null;
}
const falla = () => { throw new Error(ERR_CAMBIO); };

/** Id del elemento nuevo: el que trae la operación (si es válido, no está ni se usó) o el siguiente libre. */
function idNuevo(t, pref, id) {
  if (id === undefined || id === null) return nuevoId(t, pref);
  if (typeof id !== 'string' || !new RegExp(`^${pref}[1-9]\\d{0,3}$`).test(id)) falla();
  const enUso = t.modules.some((m) => m.id === id || m.units.some((u) => u.id === id));
  if (enUso || (t.idsUsados || []).includes(id)) falla();
  return id;
}
const olvidar = (t, id) => { t.idsUsados = [...(t.idsUsados || []), id]; };

/** Posición de inserción tras `despuesId` (null = al principio) dentro de `lista`. */
function posicion(lista, despuesId) {
  if (despuesId == null) return 0;
  const i = lista.findIndex((x) => x.id === despuesId);
  if (i < 0) falla();
  return i + 1;
}

const OPS = {
  anadir_unidad(t, c) {
    const m = buscarModulo(t, c.modulo_id) || falla();
    const u = c.unidad || {};
    const nueva = {id: idNuevo(t, 'u', c.id), number: 0, title: u.title, grammar: u.grammar, vocabulary: u.vocabulary};
    m.units.splice(posicion(m.units, c.despues_de_id), 0, nueva);
  },
  quitar_unidad(t, c) {
    const f = buscarUnidad(t, c.unidad_id) || falla();
    f.m.units.splice(f.i, 1);
    olvidar(t, c.unidad_id);
  },
  editar_unidad(t, c) {
    const f = buscarUnidad(t, c.unidad_id) || falla();
    for (const k of ['title', 'grammar', 'vocabulary']) {
      if (c.campos && c.campos[k] !== undefined) f.u[k] = c.campos[k];
    }
  },
  mover_unidad(t, c) {
    const f = buscarUnidad(t, c.unidad_id) || falla();
    const destino = buscarModulo(t, c.modulo_id) || falla();
    f.m.units.splice(f.i, 1);
    destino.units.splice(posicion(destino.units, c.despues_de_id), 0, f.u);
  },
  anadir_modulo(t, c) {
    const nuevo = {id: idNuevo(t, 'm', c.id), title: c.title, units: []};
    t.modules.splice(posicion(t.modules, c.despues_de_id), 0, nuevo);
  },
  editar_modulo(t, c) {
    (buscarModulo(t, c.modulo_id) || falla()).title = c.title;
  },
  mover_modulo(t, c) {
    const i = t.modules.findIndex((m) => m.id === c.modulo_id);
    if (i < 0) falla();
    const [m] = t.modules.splice(i, 1);
    t.modules.splice(posicion(t.modules, c.despues_de_id), 0, m);
  },
  quitar_modulo(t, c) {
    const i = t.modules.findIndex((m) => m.id === c.modulo_id);
    if (i < 0) falla();
    if (t.modules[i].units.length) throw new Error('Ese módulo todavía tiene unidades: muévelas o quítalas antes.');
    t.modules.splice(i, 1);
    olvidar(t, c.modulo_id);
  },
};

function aplicarSobre(t, cambio) {
  const op = OPS[cambio && cambio.op];
  if (!op) throw new Error('Cambio desconocido.');
  op(t, cambio);
}

/** Aplica una operación sin mutar `t`. */
function aplicar(t, cambio) {
  try {
    const w = copia(t);
    aplicarSobre(w, cambio);
    return {ok: true, t: normalizar(w)};
  } catch (e) {
    return {ok: false, error: e.message};
  }
}

/** Todas o ninguna, en orden, sobre una copia. */
function aplicarTodas(t, cambios) {
  try {
    const w = copia(t);
    for (const c of cambios || []) aplicarSobre(w, c);
    return {ok: true, t: normalizar(w)};
  } catch (e) {
    return {ok: false, error: e.message};
  }
}

/** Antes → después de las unidades y módulos tocados por las operaciones (no muta `t`). */
function vistaCambios(t, cambios) {
  const todas = aplicarTodas(t, cambios);
  if (!todas.ok) return todas;
  let antes;
  try { antes = normalizar(t); } catch (e) { return {ok: false, error: e.message}; }
  const despues = todas.t;

  const idsDe = (x) => new Set(x.modules.flatMap((m) => [m.id, ...m.units.map((u) => u.id)]));
  // Ids tocados en orden de operación (los nuevos se descubren comparando ids antes/después de cada op).
  const tocados = [];
  const marca = (tipo, id, movido) => {
    if (id == null) return;
    let e = tocados.find((x) => x.tipo === tipo && x.id === id);
    if (!e) { e = {tipo, id, movido: false}; tocados.push(e); }
    if (movido) e.movido = true;
  };
  let w = antes;
  for (const c of cambios || []) {
    const previos = idsDe(w);
    const r = aplicar(w, c);
    if (!r.ok) return {ok: false, error: r.error};
    switch (c.op) {
      case 'anadir_unidad': case 'anadir_modulo': {
        const tipo = c.op === 'anadir_unidad' ? 'unidad' : 'modulo';
        for (const id of idsDe(r.t)) if (!previos.has(id)) marca(tipo, id, false);
        break;
      }
      case 'quitar_unidad': case 'editar_unidad': marca('unidad', c.unidad_id, false); break;
      case 'mover_unidad': marca('unidad', c.unidad_id, true); break;
      case 'mover_modulo': marca('modulo', c.modulo_id, true); break;
      default: marca('modulo', c.modulo_id, false);
    }
    w = r.t;
  }

  const campos = (x, id) => {
    const f = buscarUnidad(x, id);
    if (!f) return null;
    return {item: {title: f.u.title, grammar: f.u.grammar, vocabulary: f.u.vocabulary, modulo: f.m.title}, numero: f.u.number};
  };
  const modulo = (x, id) => {
    const i = x.modules.findIndex((m) => m.id === id);
    return i < 0 ? null : {title: x.modules[i].title, pos: i + 1};
  };
  const items = [];
  for (const e of tocados) {
    if (e.tipo === 'unidad') {
      const a = campos(antes, e.id);
      const d = campos(despues, e.id);
      if (!a && !d) continue;
      let estado;
      if (!a) estado = 'nueva';
      else if (!d) estado = 'quitada';
      else if (e.movido) estado = 'movida';
      else if (JSON.stringify(a.item) !== JSON.stringify(d.item)) estado = 'cambiada';
      else continue;
      items.push({tipo: 'unidad', id: e.id, numero: (d || a).numero, estado, antes: a && a.item, despues: d && d.item});
    } else {
      const a = modulo(antes, e.id);
      const d = modulo(despues, e.id);
      if (!a && !d) continue;
      let estado;
      if (!a) estado = 'nuevo';
      else if (!d) estado = 'quitado';
      else if (e.movido) estado = 'movido';
      else if (a.title !== d.title) estado = 'renombrado';
      else continue;
      items.push({tipo: 'modulo', id: e.id, estado, antes: a, despues: d});
    }
  }
  return {ok: true, items};
}

/** Una frase corta por operación (con los nombres del temario en el momento de aplicarla). */
function describirCambios(t, cambios) {
  let w = copia(t);
  const out = [];
  const modN = (x, id) => { const i = x.modules.findIndex((m) => m.id === id); return i < 0 ? null : i + 1; };
  const donde = (x, mid, despues) => {
    const mn = modN(x, mid);
    const m = mn ? x.modules[mn - 1] : null;
    const u = m && despues ? m.units.find((v) => v.id === despues) : null;
    const lugar = mn ? `Módulo ${mn}` : 'otro módulo';
    return u ? `${lugar}, tras la Unidad ${u.number}` : `${lugar}, al principio`;
  };
  const uni = (x, id) => { const f = buscarUnidad(x, id); return f ? `Unidad ${f.u.number} «${f.u.title}»` : 'una unidad'; };
  const mod = (x, id) => { const m = buscarModulo(x, id); return m ? `Módulo ${modN(x, id)} «${m.title}»` : 'un módulo'; };
  for (const c of cambios || []) {
    switch (c.op) {
      case 'anadir_unidad': out.push(`Nueva unidad «${(c.unidad || {}).title}» → ${donde(w, c.modulo_id, c.despues_de_id)}`); break;
      case 'quitar_unidad': out.push(`Quitar ${uni(w, c.unidad_id)}`); break;
      case 'editar_unidad': out.push(`Cambiar ${uni(w, c.unidad_id)}: ${Object.keys(c.campos || {}).map((k) => ({title: 'título', grammar: 'gramática', vocabulary: 'vocabulario'}[k] || k)).join(', ')}`); break;
      case 'mover_unidad': out.push(`${uni(w, c.unidad_id)} → ${donde(w, c.modulo_id, c.despues_de_id)}`); break;
      case 'anadir_modulo': {
        const u = c.despues_de_id ? modN(w, c.despues_de_id) : null;
        out.push(`Nuevo módulo «${c.title}» → ${u ? `tras el Módulo ${u}` : 'al principio'}`);
        break;
      }
      case 'editar_modulo': out.push(`Renombrar ${mod(w, c.modulo_id)} → «${c.title}»`); break;
      case 'mover_modulo': {
        const u = c.despues_de_id ? modN(w, c.despues_de_id) : null;
        out.push(`${mod(w, c.modulo_id)} → ${u ? `tras el Módulo ${u}` : 'al principio'}`);
        break;
      }
      case 'quitar_modulo': out.push(`Quitar ${mod(w, c.modulo_id)}`); break;
      default: out.push('Cambio desconocido');
    }
    const r = aplicar(w, c);
    if (r.ok) w = r.t;
  }
  return out;
}

/** Añade punto final si falta (igual que `_sentence` del motor, sin contar ")" como final). */
const frase = (s) => { const x = String(s || '').trim(); return !x || /[.!?…]$/.test(x) ? x : `${x}.`; };

/** Clases de curso a partir del temario (mismo formato que el curso A1). */
function aClases(t) {
  const items = [];
  for (const m of t.modules || []) {
    for (const u of m.units || []) {
      items.push({
        class: u.number,
        topic: u.title,
        notes: `Contenido Gramatical: ${frase(u.grammar)} Vocabulario Integrado: ${frase(u.vocabulary)}`.trim(),
        module: `Unidad ${u.number}`,
        group: m.title,
        unit_id: u.id,
      });
    }
  }
  return items;
}

const CAMPOS = ['class', 'topic', 'notes', 'module', 'group'];
const distinto = (a, b) => CAMPOS.some((k) => a[k] !== b[k]);

/** Compara el temario con el curso por `unit_id`. `hecha(deck)` → la clase no se toca. */
function diffSync(t, curso, hecha) {
  const todos = curso.items || [];
  const items = todos.filter((i) => i.unit_id);
  const porId = new Map(items.map((i) => [i.unit_id, i]));
  const clases = aClases(t);
  const ids = new Set(clases.map((c) => c.unit_id));
  const esHecha = (it) => !!it && !!hecha(it.deck);

  // Números fijos: clases hechas y sueltas (sin unit_id) no se mueven.
  const fijos = new Set(todos.filter((i) => !i.unit_id || esHecha(i)).map((i) => i.class));
  const pendientes = clases.filter((c) => !esHecha(porId.get(c.unit_id)));
  const choca = (c) => fijos.has(c.class);
  const reservados = new Set(pendientes.filter((c) => !choca(c)).map((c) => c.class));
  let libre = Math.max(0, ...clases.map((c) => c.class), ...todos.map((i) => i.class));
  const destino = new Map(); // unit_id → {class, nota?}
  for (const c of pendientes.filter(choca)) {
    const it = porId.get(c.unit_id);
    const nota = `el ${c.class} ya es una clase hecha`;
    // Si ya tiene un número libre, se queda con él (así sincronizar es estable).
    if (it && !fijos.has(it.class) && !reservados.has(it.class)) {
      reservados.add(it.class);
      destino.set(c.unit_id, {class: it.class, nota: `Se mantiene el número ${it.class}: ${nota}.`});
    } else {
      libre += 1;
      reservados.add(libre);
      let aviso = `Número cambiado a ${libre}: ${nota}.`;
      if (libre > MAX_UNIDADES) aviso += ` Pasa de ${MAX_UNIDADES} clases: revisa el temario.`;
      destino.set(c.unit_id, {class: libre, nota: aviso});
    }
  }

  const cambios = [];
  for (const c of clases) {
    const it = porId.get(c.unit_id);
    const d = destino.get(c.unit_id);
    const despues = d ? {...c, class: d.class, module: `Unidad ${d.class}`} : c;
    const extra = d ? {nota: d.nota} : {};
    if (!it) cambios.push({tipo: 'nueva', unit_id: c.unit_id, clase: c.class, despues, hecha: false, ...extra});
    else if (distinto(it, despues)) cambios.push({tipo: 'cambiada', unit_id: c.unit_id, clase: it.class, antes: it, despues, hecha: esHecha(it), ...extra});
  }
  for (const it of items) {
    if (!ids.has(it.unit_id)) cambios.push({tipo: 'quitada', unit_id: it.unit_id, clase: it.class, antes: it, hecha: esHecha(it)});
  }
  return {cambios};
}

/** Curso nuevo con los cambios no hechos aplicados (no muta `curso`). */
function aplicarSync(curso, cambios, nombreDeck) {
  const items = (curso.items || []).map((i) => ({...i}));
  for (const c of cambios) {
    if (c.hecha) continue;
    const i = items.findIndex((x) => x.unit_id === c.unit_id);
    if (c.tipo === 'quitada') {
      if (i >= 0) items.splice(i, 1);
    } else if (c.tipo === 'cambiada') {
      if (i >= 0) items[i] = {...items[i], ...c.despues};
    } else if (c.tipo === 'nueva' && i < 0) {
      items.push({...c.despues, deck: nombreDeck(c.despues)});
    }
  }
  items.sort((a, b) => a.class - b.class);
  return {...curso, items};
}

// ---- Revisión objetiva: lista, filtro y huellas ----

const escaparRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Lee los puntos `- A1-G1: texto [buscar: a, b c]` de la lista MCER del nivel.
 * `puntos`: id → texto (sin `[buscar]`); `senales`: id → palabras, solo si el punto tiene `[buscar]`.
 */
function leerLista(texto, nivel) {
  const id = '(' + escaparRegex(nivel) + '-[PGV]\\d+)';
  // `- A1-G1: x`, `* A1-G1: x`, `- **A1-G1**: x`, `* **A1-G1:** x`
  const re = new RegExp('^\\s*[-*]\\s+(?:\\*\\*' + id + '(?::\\*\\*|\\*\\*:)|' + id + ':)\\s*(.+?)\\s*$');
  const puntos = new Map();
  const senales = new Map();
  for (const linea of String(texto || '').split(/\r?\n/)) {
    const m = re.exec(linea);
    if (!m) continue;
    const pid = m[1] || m[2];
    if (puntos.has(pid)) return {ok: false, error: 'Id repetido en la lista: ' + pid};
    let txt = m[3];
    const b = /\s*\[buscar:([^\]]*)\][\s.,;:]*$/i.exec(txt); // admite un punto o espacios detrás
    if (b) {
      txt = txt.slice(0, b.index).trim();
      const palabras = b[1].split(',').map((p) => p.trim()).filter(Boolean);
      if (palabras.length) senales.set(pid, palabras);
    }
    puntos.set(pid, txt);
  }
  if (!puntos.size) return {ok: false, error: 'La lista no tiene puntos.'};
  return {ok: true, puntos, senales};
}

const normalizarTexto = (s) => String(s == null ? '' : s).toLowerCase()
  .replace(/[\u201c\u201d\u00ab\u00bb]/g, '"').replace(/[\u2018\u2019\u00b4`\u02ca\u02cb]/g, "'") // \u00b4 y ` (acentos usados como ap\u00f3strofo) tambi\u00e9n
  .replace(/…/g, '...').replace(/\s+/g, ' ').trim();

/** Evidencia sin las comillas que la rodean (Claude a veces las añade). */
const normalizarEvidencia = (s) => normalizarTexto(s).replace(/^["']+|["']+$/g, '').trim();

const hash = (s) => crypto.createHash('sha1').update(s).digest('hex');

/** Huella por id (unidad/módulo) citado en las ops que aún exista en el temario. */
function huellaDe(tem, cambios) {
  const r = {};
  for (const c of cambios || []) {
    for (const id of [c && c.unidad_id, c && c.modulo_id]) {
      if (!id || r[id]) continue;
      const f = buscarUnidad(tem, id);
      if (f) r[id] = hash([f.u.title, f.u.grammar, f.u.vocabulary].map((x) => x == null ? '' : x).join('|'));
      else {
        const m = buscarModulo(tem, id);
        if (m) r[id] = hash(m.title == null ? '' : m.title);
      }
    }
  }
  return r;
}

function ignoradaVigente(tem, ign) {
  const h = (ign && ign.huella) || {};
  const ids = Object.keys(h);
  if (!ids.length) return true;
  const ahora = huellaDe(tem, ids.map((id) => ({unidad_id: id, modulo_id: id})));
  return ids.every((id) => ahora[id] === h[id]);
}

const ignoradasVigentes = (tem, ignoradas) => (ignoradas || []).filter((i) => ignoradaVigente(tem, i));

/**
 * La sugerencia coincide con una ignorada: mismo criterio y (las dos `falta` o misma evidencia).
 * La ignorada puede llevar también `evidenciaWeb`: la del error de otro nivel que calculó la web.
 */
function coincideIgnorada(vigentes, s) {
  const ev = normalizarEvidencia(s.evidencia);
  return vigentes.some((i) => i.criterio === s.criterio
    && ((i.tipo === 'falta' && s.tipo === 'falta')
      || (ev && [i.evidencia, i.evidenciaWeb].some((e) => typeof e === 'string' && normalizarEvidencia(e) === ev))));
}

const NIVELES_MCER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

/**
 * Regla de niveles (con `nivel`): un criterio de un nivel superior nunca pide `falta`;
 * el del nivel siguiente (adelantar contenido) es como mucho `sugerencia`.
 * Devuelve la sugerencia (copia si cambia la clase) o null si se descarta.
 */
function reglaDeNivel(s, nivel) {
  const n = NIVELES_MCER.indexOf(nivel);
  const c = NIVELES_MCER.indexOf(String(s.criterio).split('-')[0]);
  if (n < 0 || c < 0 || c <= n) return s;
  if (s.tipo === 'falta') return null;
  return c === n + 1 && s.clase === 'error' ? {...s, clase: 'sugerencia'} : s;
}

/** Textos del temario donde se busca: títulos de módulo y, por unidad, title, grammar y vocabulary. */
function camposDe(tem) {
  const campos = [];
  for (const m of tem.modules || []) {
    campos.push(m.title);
    for (const u of m.units || []) campos.push(u.title, u.grammar, u.vocabulary);
  }
  return campos.filter((c) => c != null && c !== '').map(String);
}

/** Quita sugerencias no verificables. No muta. Errores primero, luego sugerencias. */
function filtrarRevision(tem, rev, puntos, ignoradas, nivel) {
  const textos = [tem.title, tem.subtitle, tem.intro, ...camposDe(tem)].map(normalizarTexto);
  const vigentes = ignoradasVigentes(tem, ignoradas);
  const lista = (rev && rev.sugerencias) || [];
  const buenas = lista.map((s) => (s && puntos.has(s.criterio) ? reglaDeNivel(s, nivel) : s)).filter((s) => {
    if (!s || !puntos.has(s.criterio)) return false;
    if (s.clase !== 'error' && s.clase !== 'sugerencia') return false;
    const ev = normalizarEvidencia(s.evidencia);
    if (!ev) { if (s.tipo !== 'falta') return false; }
    else if (!textos.some((t) => t.includes(ev))) return false;
    return !coincideIgnorada(vigentes, s);
  });
  const out = copia(rev);
  const res = buenas.map((s) => copia(s));
  out.sugerencias = erroresPrimero(res);
  return {rev: out, descartadas: lista.length - buenas.length};
}

const erroresPrimero = (l) => [...l.filter((s) => s.clase === 'error'), ...l.filter((s) => s.clase !== 'error')];

/** Palabra o frase completa (límite Unicode a los dos lados), sobre texto normalizado. */
// una palabra que acaba en 3+ letras también casa en plural (routine → routines, class → classes);
// con 1–2 letras no: `many a` no debe casar con «as many as».
// Sin una regex por palabra: compilar ~1500 regex Unicode tarda segundos; indexOf + un test por borde no.
const RE_ALNUM = /[\p{L}\p{N}]/u;
const RE_PLURAL = /\p{L}{3}$/u;
const esAlnum = (ch) => ch !== undefined && ch !== '' && RE_ALNUM.test(ch);
/** Carácter completo (par sustituto incluido) antes/después de la posición. */
const antes = (t, i) => {
  if (i <= 0) return '';
  const bajo = i >= 2 && /[\udc00-\udfff]/.test(t[i - 1]); // segunda mitad de un par sustituto
  return bajo ? t.slice(i - 2, i) : t[i - 1];
};
const despues = (t, j) => (j < t.length ? String.fromCodePoint(t.codePointAt(j)) : '');
const reDePalabra = (p) => {
  if (!p) return {test: () => false}; // sin palabra no hay nada que buscar (indexOf('') no avanza)
  const plural = RE_PLURAL.test(p);
  return {
    test(t) {
      for (let i = t.indexOf(p); i >= 0; i = t.indexOf(p, i + 1)) {
        if (esAlnum(antes(t, i))) continue;
        let j = i + p.length;
        if (esAlnum(despues(t, j)) && plural) {
          if (t.startsWith('es', j) && !esAlnum(despues(t, j + 2))) j += 2;
          else if (t[j] === 's' && !esAlnum(despues(t, j + 1))) j += 1;
        }
        if (!esAlnum(despues(t, j))) return true;
      }
      return false;
    },
  };
};

/**
 * Errores objetivos por palabras clave. `senales`/`puntos`: los de todos los niveles.
 * faltas: puntos de `nivel` con señales y ninguna presente.
 * otroNivel: puntos de gramática (G) de nivel ≥ nivel+2 con alguna palabra presente (la primera, y el campo original donde casó).
 * conSenales: ids con señales (para que `fijarErrores` sepa qué faltas de Claude puede descartar).
 * Orden: el de `puntos` (el de la lista). No muta.
 */
function cobertura(tem, senales, puntos, nivel) {
  const campos = camposDe(tem).map((c) => ({orig: c, norm: normalizarTexto(c)}));
  const sen = senales || new Map();
  const n = NIVELES_MCER.indexOf(nivel);
  const faltas = [];
  const otroNivel = [];
  const ids = [...new Set([...(puntos || new Map()).keys(), ...sen.keys()])];
  for (const id of ids) {
    const palabras = sen.get(id);
    if (!palabras || !palabras.length) continue;
    const nivelId = String(id).split('-')[0];
    const c = NIVELES_MCER.indexOf(nivelId);
    const esFalta = nivelId === nivel;
    // Otro nivel solo con gramática: los temas (V) y destrezas (P) se repiten entre niveles.
    const esOtro = n >= 0 && c >= n + 2 && /-G\d+$/.test(id);
    if (!esFalta && !esOtro) continue;
    let hallada = null;
    for (const p of palabras) {
      const np = normalizarTexto(p);
      if (!np) continue;
      const re = reDePalabra(np);
      const campo = campos.find((f) => re.test(f.norm));
      if (campo) { hallada = {palabra: p, evidencia: campo.orig}; break; }
    }
    const texto = puntos && puntos.has(id) ? puntos.get(id) : '';
    if (esFalta && !hallada) faltas.push({criterio: id, texto, palabras: [...palabras]});
    else if (esOtro && hallada) otroNivel.push({criterio: id, texto, ...hallada});
  }
  return {faltas, otroNivel, conSenales: [...sen.keys()].filter((id) => (sen.get(id) || []).length)};
}

/**
 * La cobertura sin los errores que la profe ignoró (vigentes), con la misma regla que las propuestas
 * creadas por el servidor: falta por criterio; otro nivel por criterio y la misma evidencia. No muta.
 */
function quitarIgnoradas(tem, cob, ignoradas) {
  const vigentes = ignoradasVigentes(tem, ignoradas);
  const c = cob || {};
  return {
    ...c,
    faltas: (c.faltas || []).filter((f) => !coincideIgnorada(vigentes, {criterio: f.criterio, tipo: 'falta', evidencia: ''})),
    otroNivel: (c.otroNivel || []).filter((o) => !coincideIgnorada(vigentes, {criterio: o.criterio, tipo: 'sobra', evidencia: o.evidencia})),
  };
}

/**
 * Mezcla la cobertura del servidor con la revisión de Claude (ya pasada por `filtrarRevision`).
 * Solo `cob` da errores: lo de Claude queda como sugerencia salvo que cubra un error del servidor.
 * No muta. Errores primero, orden estable.
 */
function fijarErrores(tem, rev, cob, ignoradas) {
  // De Claude solo cuenta el contenido: estado pendiente, sin `auto`/`evidenciaWeb` e ids `s<n>` únicos.
  const lista = ((rev && rev.sugerencias) || []).map((s) => {
    const c = {...copia(s), clase: s.clase === 'error' ? 'sugerencia' : s.clase, estado: 'pendiente'};
    delete c.auto;
    delete c.evidenciaWeb;
    return c;
  });
  const usados = new Set();
  const sinId = [];
  for (const s of lista) {
    if (/^s\d+$/.test(String(s.id)) && !usados.has(s.id)) usados.add(s.id);
    else sinId.push(s);
  }
  const faltaIds = new Set(((cob && cob.faltas) || []).map((f) => f.criterio));
  const conSenales = new Set((cob && cob.conSenales) || []);
  const sugs = lista.filter((s) => !(s.tipo === 'falta' && conSenales.has(s.criterio) && !faltaIds.has(s.criterio)));
  const descartadas = lista.length - sugs.length;
  const vigentes = ignoradasVigentes(tem, ignoradas);
  let max = 0;
  for (const id of usados) max = Math.max(max, Number(id.slice(1)));
  for (const s of sinId) s.id = 's' + (++max);
  const nuevas = [];
  const crear = (s) => {
    if (coincideIgnorada(vigentes, s)) return;
    nuevas.push({id: 's' + (++max), ...s, estado: 'pendiente', cambios: [], auto: true});
  };
  for (const f of (cob && cob.faltas) || []) {
    const s = sugs.find((x) => x.tipo === 'falta' && x.criterio === f.criterio);
    if (s) s.clase = 'error';
    else crear({tipo: 'falta', clase: 'error', criterio: f.criterio, evidencia: '', titulo: 'Falta: ' + f.texto,
      porque: 'Ninguna unidad menciona: ' + f.palabras.join(', ') + '.', donde: ''});
  }
  for (const o of (cob && cob.otroNivel) || []) {
    const s = sugs.find((x) => (x.tipo === 'sobra' || x.tipo === 'cambiar') && x.criterio === o.criterio);
    // guarda la evidencia de la web: si la profe lo ignora, se recuerda con ella (no solo con la cita de Claude)
    if (s) Object.assign(s, {clase: 'error', evidenciaWeb: o.evidencia});
    else crear({tipo: 'sobra', clase: 'error', criterio: o.criterio, evidencia: o.evidencia, titulo: 'Otro nivel: ' + o.texto,
      porque: 'Aparece «' + o.palabra + '», que es de ' + String(o.criterio).split('-')[0] + '.', donde: ''});
  }
  const out = copia(rev || {});
  out.sugerencias = erroresPrimero([...sugs, ...nuevas]);
  return {rev: out, descartadas};
}

module.exports = {reDePalabra, leerLista, normalizarTexto, huellaDe, ignoradaVigente, filtrarRevision, cobertura, quitarIgnoradas, fijarErrores, MAX_UNIDADES, normalizar, nuevoId, aplicar, aplicarTodas, vistaCambios, describirCambios, aClases, diffSync, aplicarSync};
