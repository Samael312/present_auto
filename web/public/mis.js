// Mis presentaciones: cada curso es una carpeta con sus clases dentro; el resto, sueltas.
import {api, carpetas, el, resumenCurso, textoDeFase} from './comun.js';
import {esqueleto, icono} from './ui.js';

const fecha = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('es', {day: 'numeric', month: 'short', year: 'numeric'});
};

function fichaCurso(d, i) {
  const r = resumenCurso(d.clases);
  const detalle = [
    r.listas ? `${r.listas} ${r.listas === 1 ? 'lista' : 'listas'}` : null,
    r.pendientes ? `${r.pendientes} por revisar` : null,
    r.trabajando ? `${r.trabajando} en marcha` : null,
  ].filter(Boolean).join(' · ') || 'Sin clases empezadas';
  return el('a', {class: 'ficha ficha-curso', style: `--i:${Math.min(i, 12)}`, href: `#/curso/${d.nombre}`},
    el('div', {class: 'carpeta'}, icono('carpeta', 'icono carpeta-icono'), r.pendientes ? el('span', {class: 'cuenta'}, String(r.pendientes)) : null),
    el('strong', {}, d.titulo),
    el('span', {class: 'suave'}, detalle),
    el('span', {class: 'suave fecha'}, fecha(d.actualizado)));
}

function fichaDeck(d, i) {
  const mini = d.miniatura
    ? el('img', {src: `/api/decks/${encodeURIComponent(d.nombre)}/archivo/slide?n=1`, alt: '', loading: 'lazy'})
    : el('div', {class: 'sin-mini'}, 'Sin preview');
  return el('a', {class: 'ficha', style: `--i:${Math.min(i, 12)}`, href: `#/deck/${d.nombre}`},
    mini, el('strong', {}, d.titulo), el('span', {class: `fase fase-${d.fase}`}, textoDeFase(d.fase)), el('span', {class: 'suave fecha'}, fecha(d.actualizado)));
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
  const items = carpetas(lista);
  const cursos = items.filter((d) => d.tipo === 'curso');
  const sueltas = items.filter((d) => d.tipo !== 'curso');
  cont.replaceChildren(
    el('header', {class: 'cabecera'}, el('h1', {}, 'Mis presentaciones'), el('p', {class: 'suave'}, 'Cada curso es una carpeta con sus clases, ordenadas por módulo.')),
    cursos.length ? el('section', {class: 'bloque-seccion'}, el('h2', {}, 'Cursos'), el('div', {class: 'galeria'}, cursos.map(fichaCurso))) : null,
    sueltas.length ? el('section', {class: 'bloque-seccion'}, el('h2', {}, cursos.length ? 'Presentaciones sueltas' : 'Presentaciones'), el('div', {class: 'galeria'}, sueltas.map(fichaDeck))) : null,
  );
}
