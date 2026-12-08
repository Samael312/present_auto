// Vista previa editable del esquema reconocido: módulos, clases, temas y notas. "Crear curso" lo guarda tal cual.
import {agrupar, api, el, ir} from './comun.js';
import {toast} from './ui.js';

const NIVELES = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

/**
 * Pinta el editor en `cont`.
 * datos: {titulo, nivel, items}; origen: {archivo} del esquema subido.
 * alternativa(): vuelve al camino de Claude (propone el curso él); sin ella no sale el botón.
 * temario: el curso sale de ese temario (nivel fijo y cada clase con su unit_id).
 */
export function editorEsquema(cont, datos, {archivo, alternativa, volver, temario = null}) {
  const items = datos.items.map((it) => ({class: it.class, topic: it.topic || '', notes: it.notes || '', module: it.module || '', group: it.group || '', ...(it.unit_id ? {unit_id: it.unit_id} : {})}));
  const nivel = el('select', {disabled: Boolean(temario && datos.nivel)}, el('option', {value: ''}, 'Elige el nivel'), NIVELES.map((n) => el('option', {value: n, selected: n === datos.nivel}, n)));
  const resumen = el('p', {class: 'suave'});
  const tabla = el('div', {class: 'esquema-tabla'});
  const crear = el('button', {class: 'primario', type: 'button'});

  const siguiente = () => Math.max(0, ...items.map((x) => Number(x.class) || 0)) + 1;
  const actualizarResumen = () => {
    const grupos = agrupar(items).filter((g) => g.grupo).length;
    resumen.textContent = `${temario ? 'El curso tendrá' : 'Reconocí'} ${items.length} ${items.length === 1 ? 'clase' : 'clases'}${grupos ? ` en ${grupos} módulos` : ''}. Cambia lo que quieras antes de crear el curso.`;
    crear.textContent = `Crear curso con ${items.length} ${items.length === 1 ? 'clase' : 'clases'}`;
    crear.disabled = !items.length;
  };

  function fila(it, i) {
    const num = el('input', {type: 'text', class: 'esq-num', value: String(it.class), 'aria-label': 'Número de clase', inputmode: 'numeric'});
    num.addEventListener('input', () => {
      it.class = /^\d{1,3}$/.test(num.value.trim()) ? Number(num.value.trim()) : num.value.trim();
      // "Unidad N" sigue al número; un módulo escrito a mano no se toca
      if (/^Unidad \d+$/.test(it.module) && Number.isInteger(it.class)) it.module = `Unidad ${it.class}`;
    });
    const tema = el('input', {type: 'text', class: 'esq-tema', value: it.topic, 'aria-label': `Tema de la clase ${it.class}`, maxlength: '120'});
    tema.addEventListener('input', () => (it.topic = tema.value));
    const notas = el('textarea', {class: 'esq-notas', rows: '2', 'aria-label': `Notas de la clase ${it.class}`, maxlength: '1500'}, it.notes);
    notas.addEventListener('input', () => (it.notes = notas.value));
    const quitar = el('button', {type: 'button', class: 'mini peligro', 'aria-label': `Quitar la clase ${it.class}`, onclick: () => {
      items.splice(i, 1);
      pintar();
    }}, 'Quitar');
    return el('div', {class: 'esq-fila', style: `--i:${Math.min(i, 20)}`}, num, el('div', {class: 'esq-textos'}, tema, notas), quitar);
  }

  function pintar() {
    tabla.replaceChildren(...agrupar(items).map((g) => {
      const titulo = el('input', {type: 'text', class: 'esq-grupo', value: g.grupo, placeholder: 'Sin módulo', 'aria-label': 'Nombre del módulo'});
      titulo.addEventListener('change', () => {
        for (const {item} of g.filas) item.group = titulo.value.trim();
        pintar();
      });
      const anadir = el('button', {type: 'button', class: 'mini', onclick: () => {
        const ult = g.filas[g.filas.length - 1].i;
        const n = siguiente();
        items.splice(ult + 1, 0, {class: n, topic: '', notes: '', module: `Unidad ${n}`, group: g.grupo});
        pintar();
        const nuevos = tabla.querySelectorAll('.esq-tema');
        const nuevo = [...nuevos].find((x) => !x.value);
        if (nuevo) nuevo.focus();
      }}, 'Añadir clase');
      return el('section', {class: 'esq-modulo'}, el('div', {class: 'esq-cabeza'}, titulo, anadir), g.filas.map(({item, i}) => fila(item, i)));
    }));
    actualizarResumen();
  }

  crear.addEventListener('click', async () => {
    if (!nivel.value) {
      nivel.focus();
      return toast('Elige el nivel del curso.', 'error');
    }
    const vacia = items.find((x) => !String(x.topic).trim());
    if (vacia) return toast(`La clase ${vacia.class} no tiene tema.`, 'error');
    crear.disabled = true;
    crear.classList.add('ocupado');
    try {
      const r = await api('/api/cursos', {method: 'POST', body: {archivo, titulo: datos.titulo, nivel: nivel.value, items, ...(temario ? {temario} : {})}});
      toast('Curso creado.', 'ok');
      ir(`#/curso/${r.nombre}`);
    } catch (e) {
      toast(e.message, 'error');
      crear.disabled = false;
      crear.classList.remove('ocupado');
    }
  });

  cont.replaceChildren(el('div', {class: 'formulario esquema'},
    el('h2', {}, temario ? 'Revisa el curso' : 'Revisa el esquema'),
    datos.titulo ? el('p', {}, el('strong', {}, datos.titulo)) : null,
    resumen,
    el('div', {class: 'fila'}, el('label', {}, 'Nivel', nivel)),
    tabla,
    el('div', {class: 'botones barra-esquema'}, crear,
      alternativa ? el('button', {type: 'button', onclick: alternativa}, 'Que lo proponga Claude') : null,
      el('button', {type: 'button', onclick: volver}, 'Volver'))));
  pintar();
}
