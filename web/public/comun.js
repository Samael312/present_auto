// Utilidades del navegador. Las funciones puras (sin DOM ni red) se prueban en web/front.test.ts.

export const ESTADOS_EN_CURSO = ['estructurando', 'planificando', 'exportando'];

/** Formatos que acepta cada subida. */
export const ACEPTA = {
  mejorar: '.pptx,.pdf',
  plantilla: '.pptx,.potx',
  guion: '.md,.txt,.docx,.pdf',
  esquema: '.md,.txt,.docx,.pdf',
};

const TEXTOS = {
  nueva: 'Sin empezar',
  estructurando: 'Claude está pensando la estructura…',
  estructura: 'Revisa la estructura propuesta',
  planificando: 'Claude está preparando las diapositivas…',
  revision: 'Revisa el preview',
  exportando: 'Exportando el PDF…',
  listo: 'Lista para descargar',
  error: 'Algo falló',
  necesita_accion: 'Claude necesita algo de ti',
  interrumpido: 'Se cortó a la mitad',
  en_cola: 'En cola: empieza en cuanto termine lo de ahora',
  generando: 'Claude está escribiendo el temario…',
  cambiando: 'Claude está cambiando el temario…',
  revisando: 'Claude está revisando el temario con el MCER…',
};

// ---------- temarios ----------
export const NIVELES = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
/** Fases en las que Claude trabaja en un temario. */
export const FASES_TEMARIO_EN_CURSO = ['generando', 'cambiando', 'revisando'];
/** Máximo de unidades de un temario en el navegador; igual que MAX_UNIDADES de web/temarios.js (servidor). */
export const MAX_UNIDADES = 40;

/** "A2 · Adultos" (ficha de la lista o temario guardado). */
export function textoNivel(t) {
  const nivel = t.nivel || t.level;
  const variante = t.variante || t.variant;
  if (!nivel) return 'Sin nivel';
  return variante ? `${nivel} · ${variante}` : nivel;
}

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/** "6 módulos · 22 unidades" (ficha de la lista o temario guardado). */
export function resumenTemario(t) {
  const mods = Array.isArray(t.modules) ? t.modules : null;
  const m = mods ? mods.length : Number(t.modulos) || 0;
  const u = mods ? mods.reduce((s, x) => s + (Array.isArray(x.units) ? x.units.length : 0), 0) : Number(t.unidades) || 0;
  return `${plural(m, 'módulo', 'módulos')} · ${plural(u, 'unidad', 'unidades')}`;
}

/** Por cada nivel menor que `nivel`: el temario más reciente de ese nivel (o null). Solo cuentan los que tienen contenido. */
export function basesPorDefecto(lista, nivel) {
  const out = {};
  for (const n of NIVELES.slice(0, Math.max(0, NIVELES.indexOf(nivel)))) {
    const de = lista.filter((t) => t.nivel === n && t.modulos > 0).sort((a, b) => String(b.actualizado).localeCompare(String(a.actualizado)));
    out[n] = de.length ? de[0].nombre : null;
  }
  return out;
}

/** Hay que pedir la variante si ya existe un temario de ese nivel sin variante. */
export const variantePedida = (lista, nivel) => lista.some((t) => t.nivel === nivel && !t.variante);

/** Una línea por cambio del temario que llega al curso (Ver cambios). */
export function textoCambioSync(c) {
  const de = (it) => `Clase ${it ? it.class : c.clase} «${it ? it.topic : ''}»`;
  if (c.tipo === 'nueva') return `Nueva: ${de(c.despues)}`;
  if (c.tipo === 'quitada') return `Quitada: ${de(c.antes)}`;
  const a = c.antes || {};
  const d = c.despues || {};
  const que = [];
  if (a.class !== d.class) que.push(`número ${a.class} → ${d.class}`);
  if (a.topic !== d.topic) que.push('tema');
  if (a.notes !== d.notes) que.push('gramática o vocabulario');
  if (a.group !== d.group) que.push('módulo');
  return `Cambiada: ${de(a)}${que.length ? ` (${que.join(', ')})` : ''}`;
}

/** Qué falta para poder guardar el temario (texto para la profe) o null si está bien. */
export function faltaEnTemario(t) {
  const vacio = (x) => !String(x == null ? '' : x).trim();
  if (vacio(t.title)) return 'Falta el título del temario.';
  if (vacio(t.subtitle)) return 'Falta el subtítulo del temario.';
  const mods = Array.isArray(t.modules) ? t.modules : [];
  let n = 0;
  for (const [i, m] of mods.entries()) {
    if (vacio(m.title)) return `El módulo ${i + 1} no tiene título.`;
    for (const u of Array.isArray(m.units) ? m.units : []) {
      n += 1;
      if (vacio(u.title)) return `La unidad ${n} no tiene título.`;
    }
  }
  if (!n) return 'El temario necesita al menos una unidad.';
  return n > MAX_UNIDADES ? `Un temario puede tener como máximo ${MAX_UNIDADES} unidades.` : null;
}

/** Lo que manda "Guardar": lo editable más el `updated` que cargó (el servidor rechaza si ya no es el de ahora). */
export const cuerpoTemario = (w) => ({title: w.title, subtitle: w.subtitle, intro: w.intro, modules: w.modules, updated: w.updated});

/** Tras guardar, la copia editable pasa a ser de la versión nueva (así repintar no la toma por un cambio de Claude). */
export function trasGuardarTemario(w, r) {
  if (r && r.temario && typeof r.temario.updated === 'string') w.updated = r.temario.updated;
  return w;
}

const SUGERENCIAS = {falta: '+ Falta', sobra: '− Sobra', cambiar: '~ Cambiar', reorganizar: '⇅ Reorganizar'};
export const etiquetaSugerencia = (tipo) => SUGERENCIAS[tipo] || 'Sugerencia';

/** Errores y sugerencias pendientes de una revisión; null si ninguna trae `clase` (revisión vieja). */
export function cuentaClases(sugs) {
  const lista = Array.isArray(sugs) ? sugs.filter((s) => s && typeof s === 'object') : [];
  if (!lista.some((s) => s.clase === 'error' || s.clase === 'sugerencia')) return null;
  const pend = lista.filter((s) => (s.estado || 'pendiente') === 'pendiente');
  return {errores: pend.filter((s) => s.clase === 'error').length, sugerencias: pend.filter((s) => s.clase === 'sugerencia').length};
}

/** Cuentas de la pantalla «Listo» del modal: siempre sobre la lista completa; `ocultas` = sugerencias pendientes
 *  que esconde «Solo errores» (0 sin el filtro). */
export function cuentaListo(sugs, soloErrores = false) {
  const lista = Array.isArray(sugs) ? sugs.filter((s) => s && typeof s === 'object') : [];
  const n = (e) => lista.filter((s) => (s.estado || 'pendiente') === e).length;
  return {aplicadas: n('aplicada'), ignoradas: n('ignorada'), noAplicables: n('no_aplicable'),
    ocultas: soloErrores ? lista.filter((s) => s.clase !== 'error' && (s.estado || 'pendiente') === 'pendiente').length : 0};
}

/** En qué etapa (Estructura → Preview → Exportar → Lista) está una fase. */
export function etapaDeFase(fase) {
  if (['nueva', 'estructurando', 'estructura'].includes(fase)) return 'estructura';
  if (['planificando', 'revision'].includes(fase)) return 'preview';
  if (fase === 'exportando') return 'exportar';
  if (fase === 'listo') return 'listo';
  return 'estructura';
}

export const textoDeFase = (fase) => TEXTOS[fase] || 'Estado desconocido';

/** Botones visibles para una fase. preview: si ya existe la hoja de preview. */
export function botonesDeFase(fase, {preview = true} = {}) {
  if (fase === 'estructura') return ['aprobar', 'cambios'];
  if (fase === 'revision') return preview ? ['aprobar', 'cambios'] : ['preview', 'cambios'];
  if (fase === 'listo') return ['pdf', 'pptx', 'carpeta', 'cambios'];
  if (['error', 'interrumpido', 'necesita_accion'].includes(fase)) return ['reintentar'];
  if (ESTADOS_EN_CURSO.includes(fase) || fase === 'en_cola') return ['cancelar'];
  return [];
}

export function mb(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Milisegundos → "m:ss" (o "h:mm:ss"). */
export function reloj(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Tipo de una línea del registro, para colorearla. */
export function tipoDeLinea(l) {
  const t = String(l || '').trim();
  if (/^==.*==$/.test(t)) return 'paso';
  if (/^!|FALLO|^Error|Traceback/i.test(t)) return 'error';
  if (/^Aviso:|^Permiso denegado/.test(t)) return 'aviso';
  if (/^>/.test(t)) return 'claude';
  return 'motor';
}

/** Fases en las que la profe tiene que hacer algo. */
export const FASES_PENDIENTES = ['estructura', 'revision', 'necesita_accion', 'error', 'interrumpido'];

/** Agrupa clases seguidas con el mismo módulo (`clave`): [{grupo, filas: [{item, i}]}]. */
export function agrupar(items, clave = 'group') {
  const out = [];
  items.forEach((item, i) => {
    const grupo = item[clave] || '';
    const ult = out[out.length - 1];
    if (ult && ult.grupo === grupo) ult.filas.push({item, i});
    else out.push({grupo, filas: [{item, i}]});
  });
  return out;
}

/** Mis presentaciones: cada curso lleva dentro sus clases; las clases sueltas de un curso borrado quedan fuera. */
export function carpetas(lista) {
  const cursos = new Set(lista.filter((d) => d.tipo === 'curso').map((d) => d.nombre));
  return lista
    .filter((d) => !(d.curso && cursos.has(d.curso) && d.tipo !== 'curso'))
    .map((d) => (d.tipo === 'curso' ? {...d, clases: lista.filter((x) => x.curso === d.nombre && x.tipo !== 'curso')} : d));
}

/** Cuántas clases de un curso están listas, esperan a la profe o se están haciendo. */
export function resumenCurso(clases) {
  return {
    total: clases.length,
    listas: clases.filter((c) => c.fase === 'listo').length,
    pendientes: clases.filter((c) => FASES_PENDIENTES.includes(c.fase)).length,
    trabajando: clases.filter((c) => ESTADOS_EN_CURSO.includes(c.fase) || c.fase === 'en_cola').length,
  };
}

/** Presentaciones que existen de verdad en un curso (lo que "todo" movería a la papelera). */
export const presentacionesDe = (clases) => clases.filter((c) => c.fase !== 'nueva').length;

export const tituloConPendientes = (n) => (n ? `(${n}) Presentaciones` : 'Presentaciones');

/** Textos del diálogo de eliminar (puro). curso: nombre del curso si el deck es una clase. */
export function textosEliminar({tipo, titulo, clases = 0, curso = null}) {
  if (tipo === 'temario') {
    return {
      titulo: `¿Eliminar el temario «${titulo}»?`,
      texto: 'Va a la papelera. Puedes recuperarlo desde allí. Los cursos hechos con él no cambian.',
      opciones: [{valor: true, texto: 'Eliminar', clase: 'peligro'}],
    };
  }
  if (tipo === 'curso') {
    return {
      titulo: `¿Eliminar el curso «${titulo}»?`,
      texto: 'Va a la papelera. Puedes recuperarlo desde allí.',
      opciones: [
        {valor: 'solo', texto: 'Solo el curso (las clases quedan sueltas)'},
        {valor: 'todo', texto: `Curso y sus ${clases} presentaciones`, clase: 'peligro'},
      ],
    };
  }
  return {
    titulo: `¿Eliminar «${titulo}»?`,
    texto: 'Va a la papelera. Puedes recuperarla desde allí.' + (curso ? ' La clase seguirá en el curso para volver a generarla.' : ''),
    opciones: [{valor: true, texto: 'Eliminar', clase: 'peligro'}],
  };
}

// ---------- estilos por nivel ----------
// Vista previa mientras se arrastra el selector: repite web/estilos.js (servidor); front.test.ts comprueba que dan lo mismo.
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;
export const esColorHex = (v) => typeof v === 'string' && HEX_COLOR.test(v);
const rgbDe = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hexDe = (cs) => `#${cs.map((c) => c.toString(16).toUpperCase().padStart(2, '0')).join('')}`;
const mezclarColor = (h, destino, p) => hexDe(rgbDe(h).map((c) => Math.floor((c * (100 - p) + destino * p + 50) / 100)));
const linealDe = (c) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const contrasteConBlanco = (h) => {
  const [r, g, b] = rgbDe(h);
  return 1.05 / (0.2126 * linealDe(r) + 0.7152 * linealDe(g) + 0.0722 * linealDe(b) + 0.05);
};
/** El principal oscurecido en pasos de 5 % hasta que el texto blanco llegue a 4.5:1. */
export function corregirPrincipal(h) {
  const H = h.toUpperCase();
  if (contrasteConBlanco(H) >= 4.5) return H;
  for (let k = 1; k <= 20; k++) {
    const d = mezclarColor(H, 0, 5 * k);
    if (contrasteConBlanco(d) >= 4.5) return d;
  }
  return '#000000';
}

/** Paleta efectiva con un principal propio (o la paleta tal cual) y si el color se corrigió. */
export function paletaConPrincipal(paleta, principal) {
  const p = JSON.parse(JSON.stringify(paleta));
  if (!esColorHex(principal) || principal.toUpperCase() === String(paleta.principal).toUpperCase()) return {paleta: p, corregido: false};
  const P = principal.toUpperCase();
  const fijo = corregirPrincipal(P);
  Object.assign(p, {principal: fijo, oscuro: mezclarColor(fijo, 0, 25), claro: mezclarColor(fijo, 255, 30), tinte50: mezclarColor(fijo, 255, 92), tinte100: mezclarColor(fijo, 255, 80)});
  delete p.word;
  return {paleta: p, corregido: fijo !== P};
}

/** Colores del Word ({banda, titulo, zebra, borde}, con #) de una paleta efectiva. */
export function coloresDelWord(p) {
  const w = p.word && typeof p.word === 'object' ? p.word : {banda: p.oscuro.slice(1), titulo: p.tinte100.slice(1), zebra: p.tinte50.slice(1), borde: p.tinte100.slice(1)};
  return {banda: `#${w.banda}`, titulo: `#${w.titulo}`, zebra: `#${w.zebra}`, borde: `#${w.borde}`};
}

export const textoViejos = (n) => `${n} ${n === 1 ? 'archivo' : 'archivos'} con colores viejos`;
export const textoConfirmarAplicar = (n) => (n === 1 ? 'Se volverá a exportar 1 archivo en segundo plano.' : `Se volverán a exportar ${n} archivos en segundo plano.`);
/** Lo que dice el aviso tras «Aplicar a todo». */
export function textoAplicado({encolados = 0, saltados = 0} = {}) {
  const partes = [encolados === 1 ? 'Puse 1 archivo en la cola.' : `Puse ${encolados} archivos en la cola.`];
  if (saltados) partes.push(saltados === 1 ? '1 no se pudo poner en la cola ahora.' : `${saltados} no se pudieron poner en la cola ahora.`);
  return partes.join(' ');
}

/**
 * Orden de las respuestas de GET frente a los guardados. pedir() da un número al enviar el GET; trasGuardar() se llama
 * cuando acaba un PUT; vale(n) dice si la respuesta n se puede usar: no si se pidió antes del último guardado
 * (trae datos viejos) ni si ya se usó una respuesta pedida después (llegó fuera de orden).
 */
export function ordenRespuestas() {
  let siguiente = 0;
  let corte = 0;
  let ultima = -1;
  return {
    pedir: () => siguiente++,
    trasGuardar: () => {
      corte = siguiente;
    },
    vale(n) {
      if (n < corte || n < ultima) return false;
      ultima = n;
      return true;
    },
  };
}

// ---------- red ----------
/** fetch JSON; lanza Error con el mensaje en español del servidor. */
export async function api(ruta, {method = 'GET', body} = {}) {
  const opts = {method, headers: {}};
  if (method !== 'GET') {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body || {});
  }
  let r;
  try {
    r = await fetch(ruta, opts);
  } catch {
    throw new Error('No hay conexión con el servidor.');
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(j.error || `Error ${r.status}`);
    e.status = r.status;
    e.faltantes = j.faltantes;
    throw e;
  }
  return j;
}

/** Sube un archivo con progreso (onPct 0–100) y devuelve la ruta en media/input. */
export function subir(archivo, onPct = () => {}) {
  const ext = archivo.name.split('.').pop().toLowerCase();
  const q = `ext=${encodeURIComponent(ext)}&nombre=${encodeURIComponent(archivo.name)}`;
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `/api/subidas?${q}`);
    x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.upload.onprogress = (e) => e.lengthComputable && onPct(Math.round((e.loaded / e.total) * 100));
    x.onload = () => {
      let j = {};
      try {
        j = JSON.parse(x.responseText);
      } catch {
        /* respuesta vacía */
      }
      if (x.status === 200 && j.archivo) resolve(j.archivo);
      else reject(new Error(j.error || `No pude subir ${archivo.name}.`));
    };
    x.onerror = () => reject(new Error(`No pude subir ${archivo.name}: se cortó la conexión.`));
    x.send(archivo);
  });
}

/** Escucha los eventos de un trabajo. onEvento(ev); devuelve una función para cortar. */
export function escuchar(id, onEvento) {
  const es = new EventSource(`/api/trabajos/${encodeURIComponent(id)}/eventos`);
  es.onmessage = (m) => {
    let ev;
    try {
      ev = JSON.parse(m.data);
    } catch {
      return;
    }
    onEvento(ev);
    if (ev.type === 'fin') es.close();
  };
  es.onerror = () => {
    es.close();
    onEvento({type: 'fin', ok: true, desconectado: true});
  };
  return () => es.close();
}

// ---------- DOM (solo textContent: nunca HTML con datos) ----------
export function el(tag, attrs = {}, ...hijos) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'text') n.textContent = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const h of hijos.flat()) if (h !== null && h !== undefined && h !== false) n.append(typeof h === 'string' ? document.createTextNode(h) : h);
  return n;
}

export const ir = (hash) => {
  location.hash = hash;
};

// Diff palabra a palabra (LCS por tokens). Devuelve [{tipo:'igual'|'mas'|'menos', texto}].
const tokensDe = (s) => {
  const t = s.match(/\S+\s*/g) || [];
  const lead = s.match(/^\s*/)[0];
  if (!t.length) return s ? [s] : [];
  t[0] = lead + t[0];
  return t;
};

export const diffPalabras = (antes, despues) => {
  if (antes.length + despues.length > 6000) return [{tipo: 'menos', texto: antes}, {tipo: 'mas', texto: despues}];
  const a = tokensDe(antes), b = tokensDe(despues);
  const n = a.length, m = b.length;
  const L = Array.from({length: n + 1}, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  }
  const out = [];
  const push = (tipo, texto) => {
    const ult = out[out.length - 1];
    if (ult && ult.tipo === tipo) ult.texto += texto;
    else out.push({tipo, texto});
  };
  let i = 0, j = 0, menos = '', mas = '';
  const vaciar = () => {
    if (menos) push('menos', menos);
    if (mas) push('mas', mas);
    menos = '';
    mas = '';
  };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      vaciar();
      push('igual', a[i]);
      i++; j++;
    } else if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) mas += b[j++];
    else menos += a[i++];
  }
  vaciar();
  return out;
};

/** ¿Estaba el menú lateral plegado? Lee `menuPlegado` del almacenamiento (o null / roto → false). */
export const menuPlegadoGuardado = (almacen) => {
  try {
    return almacen?.getItem('menuPlegado') === '1';
  } catch {
    return false;
  }
};
export const guardarMenuPlegado = (almacen, plegado) => {
  try {
    if (plegado) almacen?.setItem('menuPlegado', '1');
    else almacen?.removeItem('menuPlegado');
  } catch {
    /* sin almacenamiento: solo esta visita */
  }
};

/** Texto del botón y valor de `aria-expanded` según si el menú está plegado. */
export const estadoMenu = (plegado) => ({texto: plegado ? 'Desplegar menú' : 'Plegar menú', expandido: String(!plegado)});

/** Qué ficha guarda la tarjeta tras una respuesta del servidor. Solo las cuentas (soloCuentas, sondeo) dejan
 *  paleta y principal como estaban; si no, siempre la última guardada (aunque la profe arrastre el color). */
export function fichaTrasRespuesta(ficha, f, soloCuentas) {
  return soloCuentas && ficha ? {...ficha, viejos: f.viejos, total: f.total} : f;
}
