// Mis presentaciones: cada curso es una carpeta con sus clases dentro; el resto, sueltas.
import {ESTADOS_EN_CURSO, api, carpetas, el, presentacionesDe, resumenCurso, textoDeFase} from './comun.js';
import {esqueleto, icono} from './ui.js';
import {pedirEliminar} from './eliminar.js';

const fecha = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('es', {day: 'numeric', month: 'short', year: 'numeric'});
};

/** Cierra todo menú ⋯ abierto. */
const cerrarMenus = () => document.querySelectorAll('.menu-lista').forEach((m) => { if (!m.hidden && m.cerrar) m.cerrar({type: 'click'}); });

/** Ficha con menú ⋯ (Eliminar). La ficha es un enlace: el menú vive al lado, no dentro. */
function conMenu(ficha, datos, repintar) {
  const lista = el('div', {class: 'menu-lista', hidden: true},
    el('button', {type: 'button', onclick: async () => {
      lista.hidden = true;
      if (await pedirEliminar(datos)) repintar();
    }}, 'Eliminar'));
  const mas = el('button', {type: 'button', class: 'mas', 'aria-label': 'Más opciones', 'aria-haspopup': 'menu', title: 'Más opciones'}, '⋯');
  mas.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const abrir = lista.hidden;
    cerrarMenus();
    if (abrir) {
      lista.hidden = false;
      const cerrar = (ev) => {
        if (ev.type === 'keydown' && ev.key !== 'Escape') return;
        lista.hidden = true;
        document.removeEventListener('click', cerrar);
        document.removeEventListener('keydown', cerrar);
      };
      lista.cerrar = cerrar;
      setTimeout(() => { document.addEventListener('click', cerrar); document.addEventListener('keydown', cerrar); }, 0);
    }
  });
  return el('div', {class: 'ficha-caja'}, ficha, el('div', {class: 'ficha-menu'}, mas, lista));
}

function fichaCurso(d, i, repintar) {
  const r = resumenCurso(d.clases);
  const detalle = [
    r.listas ? `${r.listas} ${r.listas === 1 ? 'lista' : 'listas'}` : null,
    r.pendientes ? `${r.pendientes} por revisar` : null,
    r.trabajando ? `${r.trabajando} en marcha` : null,
  ].filter(Boolean).join(' · ') || 'Sin clases empezadas';
  const ficha = el('a', {class: 'ficha ficha-curso', style: `--i:${Math.min(i, 12)}`, href: `#/curso/${d.nombre}`},
    el('div', {class: 'carpeta'}, icono('carpeta', 'icono carpeta-icono'), r.pendientes ? el('span', {class: 'cuenta'}, String(r.pendientes)) : null),
    el('strong', {}, d.titulo),
    el('span', {class: 'suave'}, detalle),
    el('span', {class: 'suave fecha'}, fecha(d.actualizado)));
  return conMenu(ficha, {tipo: 'curso', nombre: d.nombre, titulo: d.titulo, clases: presentacionesDe(d.clases)}, repintar);
}

function fichaDeck(d, i, repintar) {
  const mini = d.miniatura
    ? el('img', {src: `/api/decks/${encodeURIComponent(d.nombre)}/archivo/slide?n=1`, alt: '', loading: 'lazy'})
    : el('div', {class: 'sin-mini'}, 'Sin preview');
  const ficha = el('a', {class: 'ficha', style: `--i:${Math.min(i, 12)}`, href: `#/deck/${d.nombre}`},
    mini, el('strong', {}, d.titulo), el('span', {class: `fase fase-${d.fase}`}, textoDeFase(d.fase)), el('span', {class: 'suave fecha'}, fecha(d.actualizado)));
  const sinMenu = ESTADOS_EN_CURSO.includes(d.fase) || d.fase === 'en_cola';
  return sinMenu ? ficha : conMenu(ficha, {tipo: 'deck', nombre: d.nombre, titulo: d.titulo, curso: d.curso}, repintar);
}

export async function vistaMis(cont) {
  cont.replaceChildren(el('header', {class: 'cabecera'}, el('h1', {}, 'Mis presentaciones')), el('div', {class: 'galeria'}, Array.from({length: 4}, () => el('div', {class: 'ficha'}, esqueleto(3)))));
  let lista;
  try {
    ({decks: lista} = await api('/api/decks'));
  } catch (e) {
    cont.replaceChildren(el('div', {class: 'aviso error'}, el('strong', {}, 'No pude cargar la lista'), el('span', {}, e.message)));
    return;
  }
  if (!lista.length) {
    cont.replaceChildren(el('header', {class: 'cabecera'}, el('h1', {}, 'Mis presentaciones'), el('p', {class: 'suave'}, 'Todavía no hay ninguna.')), el('a', {class: 'boton primario', href: '#/'}, 'Crear la primera'));
    return;
  }
  const repintar = () => vistaMis(cont);
  const items = carpetas(lista);
  const cursos = items.filter((d) => d.tipo === 'curso');
  const sueltas = items.filter((d) => d.tipo !== 'curso');
  // replaceChildren no se salta null (lo pinta como texto «null»): filtrar antes
  cont.replaceChildren(...[
    el('header', {class: 'cabecera'}, el('h1', {}, 'Mis presentaciones'), el('p', {class: 'suave'}, 'Cada curso es una carpeta con sus clases, ordenadas por módulo.')),
    cursos.length ? el('section', {class: 'bloque-seccion'}, el('h2', {}, 'Cursos'), el('div', {class: 'galeria'}, cursos.map((d, i) => fichaCurso(d, i, repintar)))) : null,
    sueltas.length ? el('section', {class: 'bloque-seccion'}, el('h2', {}, cursos.length ? 'Presentaciones sueltas' : 'Presentaciones'), el('div', {class: 'galeria'}, sueltas.map((d, i) => fichaDeck(d, i, repintar)))) : null,
  ].filter(Boolean));
}
