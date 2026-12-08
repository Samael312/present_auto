// Componentes de la interfaz: progreso, registro, zona de subida, visor, avisos flotantes y confirmación.
import {el, mb, reloj, tipoDeLinea} from './comun.js';

// ---------- iconos (SVG en línea, trazo) ----------
const RUTAS = {
  mejorar: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4',
  tema: 'M5 5h14M5 10h14M5 15h9',
  guion: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  curso: 'M4 6h7v13H4zM13 6h7v13h-7zM7.5 9.5h0M16.5 9.5h0',
  mis: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z',
  carpeta: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  subir: 'M12 16V5M7 10l5-5 5 5M5 19h14',
  luna: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z',
  sol: 'M12 4v2M12 18v2M4 12h2M18 12h2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  copiar: 'M9 9h10v11H9zM5 15V4h10',
  cerrar: 'M6 6l12 12M18 6L6 18',
  izq: 'M15 5l-7 7 7 7',
  der: 'M9 5l7 7-7 7',
};
export function icono(nombre, clase = 'icono') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', clase);
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', RUTAS[nombre] || '');
  svg.append(p);
  return svg;
}

// ---------- avisos flotantes ----------
export function toast(texto, tipo = 'info') {
  let pila = document.getElementById('toasts');
  if (!pila) {
    pila = el('div', {id: 'toasts', class: 'toasts', 'aria-live': 'polite'});
    document.body.append(pila);
  }
  const t = el('div', {class: `toast toast-${tipo}`, role: tipo === 'error' ? 'alert' : 'status'}, texto);
  pila.append(t);
  setTimeout(() => {
    t.classList.add('saliendo');
    setTimeout(() => t.remove(), 300);
  }, tipo === 'error' ? 9000 : 4000);
}

// ---------- confirmación (sin diálogos del navegador) ----------
/** Con `opciones: [{valor, texto, clase?}]` pinta un botón por opción y devuelve el valor elegido (o false). */
/** `seguro: true` pone el foco en «Volver» (para lo que no se deshace). Tab no sale del diálogo y al cerrar el foco
 *  vuelve a donde estaba. */
export function confirmar({titulo, texto, si = 'Sí', no = 'Volver', opciones = null, seguro = false}) {
  return new Promise((resolve) => {
    const antes = document.activeElement;
    const cerrar = (v) => {
      fondo.classList.add('saliendo');
      setTimeout(() => fondo.remove(), 200);
      document.removeEventListener('keydown', tecla);
      if (antes && antes.isConnected && typeof antes.focus === 'function') antes.focus();
      resolve(v);
    };
    const tecla = (e) => {
      if (e.key === 'Escape') return cerrar(false);
      if (e.key !== 'Tab') return;
      const focos = [...fondo.querySelectorAll('button:not(:disabled)')];
      if (!focos.length) return;
      const [primero, ultimo] = [focos[0], focos[focos.length - 1]];
      if (!fondo.contains(document.activeElement)) {
        e.preventDefault();
        primero.focus();
      } else if (e.shiftKey && document.activeElement === primero) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault();
        primero.focus();
      }
    };
    const botones = opciones
      ? opciones.map((o) => el('button', {class: o.clase || '', type: 'button', onclick: () => cerrar(o.valor)}, o.texto))
      : [el('button', {class: 'primario', type: 'button', onclick: () => cerrar(true)}, si)];
    const bSi = botones[0];
    const bNo = el('button', {type: 'button', onclick: () => cerrar(false)}, no);
    const fondo = el('div', {class: 'modal-fondo', onclick: (e) => e.target === fondo && cerrar(false)},
      el('div', {class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo},
        el('h2', {}, titulo), el('p', {}, texto),
        el('div', {class: opciones ? 'botones botones-col' : 'botones'}, ...botones, bNo)));
    document.addEventListener('keydown', tecla);
    document.body.append(fondo);
    (opciones || seguro ? bNo : bSi).focus(); // en lo destructivo, el foco va a «Volver»
  });
}

// ---------- progreso ----------
/** Tarjeta de progreso. actualizar({mensaje, pct, inicio}); parar() detiene el reloj. */
export function progreso(mensajeInicial) {
  const msg = el('p', {class: 'prog-msg'}, mensajeInicial);
  const pctTxt = el('span', {class: 'prog-pct'});
  const tiempo = el('span', {class: 'prog-tiempo'});
  const relleno = el('div', {class: 'prog-relleno'});
  const barra = el('div', {class: 'prog-barra indeterminada', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100'}, relleno);
  const nodo = el('div', {class: 'progreso-tarjeta'}, el('div', {class: 'prog-cabeza'}, msg, el('span', {class: 'prog-datos'}, pctTxt, tiempo)), barra);
  let inicio = null;
  const timer = setInterval(() => {
    if (inicio) tiempo.textContent = reloj(Date.now() - inicio);
  }, 1000);
  return {
    nodo,
    actualizar({mensaje, pct, inicio: ini} = {}) {
      if (mensaje) msg.textContent = mensaje;
      if (typeof ini === 'number') {
        inicio = ini;
        tiempo.textContent = reloj(Date.now() - inicio);
      }
      if (typeof pct === 'number' && pct > 0) {
        barra.classList.remove('indeterminada');
        relleno.style.width = `${pct}%`;
        barra.setAttribute('aria-valuenow', String(pct));
        pctTxt.textContent = `${pct} %`;
      }
    },
    parar: () => clearInterval(timer),
  };
}

// ---------- registro ----------
/** Desplegable con el registro coloreado. agregar(linea); abrir(). */
export function registro(lineas = [], {abierto = false} = {}) {
  const lista = el('ol', {class: 'log-lista'});
  const agregar = (l) => {
    const pegado = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 24;
    lista.append(el('li', {class: `log-${tipoDeLinea(l)}`}, l));
    if (pegado) lista.scrollTop = lista.scrollHeight;
    cuenta.textContent = String(lista.children.length);
  };
  const cuenta = el('span', {class: 'log-cuenta'}, '0');
  const copiar = el('button', {type: 'button', class: 'mini', title: 'Copiar el registro'}, icono('copiar'), 'Copiar');
  copiar.addEventListener('click', async (e) => {
    e.preventDefault();
    try {
      await navigator.clipboard.writeText([...lista.children].map((li) => li.textContent).join('\n'));
      toast('Registro copiado.');
    } catch {
      toast('No pude copiar el registro.', 'error');
    }
  });
  const nodo = el('details', {class: 'log', open: abierto},
    el('summary', {}, el('span', {}, 'Registro'), cuenta, copiar), lista);
  nodo.addEventListener('toggle', () => {
    if (nodo.open) lista.scrollTop = lista.scrollHeight;
  });
  lineas.forEach(agregar);
  return {nodo, agregar, abrir: () => (nodo.open = true)};
}

// ---------- zona de subida ----------
/** Zona para soltar o elegir un archivo. valor() → File | null. */
export function zonaSubida({acepta, texto}) {
  const input = el('input', {type: 'file', accept: acepta, class: 'oculto'});
  const info = el('span', {class: 'zona-info'}, texto);
  const zona = el('label', {class: 'zona', tabindex: '0'}, icono('subir', 'icono grande'), info, el('span', {class: 'zona-ayuda'}, `Formatos: ${acepta.replaceAll(',', ' ')}`), input);
  let archivo = null;
  const poner = (f) => {
    if (!f) return;
    const ext = `.${f.name.split('.').pop().toLowerCase()}`;
    if (!acepta.split(',').includes(ext)) return toast(`Ese archivo no sirve aquí. Usa ${acepta.replaceAll(',', ', ')}.`, 'error');
    archivo = f;
    zona.classList.add('lleno');
    info.textContent = `${f.name} (${mb(f.size)})`;
  };
  input.addEventListener('change', () => poner(input.files[0]));
  zona.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), input.click()));
  for (const ev of ['dragenter', 'dragover']) zona.addEventListener(ev, (e) => { e.preventDefault(); zona.classList.add('encima'); });
  for (const ev of ['dragleave', 'drop']) zona.addEventListener(ev, () => zona.classList.remove('encima'));
  zona.addEventListener('drop', (e) => {
    e.preventDefault();
    poner(e.dataTransfer.files[0]);
  });
  return {nodo: zona, valor: () => archivo};
}

// ---------- miniaturas y visor ----------
/** Cuadrícula de miniaturas; clic → visor a pantalla completa. quitar() suelta el teclado. */
export function miniaturas(nombre, total, version) {
  let n = 1;
  const src = (k) => `/api/decks/${encodeURIComponent(nombre)}/archivo/slide?n=${k}&v=${version}`;
  const img = el('img', {alt: ''});
  const pie = el('span', {class: 'visor-pie'});
  const pintar = () => {
    img.src = src(n);
    img.alt = `Diapositiva ${n}`;
    pie.textContent = `${n} de ${total}`;
  };
  const mover = (d) => {
    n = Math.min(total, Math.max(1, n + d));
    pintar();
  };
  const visor = el('div', {class: 'visor', hidden: true, role: 'dialog', 'aria-label': 'Diapositivas'},
    el('button', {class: 'visor-cerrar', type: 'button', 'aria-label': 'Cerrar', onclick: () => (visor.hidden = true)}, icono('cerrar')),
    el('button', {class: 'visor-flecha', type: 'button', 'aria-label': 'Anterior', onclick: () => mover(-1)}, icono('izq')),
    img,
    el('button', {class: 'visor-flecha', type: 'button', 'aria-label': 'Siguiente', onclick: () => mover(1)}, icono('der')),
    pie);
  visor.addEventListener('click', (e) => e.target === visor && (visor.hidden = true));
  const tecla = (e) => {
    if (visor.hidden) return;
    if (e.key === 'ArrowRight') mover(1);
    if (e.key === 'ArrowLeft') mover(-1);
    if (e.key === 'Escape') visor.hidden = true;
  };
  document.addEventListener('keydown', tecla);
  const rejilla = el('div', {class: 'miniaturas'}, Array.from({length: total}, (_, i) => {
    const b = el('button', {type: 'button', class: 'mini-slide', style: `--i:${i}`, 'aria-label': `Ver diapositiva ${i + 1}`},
      el('img', {src: src(i + 1), alt: '', loading: 'lazy'}), el('span', {}, String(i + 1)));
    b.addEventListener('click', () => {
      n = i + 1;
      pintar();
      visor.hidden = false;
    });
    return b;
  }));
  return {nodo: el('div', {}, rejilla, visor), quitar: () => document.removeEventListener('keydown', tecla)};
}

/** Bloque gris animado mientras algo carga. */
export const esqueleto = (lineas = 3) => el('div', {class: 'esqueleto'}, Array.from({length: lineas}, () => el('span')));
