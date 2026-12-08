// Una presentación: pasos, progreso en vivo, pausas (estructura / preview), miniaturas, descargas y registro.
import {ESTADOS_EN_CURSO, api, botonesDeFase, el, escuchar, etapaDeFase, ir, textoDeFase} from './comun.js';
import {pedirEliminar} from './eliminar.js';
import {confirmar, esqueleto, miniaturas, progreso, registro, toast} from './ui.js';

const ETAPAS = [['estructura', 'Estructura'], ['preview', 'Preview'], ['exportar', 'Exportar'], ['listo', 'Lista']];

function pasos(fase) {
  const actual = etapaDeFase(fase);
  const i = ETAPAS.findIndex(([k]) => k === actual);
  const trabajando = ESTADOS_EN_CURSO.includes(fase);
  const fallo = ['error', 'interrumpido', 'necesita_accion'].includes(fase);
  return el('ol', {class: 'pasos', 'aria-label': 'Pasos'}, ETAPAS.map(([, t], j) => {
    let clase = '';
    if (j < i || fase === 'listo') clase = 'hecho';
    else if (j === i) clase = trabajando ? 'actual trabajando' : fallo ? 'actual fallo' : 'actual';
    return el('li', {class: clase, 'aria-current': j === i ? 'step' : null}, el('span', {class: 'paso-punto'}), el('span', {}, t));
  }));
}

export async function vistaDeck(cont, nombre) {
  let limpiar = [];
  let viva = true;
  const soltar = () => {
    for (const f of limpiar) f();
    limpiar = [];
  };

  async function accion(a, body) {
    const r = await api(`/api/decks/${encodeURIComponent(nombre)}/${a}`, {method: 'POST', body});
    if (r.enCola) toast('En cola: empieza solo en cuanto termine lo de ahora. Puedes cerrar esta página.');
    await pintar();
  }

  function cajaCambios(fase) {
    const t = el('textarea', {rows: '3', placeholder: fase === 'estructura' ? 'Por ejemplo: quita el quiz y añade un ejercicio de traducción' : 'Por ejemplo: la diapositiva 5 con menos texto'});
    const enviar = el('button', {class: 'primario', type: 'submit'}, 'Enviar cambios');
    const caja = el('form', {class: 'cambios', hidden: true}, el('label', {}, '¿Qué cambio?', t), el('div', {class: 'botones'}, enviar));
    caja.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!t.value.trim()) return toast('Escribe qué quieres cambiar.', 'error');
      enviar.disabled = true;
      try {
        await accion('cambios', {texto: t.value});
        toast('Cambios enviados.');
      } catch (x) {
        toast(x.message, 'error');
        enviar.disabled = false;
      }
    });
    return caja;
  }

  async function pintar() {
    if (!viva) return;
    soltar();
    let d;
    try {
      d = await api(`/api/decks/${encodeURIComponent(nombre)}`);
    } catch (e) {
      cont.replaceChildren(el('header', {class: 'cabecera'}, el('h1', {}, 'No encuentro esa presentación'), el('p', {class: 'suave'}, e.message)), el('a', {class: 'boton', href: '#/mis'}, 'Ver mis presentaciones'));
      return;
    }
    if (!viva) return;
    const cargado = Date.now();
    const {estado: e, archivos: a, log} = d;
    const trabajando = ESTADOS_EN_CURSO.includes(e.fase);
    const titulo = d.titulo || nombre.replace(/_/g, ' ');
    const reg = registro(log, {abierto: e.fase === 'error'});
    const cambios = cajaCambios(e.fase);

    const clic = (fn) => async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true;
      b.classList.add('ocupado');
      try {
        await fn();
      } catch (x) {
        if (x.message) toast(x.message, 'error');
        b.disabled = false;
        b.classList.remove('ocupado');
      }
    };
    const BOTONES = {
      aprobar: () => el('button', {class: 'primario', type: 'button', onclick: clic(() => accion('aprobar'))}, e.fase === 'estructura' ? 'Aprobar estructura' : 'Exportar'),
      cambios: () => el('button', {type: 'button', onclick: () => { cambios.hidden = !cambios.hidden; if (!cambios.hidden) cambios.querySelector('textarea').focus(); }}, e.fase === 'listo' ? 'Cambiar algo' : 'Pedir cambios'),
      preview: () => el('button', {class: 'primario', type: 'button', onclick: clic(() => accion('preview'))}, 'Generar preview'),
      reintentar: () => el('button', {class: 'primario', type: 'button', onclick: clic(() => accion('reintentar'))}, 'Reintentar'),
      cancelar: () => el('button', {type: 'button', class: 'peligro', onclick: clic(async () => {
        if (await confirmar({titulo: '¿Cancelar este paso?', texto: 'Claude dejará lo que está haciendo. Podrás reintentarlo después.', si: 'Cancelar paso'})) {
          await accion('cancelar');
          toast('Paso cancelado.');
        } else throw new Error('');
      })}, 'Cancelar'),
      pdf: () => el('a', {class: 'boton primario', href: `/api/decks/${encodeURIComponent(nombre)}/archivo/pdf`}, 'Descargar PDF'),
      pptx: () => el('a', {class: 'boton', href: `/api/decks/${encodeURIComponent(nombre)}/archivo/pptx`}, 'Descargar PowerPoint'),
      carpeta: () => el('button', {type: 'button', onclick: clic(async () => { await api(`/api/decks/${encodeURIComponent(nombre)}/abrir-carpeta`, {method: 'POST'}); toast('Carpeta abierta en el Explorador.'); })}, 'Abrir carpeta'),
    };

    const cuerpo = [];
    let prog = null;
    if (trabajando) {
      prog = progreso(e.mensaje || textoDeFase(e.fase));
      limpiar.push(prog.parar);
      cuerpo.push(prog.nodo);
    } else {
      cuerpo.push(el('p', {class: `estado estado-${e.fase}`}, e.mensaje && e.fase !== 'interrumpido' ? e.mensaje : textoDeFase(e.fase)));
    }
    if (e.fase === 'error' && e.error) cuerpo.push(el('div', {class: 'aviso error'}, el('strong', {}, 'Qué pasó'), el('span', {class: 'pre'}, e.error)));
    if (e.fase === 'listo' && e.error) cuerpo.push(el('div', {class: 'aviso error'}, el('strong', {}, 'No pude volver a exportar con los colores nuevos'), el('span', {class: 'pre'}, e.error)));
    if (e.fase === 'necesita_accion' && e.accion) cuerpo.push(el('div', {class: 'aviso'}, el('strong', {}, 'Claude necesita'), el('span', {class: 'pre'}, e.accion)));
    if (e.fase === 'interrumpido') cuerpo.push(el('div', {class: 'aviso'}, el('strong', {}, 'Se cortó a la mitad'), el('span', {}, e.mensaje === 'Cancelado.' ? 'Lo cancelaste. Pulsa Reintentar para volver a empezar ese paso.' : 'Se cerró la web mientras trabajaba. Pulsa Reintentar.')));

    const acciones = botonesDeFase(e.fase, {preview: a.preview});
    if (acciones.length) cuerpo.push(el('div', {class: 'botones barra-acciones'}, acciones.map((b) => BOTONES[b]())), cambios);

    if (e.fase === 'estructura' && e.estructura) cuerpo.push(el('section', {class: 'bloque-seccion'}, el('h2', {}, 'Estructura propuesta'), el('div', {class: 'bloque'}, e.estructura)));
    if (['revision', 'listo', 'exportando'].includes(e.fase) && a.slides) {
      const m = miniaturas(nombre, a.slides, encodeURIComponent(e.actualizado || cargado));
      limpiar.push(m.quitar);
      cuerpo.push(el('section', {class: 'bloque-seccion'}, el('h2', {}, `Diapositivas (${a.slides})`), m.nodo));
    }
    if (e.resumen && ['revision', 'listo', 'exportando'].includes(e.fase)) cuerpo.push(el('section', {class: 'bloque-seccion'}, el('h2', {}, 'Resumen'), el('div', {class: 'bloque'}, e.resumen)));
    if (trabajando && e.fase === 'planificando') cuerpo.push(el('section', {class: 'bloque-seccion'}, el('h2', {}, 'Diapositivas'), esqueleto(4)));
    cuerpo.push(reg.nodo);

    const eliminar = (trabajando || e.fase === 'en_cola') ? null
      : el('button', {type: 'button', class: 'peligro', onclick: async () => {
        if (await pedirEliminar({tipo: 'deck', nombre, titulo, curso: (e.entrada && e.entrada.curso) || d.curso || null})) ir('#/mis');
      }}, 'Eliminar');
    cont.replaceChildren(
      el('header', {class: 'cabecera cabecera-fila'}, el('div', {}, el('h1', {}, titulo), el('p', {class: 'suave nombre-deck'}, nombre)), eliminar),
      pasos(e.fase === 'en_cola' && e.cola ? e.cola.desde : e.fase),
      ...cuerpo,
    );

    if (e.fase === 'en_cola' || (trabajando && !d.trabajo)) {
      // espera su turno (o lo lleva el segundo plano): mirar de vez en cuando
      const t = setInterval(pintar, 4000);
      limpiar.push(() => clearInterval(t));
    }
    if (d.trabajo) {
      limpiar.push(escuchar(d.trabajo, (ev) => {
        if (ev.type === 'progreso' && prog) prog.actualizar(ev);
        if (ev.type === 'log' && ev.linea && (ev.en || 0) > cargado) reg.agregar(ev.linea);
        if (ev.type === 'fin') setTimeout(() => {
          pintar();
          if (!ev.desconectado) toast(ev.ok ? 'Paso terminado.' : 'El paso terminó con un error.', ev.ok ? 'ok' : 'error');
        }, 300);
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
