// Modal grande para decidir una a una las propuestas de Claude (revisión CEFR o cambio pedido).
import {cuentaListo, diffPalabras, el, etiquetaSugerencia} from './comun.js';
import {confirmar, icono} from './ui.js';

const CAMPOS = [['title', 'Título'], ['grammar', 'Gramática'], ['vocabulary', 'Vocabulario']];
const SELLOS = {aplicada: 'Aplicada', ignorada: 'Ignorada'};
const ESTADO_UNIDAD = {nueva: 'Unidad nueva', quitada: 'Se quita', cambiada: 'Cambia', movida: 'Cambia de sitio'};
const ESTADO_MODULO = {nuevo: 'Módulo nuevo', quitado: 'Se quita', renombrado: 'Cambia el nombre', movido: 'Cambia de sitio'};

const CLASES = {error: 'Error', sugerencia: 'Sugerencia'};

const estadoDe = (s) => s.estado || 'pendiente';
const esError = (s) => s.clase === 'error';
const pendiente = (s) => estadoDe(s) === 'pendiente';
const decidida = (s) => Boolean(SELLOS[estadoDe(s)]);
/** Se ofrece Aplicar si la vista (sobre el temario de ahora) no da error: una pendiente, o una `no_aplicable`
 *  que vuelve a encajar (p. ej. tras deshacer) y enseña qué cambia. Así lo que se ve es lo que hace Aplicar. */
const aplicable = (s) => {
  const v = s.vista || {};
  if (v.error) return false;
  if (pendiente(s)) return true;
  return estadoDe(s) === 'no_aplicable' && Array.isArray(v.items) && v.items.length > 0;
};

/** Dos columnas: en «antes» lo quitado tachado, en «después» lo añadido subrayado. */
function columnasDiff(antes, despues) {
  const trozos = diffPalabras(antes ?? '', despues ?? '').filter((t) => t.texto);
  const a = trozos.filter((t) => t.tipo !== 'mas').map((t) => (t.tipo === 'menos' ? el('del', {}, t.texto) : t.texto));
  const d = trozos.filter((t) => t.tipo !== 'menos').map((t) => (t.tipo === 'mas' ? el('ins', {}, t.texto) : t.texto));
  return [a, d];
}

const filaCampo = (etiqueta, antes, despues) => el('div', {class: 'prop-campo'},
  el('span', {class: 'prop-etiqueta'}, etiqueta),
  el('div', {class: 'prop-col prop-antes'}, el('span', {class: 'prop-lado'}, 'Antes'), el('p', {}, ...antes)),
  el('div', {class: 'prop-col prop-despues'}, el('span', {class: 'prop-lado'}, 'Después'), el('p', {}, ...despues)));

/** Solo un lado (unidad nueva o quitada). */
const filaSola = (etiqueta, lado, texto, tachado) => el('div', {class: `prop-campo prop-solo prop-solo-${lado}`},
  el('span', {class: 'prop-etiqueta'}, etiqueta),
  el('div', {class: 'prop-col'}, el('span', {class: 'prop-lado'}, lado === 'antes' ? 'Antes' : 'Después'),
    el('p', {}, texto ? (tachado ? el('del', {}, texto) : el('ins', {}, texto)) : el('span', {class: 'suave'}, '(vacío)'))));

function tarjetaUnidad(it) {
  const base = it.despues || it.antes || {};
  const filas = [];
  if (it.estado === 'nueva') {
    for (const [k, t] of CAMPOS) filas.push(filaSola(t, 'despues', it.despues[k], false));
    filas.push(el('p', {class: 'prop-modulo'}, `En el ${it.despues.modulo || 'módulo'}`));
  } else if (it.estado === 'quitada') {
    for (const [k, t] of CAMPOS) filas.push(filaSola(t, 'antes', it.antes[k], true));
  } else {
    for (const [k, t] of CAMPOS) {
      if ((it.antes[k] ?? '') === (it.despues[k] ?? '')) continue;
      filas.push(filaCampo(t, ...columnasDiff(it.antes[k], it.despues[k])));
    }
    if ((it.antes.modulo ?? '') !== (it.despues.modulo ?? '')) {
      filas.push(el('p', {class: 'prop-modulo'}, el('del', {}, it.antes.modulo || 'Sin módulo'), ' → ', el('ins', {}, it.despues.modulo || 'Sin módulo')));
    } else if (it.estado === 'movida') {
      filas.push(el('p', {class: 'prop-modulo'}, `Se mueve dentro del ${it.despues.modulo || 'módulo'}: pasa a ser la `, el('ins', {}, `Unidad ${it.numero}`), '.'));
    }
  }
  return el('article', {class: `prop-tarjeta prop-${it.estado}`},
    el('header', {class: 'prop-tarjeta-cabeza'},
      el('strong', {}, `Unidad ${it.numero ?? ''}${base.title ? ` · ${base.title}` : ''}`),
      el('span', {class: 'prop-estado'}, ESTADO_UNIDAD[it.estado] || it.estado)),
    filas);
}

function tarjetaModulo(it) {
  const a = it.antes, d = it.despues;
  let cuerpo;
  if (it.estado === 'nuevo') cuerpo = el('p', {}, el('ins', {}, d.title || 'Sin título'), el('span', {class: 'suave'}, ` (posición ${d.pos})`));
  else if (it.estado === 'quitado') cuerpo = el('p', {}, el('del', {}, a.title || 'Sin título'));
  else if (it.estado === 'renombrado') cuerpo = filaCampo('Nombre', ...columnasDiff(a.title, d.title));
  else cuerpo = el('p', {}, `${d.title || a.title}: `, el('del', {}, `posición ${a.pos}`), ' → ', el('ins', {}, `posición ${d.pos}`));
  return el('article', {class: `prop-tarjeta prop-${it.estado}`},
    el('header', {class: 'prop-tarjeta-cabeza'},
      el('strong', {}, 'Módulo'),
      el('span', {class: 'prop-estado'}, ESTADO_MODULO[it.estado] || it.estado)),
    cuerpo);
}

/** Unidad de la propuesta que se ve ahora en la página (para «Ver en el temario»). */
function unidadVisible(s) {
  const ids = [];
  if (s.vista && Array.isArray(s.vista.items)) for (const it of s.vista.items) if (it.tipo === 'unidad' && it.id) ids.push(it.id);
  if (Array.isArray(s.cambios)) for (const c of s.cambios) if (c && typeof c.unidad_id === 'string') ids.push(c.unidad_id);
  return ids.find((id) => document.querySelector(`.tem-fila[data-unidad="${CSS.escape(id)}"]`)) || null;
}

/**
 * Abre el modal de propuestas.
 * alAplicar/alIgnorar/alAplicarTodas hacen la acción (y repintan la página); recargar() → datos frescos del mismo origen.
 */
export function abrirPropuestas({origen, datos, ro = false, alAplicar, alIgnorar, alAplicarTodas, alVer, recargar}) {
  const abridor = document.activeElement;
  let d = datos;
  // errores primero (orden estable); sin `clase` (revisión vieja, cambio pedido) queda como venía
  const todas = () => (d && Array.isArray(d.sugerencias) ? d.sugerencias.filter((s) => s && typeof s === 'object') : [])
    .map((s, k) => [s, k]).sort((a, b) => (esError(b[0]) - esError(a[0])) || a[1] - b[1]).map(([s]) => s);
  const conClases = todas().some((s) => CLASES[s.clase]);
  let soloErrores = false; // no se guarda: cada vez que se abre, todas
  const lista = () => (soloErrores ? todas().filter(esError) : todas());
  let i = Math.max(0, lista().findIndex(pendiente));
  let listo = false; // pantalla final «Listo: …»
  let ocupado = false;
  let cerrado = false;

  const titulo = origen === 'cambio' ? `Tu pedido: «${(d && d.pedido) || ''}»` : 'Revisión CEFR';
  const contador = el('span', {class: 'prop-contador'});
  const puntos = el('div', {class: 'prop-puntos'});
  const cuerpo = el('div', {class: 'prop-cuerpo'});
  const pie = el('div', {class: 'prop-pie'});
  const bCerrar = el('button', {type: 'button', class: 'prop-x', 'aria-label': 'Cerrar', onclick: () => cerrar()}, icono('cerrar'));
  const filtro = conClases ? el('label', {class: 'interruptor prop-filtro'},
    el('input', {type: 'checkbox', onchange: (e) => filtrar(e.target.checked)}), el('span', {}, 'Solo errores')) : null;
  const caja = el('div', {class: 'modal modal-grande', role: 'dialog', 'aria-modal': 'true', 'aria-label': origen === 'cambio' ? 'Propuestas del cambio pedido' : 'Propuestas de la revisión CEFR'},
    el('header', {class: 'prop-cabeza'},
      el('div', {class: 'prop-cabeza-texto'}, el('h2', {class: 'prop-origen'}, titulo), contador),
      filtro, puntos, bCerrar),
    cuerpo, pie);
  const fondo = el('div', {class: 'modal-fondo', onclick: (e) => e.target === fondo && cerrar()}, caja);

  const arriba = () => [...document.querySelectorAll('.modal-fondo')].pop() === fondo;
  const mover = (n) => {
    const total = lista().length;
    listo = false;
    if (!total) return pintar(); // «Solo errores» sin errores: el aviso de lista vacía
    i = Math.min(total - 1, Math.max(0, n));
    pintar();
  };
  /** «Solo errores»: se queda en la misma propuesta si sigue a la vista; si no, la primera pendiente. */
  const filtrar = (si) => {
    const actual = lista()[i];
    soloErrores = si;
    const sugs = lista();
    const idx = actual ? sugs.indexOf(actual) : -1;
    i = idx >= 0 ? idx : Math.max(0, sugs.findIndex(pendiente));
    listo = false;
    pintar();
  };

  async function hacer(fn, id) {
    if (ocupado) return;
    ocupado = true;
    caja.classList.add('ocupado');
    pintarPie();
    try {
      await fn();
      d = await recargar();
      if (cerrado) return;
      const sugs = lista();
      const idx = sugs.findIndex((s) => s.id === id);
      if (idx >= 0) i = idx;
      const actual = sugs[i];
      // decidida → a la siguiente pendiente (o la pantalla final); si ya no se puede aplicar, se queda para verlo
      if (id && actual && decidida(actual)) {
        const despues = sugs.findIndex((s, k) => k > i && pendiente(s));
        const antes = sugs.findIndex(pendiente);
        if (despues >= 0) i = despues;
        else if (antes >= 0) i = antes;
        else listo = true;
      }
      if (!id && !sugs.some(pendiente)) listo = true;
    } catch {
      // el error ya lo enseñó quien hizo la acción
    } finally {
      ocupado = false;
      caja.classList.remove('ocupado');
      if (!cerrado) pintar();
    }
  }

  function pintarPuntos() {
    const sugs = lista();
    puntos.replaceChildren(...sugs.map((s, k) => el('button', {
      type: 'button',
      class: `prop-punto punto-${estadoDe(s)}${esError(s) ? ' punto-error' : ''}${k === i && !listo ? ' actual' : ''}`,
      'aria-label': `Propuesta ${k + 1}${CLASES[s.clase] ? ` (${CLASES[s.clase].toLowerCase()})` : ''}: ${SELLOS[estadoDe(s)] || (estadoDe(s) === 'no_aplicable' ? 'ya no se puede aplicar' : 'pendiente')}`,
      'aria-current': k === i && !listo ? 'true' : null,
      onclick: () => mover(k),
    })));
  }

  function pintarPie() {
    const sugs = lista();
    const s = sugs[i];
    const nav = (texto, n, attrs = {}) => el('button', {type: 'button', class: 'prop-nav', disabled: ocupado || n < 0 || n >= sugs.length, onclick: () => mover(n), ...attrs}, texto);
    if (listo) {
      pie.replaceChildren(el('div', {class: 'prop-pie-centro'}, el('button', {type: 'button', class: 'primario', onclick: () => cerrar()}, 'Cerrar')));
      return;
    }
    const decidir = [];
    if (s && !ro && !decidida(s)) {
      decidir.push(el('button', {type: 'button', disabled: ocupado, onclick: () => hacer(() => alIgnorar(s.id), s.id)}, 'Ignorar'));
      if (aplicable(s)) decidir.push(el('button', {type: 'button', class: 'primario', disabled: ocupado, onclick: () => hacer(() => alAplicar(s.id), s.id)}, 'Aplicar'));
    }
    const nPend = todas().filter(pendiente).length;
    // con «Solo errores» no se ofrece: aplicaría también las sugerencias que el filtro oculta
    const bTodas = !ro && !soloErrores && nPend > 1 ? el('button', {type: 'button', class: 'mini prop-todas', disabled: ocupado, onclick: async () => {
      const si = await confirmar({titulo: `¿Aplicar las ${nPend} propuestas pendientes?`, texto: 'Se aplican en orden. Las que ya no se puedan aplicar se quedan marcadas y el resto sigue. Luego puedes deshacerlo todo de una vez.', si: 'Aplicar todas'});
      if (si) await hacer(() => alAplicarTodas(), null);
    }}, 'Aplicar todas las pendientes') : null;
    pie.replaceChildren(
      nav('← Anterior', i - 1),
      el('div', {class: 'prop-pie-centro'}, ...decidir, bTodas),
      nav('Siguiente →', i + 1));
  }

  function pintarCuerpo() {
    const sugs = lista();
    if (listo) {
      const {aplicadas: ap, ignoradas: ig, noAplicables: no, ocultas} = cuentaListo(todas(), soloErrores); // de todas, no solo las filtradas
      cuerpo.replaceChildren(el('div', {class: 'prop-listo'},
        el('p', {class: 'prop-listo-titulo'}, `Listo: ${ap} ${ap === 1 ? 'aplicada' : 'aplicadas'}, ${ig} ${ig === 1 ? 'ignorada' : 'ignoradas'}.`),
        no ? el('p', {class: 'suave'}, `${no} ya no se ${no === 1 ? 'podía' : 'podían'} aplicar.`) : null,
        ocultas ? el('p', {class: 'suave'}, `Quedan ${ocultas} ${ocultas === 1 ? 'sugerencia pendiente' : 'sugerencias pendientes'} (ocultas por «Solo errores»).`) : null,
        el('button', {type: 'button', class: 'mini', onclick: () => mover(0)}, 'Volver a verlas')));
      return;
    }
    const s = sugs[i];
    if (!s) {
      cuerpo.replaceChildren(el('p', {class: 'suave'}, soloErrores ? 'Ninguna propuesta es un error.' : 'No hay propuestas.'));
      return;
    }
    const estado = estadoDe(s);
    const v = s.vista || {};
    const items = Array.isArray(v.items) ? v.items : [];
    const tarjetas = items.map((it) => (it.tipo === 'modulo' ? tarjetaModulo(it) : tarjetaUnidad(it)));
    const frases = Array.isArray(s.descripcion) && s.descripcion.length ? el('ul', {class: 'sug-pasos'}, s.descripcion.map((x) => el('li', {}, x))) : null;
    let detalle;
    if (estado === 'aplicada') detalle = frases; // la vista se calcula sobre el temario de ahora: ya no dice nada
    else if (!decidida(s) && !aplicable(s)) {
      detalle = [el('div', {class: 'aviso'}, el('strong', {}, 'Ya no se puede aplicar'), v.error ? el('span', {}, v.error.replace(/^Ya no se puede aplicar:\s*/, '')) : null), frases];
    } else detalle = tarjetas.length ? tarjetas : frases;
    const unidad = unidadVisible(s);
    cuerpo.replaceChildren(
      el('div', {class: 'prop-titular'},
        el('span', {class: `prop-chip sug-${s.tipo}`}, etiquetaSugerencia(s.tipo)),
        CLASES[s.clase] ? el('span', {class: `prop-chip prop-clase clase-${s.clase}`}, CLASES[s.clase]) : null,
        el('h3', {}, s.titulo || ''),
        SELLOS[estado] ? el('span', {class: `fase prop-sello fase-${estado === 'aplicada' ? 'listo' : 'en_cola'}`}, SELLOS[estado]) : null),
      s.porque ? el('p', {}, el('strong', {}, 'Por qué: '), s.porque) : null,
      // texto, nunca HTML: el() mete las cadenas como nodos de texto
      s.criterio ? el('p', {class: 'prop-criterio'}, el('strong', {}, 'Criterio: '), el('span', {class: 'prop-criterio-id'}, String(s.criterio)),
        s.criterioTexto ? ` · ${s.criterioTexto}` : null) : null,
      s.evidencia ? el('p', {class: 'prop-prueba'}, el('strong', {}, 'Prueba: '), `«${s.evidencia}»`) : null,
      s.donde || unidad ? el('div', {class: 'prop-donde'},
        s.donde ? el('p', {}, el('strong', {}, 'Dónde: '), s.donde) : el('span'),
        unidad ? el('button', {type: 'button', class: 'mini', onclick: () => {
          cerrar(false);
          alVer(unidad);
        }}, 'Ver en el temario') : null) : null,
      el('div', {class: 'prop-detalle'}, detalle));
    cuerpo.scrollTop = 0;
  }

  function pintar() {
    const sugs = lista();
    contador.textContent = sugs.length ? (listo ? `${sugs.length} ${sugs.length === 1 ? 'propuesta' : 'propuestas'}` : `Propuesta ${i + 1} de ${sugs.length}`) : '';
    pintarPuntos();
    pintarCuerpo();
    pintarPie();
  }

  const enCampo = (t) => t && t.type !== 'checkbox' && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
  const tecla = (e) => {
    if (!arriba()) return; // hay una confirmación encima
    if (e.key === 'Escape') {
      e.preventDefault();
      cerrar();
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !enCampo(e.target) && !ocupado) {
      e.preventDefault();
      mover(i + (e.key === 'ArrowRight' ? 1 : -1));
    } else if (e.key === 'Tab') {
      const f = [...caja.querySelectorAll('button:not([disabled]), a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')];
      if (!f.length) return;
      const primero = f[0], ultimo = f[f.length - 1];
      if (!caja.contains(document.activeElement)) {
        e.preventDefault();
        primero.focus();
      } else if (e.shiftKey && document.activeElement === primero) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault();
        primero.focus();
      }
    }
  };

  function cerrar(devolverFoco = true) {
    if (cerrado) return;
    cerrado = true;
    document.removeEventListener('keydown', tecla);
    fondo.classList.add('saliendo');
    setTimeout(() => fondo.remove(), 200);
    if (!devolverFoco) return;
    // la página pudo repintarse: si el botón ya no está, el «Ver propuestas» nuevo del mismo origen
    const destino = abridor && abridor.isConnected ? abridor : document.querySelector(`[data-propuestas="${origen}"]`);
    if (destino) destino.focus();
  }

  document.addEventListener('keydown', tecla);
  document.body.append(fondo);
  pintar();
  bCerrar.focus();
  return {cerrar};
}
