// Pendientes: lo que espera tu aprobación (estructura, preview) o algo de ti (error, Claude pregunta).
import {api, el, textoDeFase} from './comun.js';
import {esqueleto} from './ui.js';

const QUE_HACER = {
  estructura: 'Revisar estructura',
  revision: 'Revisar preview',
  necesita_accion: 'Responder',
  error: 'Ver qué pasó',
  interrumpido: 'Reintentar',
};

export async function vistaPendientes(cont) {
  const cabecera = el('header', {class: 'cabecera'}, el('h1', {}, 'Pendientes'));
  cont.replaceChildren(cabecera, esqueleto(4));
  let viva = true;

  async function pintar() {
    let lista;
    try {
      ({pendientes: lista} = await api('/api/pendientes'));
    } catch (e) {
      cont.replaceChildren(cabecera, el('div', {class: 'aviso error'}, el('strong', {}, 'No pude cargar los pendientes'), el('span', {}, e.message)));
      return;
    }
    if (!viva) return;
    if (!lista.length) {
      cont.replaceChildren(cabecera, el('p', {class: 'suave'}, 'Nada que revisar. Te aviso aquí y con una notificación de Windows cuando algo esté listo.'));
      return;
    }
    cont.replaceChildren(
      cabecera,
      el('p', {class: 'suave'}, `${lista.length} ${lista.length === 1 ? 'cosa espera' : 'cosas esperan'} por ti, la más antigua primero.`),
      el('ul', {class: 'pendientes'}, lista.map((d) => el('li', {class: `pendiente fase-borde-${d.fase}`},
        el('div', {class: 'pendiente-texto'},
          el('strong', {}, d.titulo),
          el('span', {class: 'suave'}, d.tipo === 'temario' ? 'Claude terminó con este temario: ábrelo para verlo' : [d.curso ? `${d.curso.replace(/_/g, ' ')} · clase ${d.clase}` : null, textoDeFase(d.fase)].filter(Boolean).join(' — '))),
        el('a', {class: 'boton primario', href: d.tipo === 'temario' ? `#/temario/${d.nombre}` : `#/deck/${d.nombre}`}, d.tipo === 'temario' ? 'Abrir' : QUE_HACER[d.fase] || 'Abrir')))),
    );
  }

  await pintar();
  const t = setInterval(pintar, 8000);
  return () => {
    viva = false;
    clearInterval(t);
  };
}
