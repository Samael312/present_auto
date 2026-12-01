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
};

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

export const tituloConPendientes = (n) => (n ? `(${n}) Presentaciones` : 'Presentaciones');

// ---------- red ----------
/** fetch JSON; lanza Error con el mensaje en español del servidor. */
export async function api(ruta, {method = 'GET', body} = {}) {
  const opts = {method, headers: {}};
  if (method !== 'GET') {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body || {});
  }
  const r = await fetch(ruta, opts);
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
