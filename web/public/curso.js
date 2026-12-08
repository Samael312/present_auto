// Un curso: propuesta (pausa), progreso y clases por módulo con sus descargas. Se refresca solo (segundo plano).
import {FASES_PENDIENTES, agrupar, api, el, escuchar, ir, presentacionesDe, resumenCurso, textoCambioSync, textoDeFase} from './comun.js';
import {pedirEliminar} from './eliminar.js';
import {confirmar, esqueleto, progreso, registro, toast} from './ui.js';

export async function vistaCurso(cont, nombre) {
  let limpiar = [];
  let viva = true;
  let verCambios = false; // lista "Ver cambios" del temario abierta
  const soltar = () => {
    for (const f of limpiar) f();
    limpiar = [];
  };

  async function accion(a, body) {
    await api(`/api/cursos/${encodeURIComponent(nombre)}/${a}`, {method: 'POST', body});
    await pintar();
  }

  const btn = (texto, fn, clase = 'primario') => {
    const b = el('button', {class: clase, type: 'button'}, texto);
    b.addEventListener('click', async () => {
      b.disabled = true;
      b.classList.add('ocupado');
      try {
        await fn();
      } catch (x) {
        if (x.message) toast(x.message, 'error');
        b.disabled = false;
        b.classList.remove('ocupado');
      }
    });
    return b;
  };

  /** Aviso de que el temario cambió y, si se pidió, la lista de cambios con "Llevar cambios". */
  async function avisoTemario(t) {
    if (!t || !t.cambios) {
      verCambios = false;
      return [];
    }
    const enc = encodeURIComponent(nombre);
    const banner = el('div', {class: 'aviso sync-aviso'},
      el('strong', {}, `El temario cambió: ${t.cambios} ${t.cambios === 1 ? 'cambio' : 'cambios'}.`),
      el('div', {class: 'botones'}, el('button', {type: 'button', onclick: () => {
        verCambios = !verCambios;
        pintar();
      }}, verCambios ? 'Ocultar cambios' : 'Ver cambios')));
    if (!verCambios) return [banner];
    let s;
    try {
      s = await api(`/api/cursos/${enc}/sync`);
    } catch (e) {
      return [banner, el('div', {class: 'aviso error'}, el('span', {}, e.message))];
    }
    const lista = el('ul', {class: 'sync-lista'}, s.cambios.map((c) => el('li', {class: c.hecha ? 'sync-hecha' : `sync-${c.tipo}`},
      el('span', {}, textoCambioSync(c)),
      c.hecha ? el('span', {class: 'suave'}, 'ya hecha, no se toca') : null,
      c.nota ? el('span', {class: 'suave'}, c.nota) : null)));
    const llevar = btn('Llevar cambios', async () => {
      await api(`/api/cursos/${enc}/sync`, {method: 'POST'});
      verCambios = false;
      toast('Curso al día con el temario.', 'ok');
      await pintar();
    });
    return [banner, el('section', {class: 'bloque-seccion sync'},
      el('h2', {}, 'Cambios del temario'),
      el('p', {class: 'suave'}, `Vienen del temario «${s.temario.replace(/_/g, ' ')}». Las clases ya hechas no cambian.`),
      lista, el('div', {class: 'botones'}, llevar))];
  }

  async function pintar() {
    if (!viva) return;
    soltar();
    let d;
    try {
      d = await api(`/api/cursos/${encodeURIComponent(nombre)}`);
    } catch (e) {
      cont.replaceChildren(el('header', {class: 'cabecera'}, el('h1', {}, 'No encuentro ese curso'), el('p', {class: 'suave'}, e.message)));
      return;
    }
    const sync = await avisoTemario(d.temario);
    if (!viva) return;
    const cargado = Date.now();
    const {estado: e, clases} = d;
    const reg = registro(d.log || [], {abierto: e.fase === 'error'});
    const tituloCurso = d.titulo || nombre.replace(/_/g, ' ');
    const eliminar = el('button', {type: 'button', class: 'peligro', onclick: async () => {
      if (await pedirEliminar({tipo: 'curso', nombre, titulo: tituloCurso, clases: presentacionesDe(clases)})) ir('#/mis');
    }}, 'Eliminar curso');
    const partes = [el('header', {class: 'cabecera cabecera-fila'}, el('div', {}, el('h1', {}, tituloCurso), el('p', {class: 'suave'}, `Curso con ${clases.length || 'sus'} clases`,
      d.temario ? [' · Temario: ', el('a', {href: `#/temario/${d.temario.nombre}`}, d.temario.nombre.replace(/_/g, ' '))] : null)), eliminar), ...sync];
    let prog = null;

    if (e.fase === 'estructurando') {
      prog = progreso(e.mensaje || 'Claude está preparando el curso…');
      limpiar.push(prog.parar);
      partes.push(prog.nodo);
      if (d.trabajo) partes.push(el('div', {class: 'botones'}, btn('Cancelar', async () => {
        if (!(await confirmar({titulo: '¿Cancelar este paso?', texto: 'Claude dejará de preparar el curso. Podrás reintentarlo.', si: 'Cancelar paso'}))) throw new Error('');
        await accion('cancelar');
      }, 'peligro')));
    } else {
      partes.push(el('p', {class: `estado estado-${e.fase}`}, e.fase === 'listo' ? 'Curso listo. Haz las clases de una en una.' : textoDeFase(e.fase)));
    }

    if (e.fase === 'estructura') {
      const t = el('textarea', {rows: '3', placeholder: 'Por ejemplo: junta las clases 3 y 4'});
      const caja = el('div', {class: 'cambios', hidden: true}, el('label', {}, '¿Qué cambio?', t), el('div', {class: 'botones'}, btn('Enviar cambios', () => accion('cambios', {texto: t.value}))));
      partes.push(el('div', {class: 'botones barra-acciones'}, btn('Crear el curso así', () => accion('aprobar')), btn('Pedir cambios', async () => { caja.hidden = !caja.hidden; throw new Error(''); }, '')), caja,
        el('section', {class: 'bloque-seccion'}, el('h2', {}, 'Curso propuesto'), el('div', {class: 'bloque'}, e.estructura)));
    }
    if (['error', 'interrumpido', 'necesita_accion'].includes(e.fase)) {
      partes.push(el('div', {class: 'aviso error'}, el('strong', {}, 'Qué pasó'), el('span', {class: 'pre'}, e.error || e.accion || 'Se cortó a la mitad.')), el('div', {class: 'botones'}, btn('Reintentar', () => accion('reintentar'))));
    }
    if (clases.length) {
      const r = resumenCurso(clases);
      const fondo = el('input', {type: 'checkbox', checked: Boolean(d.fondo)});
      fondo.addEventListener('change', async () => {
        try {
          await api(`/api/cursos/${encodeURIComponent(nombre)}/fondo`, {method: 'POST', body: {activo: fondo.checked}});
          toast(fondo.checked ? 'Prepararé las siguientes clases mientras revisas.' : 'Segundo plano apagado: cada clase empieza cuando tú la pidas.', 'ok');
        } catch (x) {
          fondo.checked = !fondo.checked;
          toast(x.message, 'error');
        }
      });
      partes.push(el('div', {class: 'curso-barra'},
        el('p', {class: 'curso-cuenta'}, el('strong', {}, `${r.listas} de ${r.total}`), ' clases listas', r.pendientes ? ` · ${r.pendientes} por revisar` : '', r.trabajando ? ` · ${r.trabajando} en marcha` : ''),
        el('label', {class: 'interruptor'}, fondo, el('span', {}, 'Preparar las siguientes clases en segundo plano')),
        r.listas ? btn('Abrir carpeta del curso', async () => {
          await api(`/api/decks/${encodeURIComponent(nombre)}/abrir-carpeta`, {method: 'POST'});
          toast('Carpeta del curso abierta en el Explorador.');
          throw new Error('');
        }, '') : null));

      const hacer = (c) => btn('Empezar', async () => {
        const res = await api(`/api/cursos/${encodeURIComponent(nombre)}/clases/${encodeURIComponent(c.clase)}`, {method: 'POST'});
        if (res.enCola) {
          toast(`Clase ${c.clase} en cola: empieza en cuanto termine lo de ahora.`);
          await pintar();
        } else ir(`#/deck/${res.nombre}`);
      }, '');
      const accionesDe = (c) => {
        const abrir = (t, clase = '') => el('a', {class: `boton ${clase}`, href: `#/deck/${c.deck}`}, t);
        if (c.fase === 'nueva') return [hacer(c)];
        if (c.fase === 'listo') return [
          c.pdf ? el('a', {class: 'boton primario', href: `/api/decks/${encodeURIComponent(c.deck)}/archivo/pdf`, title: 'Descargar PDF'}, 'PDF') : null,
          c.pptx ? el('a', {class: 'boton', href: `/api/decks/${encodeURIComponent(c.deck)}/archivo/pptx`, title: 'Descargar PowerPoint'}, 'PowerPoint') : null,
          abrir('Ver'),
        ];
        if (FASES_PENDIENTES.includes(c.fase)) return [abrir(c.fase === 'estructura' || c.fase === 'revision' ? 'Revisar' : 'Ver qué pasó', 'primario')];
        return [abrir('Ver')];
      };
      partes.push(...agrupar(clases, 'grupo').map((g) => el('section', {class: 'bloque-seccion modulo'},
        el('h2', {}, g.grupo || 'Clases'),
        el('ol', {class: 'clases'}, g.filas.map(({item: c}) => el('li', {class: FASES_PENDIENTES.includes(c.fase) ? 'siguiente' : c.fase === 'listo' ? 'hecha' : ''},
          el('span', {class: 'clase-n'}, String(c.clase)),
          el('span', {class: 'clase-tema'}, c.tema),
          el('span', {class: `fase fase-${c.fase}`}, textoDeFase(c.fase)),
          el('span', {class: 'clase-acciones'}, accionesDe(c))))))));
      // las clases cambian solas en segundo plano: refrescar mientras no haya trabajo del propio curso
      if (!d.trabajo) {
        const t = setInterval(() => { if (document.visibilityState === 'visible' && !cont.contains(document.activeElement)) pintar(); }, 6000);
        limpiar.push(() => clearInterval(t));
      }
    }
    partes.push(reg.nodo);
    cont.replaceChildren(...partes);

    if (d.trabajo) {
      limpiar.push(escuchar(d.trabajo, (ev) => {
        if (ev.type === 'progreso' && prog) prog.actualizar(ev);
        if (ev.type === 'log' && ev.linea && (ev.en || 0) > cargado) reg.agregar(ev.linea);
        if (ev.type === 'fin') setTimeout(pintar, 300);
      }));
    }
  }

  cont.replaceChildren(esqueleto(5));
  await pintar();
  return () => {
    viva = false;
    soltar();
  };
}
