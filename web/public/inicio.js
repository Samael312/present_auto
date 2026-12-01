// Inicio: cuatro formas de empezar. La elegida abre su formulario debajo.
import {ACEPTA, api, el, ir, subir} from './comun.js';
import {icono, toast, zonaSubida} from './ui.js';
import {editorEsquema} from './esquema.js';

const NIVELES = ['', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

function campoNivelClase({conClase = true} = {}) {
  const nivel = el('select', {name: 'nivel'}, NIVELES.map((n) => el('option', {value: n}, n || 'Que lo proponga Claude')));
  const clase = el('input', {name: 'clase', type: 'number', min: '1', max: '999', placeholder: 'Que la proponga Claude'});
  return {
    nodo: el('div', {class: 'fila'}, el('label', {}, 'Nivel', nivel), conClase ? el('label', {}, 'Clase', clase) : null),
    valores: () => ({nivel: nivel.value || undefined, ...(conClase ? {clase: clase.value || undefined} : {})}),
  };
}

/** Botón que muestra su propio estado mientras trabaja (subida con %). */
function boton(texto, accion) {
  const b = el('button', {class: 'primario', type: 'submit'}, texto);
  const correr = async () => {
    b.disabled = true;
    b.classList.add('ocupado');
    const poner = (t) => (b.textContent = t);
    try {
      await accion(poner);
    } catch (e) {
      toast(e.message || String(e), 'error');
      if (e.faltantes) for (const f of e.faltantes) toast(`${f.texto}: ${f.arreglo}`, 'error');
    } finally {
      b.disabled = false;
      b.classList.remove('ocupado');
      b.textContent = texto;
    }
  };
  return {nodo: b, correr};
}

const subiendo = (poner, nombre) => (p) => poner(`Subiendo ${nombre}… ${p} %`);

const OPCIONES = [
  {
    id: 'tema', icono: 'tema', titulo: 'Desde un tema', ayuda: 'Escribes el tema y te propongo la estructura.',
    formulario() {
      const t = el('textarea', {rows: '7', required: true, placeholder: 'Una línea, por ejemplo:\nVerbo To Have / Have got (Oraciones afirmativas)\n\nO un bloque de unidad:\nUnidad 10\nEl Hogar y Posesión\nPartes de la casa (living room, kitchen, …)'});
      const nc = campoNivelClase();
      const b = boton('Proponer estructura', async (poner) => {
        if (!t.value.trim()) throw new Error('Escribe el tema.');
        poner('Enviando…');
        const r = await api('/api/decks', {method: 'POST', body: {tipo: 'tema', texto: t.value, ...nc.valores()}});
        ir(`#/deck/${r.nombre}`);
      });
      return [[el('label', {}, 'Tema', t), nc.nodo], b];
    },
  },
  {
    id: 'guion', icono: 'guion', titulo: 'Desde un guion', ayuda: 'Subes tu guion y lo convierto en diapositivas sin quitar nada.',
    formulario() {
      const z = zonaSubida({acepta: ACEPTA.guion, texto: 'Arrastra tu guion aquí o haz clic para elegirlo'});
      const nc = campoNivelClase();
      const b = boton('Proponer estructura', async (poner) => {
        const f = z.valor();
        if (!f) throw new Error('Elige primero el guion.');
        const archivo = await subir(f, subiendo(poner, 'el guion'));
        poner('Enviando…');
        const r = await api('/api/decks', {method: 'POST', body: {tipo: 'guion', archivo, ...nc.valores()}});
        ir(`#/deck/${r.nombre}`);
      });
      return [[z.nodo, nc.nodo], b];
    },
  },
  {
    id: 'mejorar', icono: 'mejorar', titulo: 'Mejorar una presentación', ayuda: 'Subes un PowerPoint o PDF y lo rehago con el estilo de la plataforma.',
    formulario() {
      const z = zonaSubida({acepta: ACEPTA.mejorar, texto: 'Arrastra la presentación aquí o haz clic para elegirla'});
      const zp = zonaSubida({acepta: ACEPTA.plantilla, texto: 'Plantilla (opcional)'});
      zp.nodo.classList.add('pequena');
      const nc = campoNivelClase();
      const b = boton('Mejorar presentación', async (poner) => {
        const f = z.valor();
        if (!f) throw new Error('Elige primero la presentación.');
        const archivo = await subir(f, subiendo(poner, 'la presentación'));
        const plantilla = zp.valor() ? await subir(zp.valor(), subiendo(poner, 'la plantilla')) : undefined;
        poner('Enviando…');
        const r = await api('/api/decks', {method: 'POST', body: {tipo: 'mejorar', archivo, plantilla, ...nc.valores()}});
        ir(`#/deck/${r.nombre}`);
      });
      return [[z.nodo, zp.nodo, nc.nodo], b];
    },
  },
  {
    id: 'curso', icono: 'curso', titulo: 'Un curso completo', ayuda: 'Un esquema con varias clases: una presentación por clase, de una en una.',
    formulario(panel) {
      const z = zonaSubida({acepta: ACEPTA.esquema, texto: 'Arrastra el esquema (Word, PDF o texto) o haz clic para elegirlo'});
      const t = el('textarea', {rows: '5', placeholder: 'O pega el esquema: una clase por línea, o varios bloques "Unidad N".'});
      const nc = campoNivelClase({conClase: false});
      let archivo = null;
      // camino de antes: Claude propone el curso y espera tu aprobación
      const conClaude = async () => {
        const body = {...nc.valores()};
        if (archivo) body.archivo = archivo;
        else if (t.value.trim()) body.texto = t.value;
        const r = await api('/api/cursos', {method: 'POST', body});
        ir(`#/curso/${r.nombre}`);
      };
      const b = boton('Reconocer esquema', async (poner) => {
        let f = z.valor();
        if (!f && t.value.trim()) f = new File([t.value], 'Esquema.md', {type: 'text/markdown'});
        if (!f) throw new Error('Sube el esquema o pégalo.');
        archivo = await subir(f, subiendo(poner, 'el esquema'));
        poner('Leyendo el esquema…');
        let datos;
        try {
          datos = await api('/api/esquemas', {method: 'POST', body: {archivo}});
        } catch (e) {
          toast(`${e.message} Prueba con "Que lo proponga Claude".`, 'error');
          const otra = el('button', {type: 'button', class: 'primario', onclick: () => conClaude().catch((x) => toast(x.message, 'error'))}, 'Que lo proponga Claude');
          b.nodo.after(otra);
          return;
        }
        if (!datos.nivel && nc.valores().nivel) datos.nivel = nc.valores().nivel;
        const antes = [...panel.childNodes];
        editorEsquema(panel, datos, {
          archivo,
          alternativa: () => conClaude().catch((x) => toast(x.message, 'error')),
          volver: () => panel.replaceChildren(...antes),
        });
        panel.scrollIntoView({behavior: 'smooth', block: 'start'});
      });
      return [[z.nodo, el('label', {}, 'Esquema', t), nc.nodo], b];
    },
  },
];

export async function vistaInicio(cont) {
  const panel = el('div', {class: 'panel-form', hidden: true});
  const tarjetas = OPCIONES.map((o) => {
    const t = el('button', {type: 'button', class: 'opcion', 'aria-expanded': 'false'},
      icono(o.icono, 'icono opcion-icono'), el('span', {class: 'opcion-titulo'}, o.titulo), el('span', {class: 'opcion-ayuda'}, o.ayuda));
    t.addEventListener('click', () => {
      const abierta = t.getAttribute('aria-expanded') === 'true';
      for (const x of tarjetas) x.setAttribute('aria-expanded', 'false');
      if (abierta) {
        panel.hidden = true;
        return;
      }
      t.setAttribute('aria-expanded', 'true');
      const [campos, b] = o.formulario(panel);
      const form = el('form', {class: 'formulario', novalidate: true}, el('h2', {}, o.titulo), ...campos, el('div', {class: 'botones'}, b.nodo));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        b.correr();
      });
      panel.replaceChildren(form);
      panel.hidden = false;
      panel.classList.remove('abriendo');
      void panel.offsetWidth;
      panel.classList.add('abriendo');
      const primero = form.querySelector('textarea, .zona, select');
      if (primero) primero.focus({preventScroll: true});
      panel.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest'});
    });
    return t;
  });
  cont.replaceChildren(
    el('header', {class: 'cabecera'}, el('h1', {}, '¿Qué preparas hoy?'), el('p', {class: 'suave'}, 'Elige cómo empezar. Antes de crear nada te enseño la estructura y el preview para que los apruebes.')),
    el('div', {class: 'opciones'}, tarjetas),
    panel,
  );
}
