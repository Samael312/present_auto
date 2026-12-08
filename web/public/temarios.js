// Temarios por nivel: lista, nuevo (lo escribe Claude), vista con editor, revisión MCER, exportar y crear curso.
import {ACEPTA, FASES_TEMARIO_EN_CURSO, MAX_UNIDADES, NIVELES, api, basesPorDefecto, cuentaClases, cuerpoTemario, el, escuchar, faltaEnTemario, ir, resumenTemario, subir, textoDeFase, textoNivel, trasGuardarTemario, variantePedida} from './comun.js';
import {pedirEliminar} from './eliminar.js';
import {abrirPropuestas} from './propuestas.js';
import {editorEsquema} from './esquema.js';
import {confirmar, esqueleto, progreso, registro, toast, zonaSubida} from './ui.js';

const bonito = (n) => String(n || '').replace(/_/g, ' ');
const fecha = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('es', {day: 'numeric', month: 'short', year: 'numeric'});
};

/** Botón que se bloquea mientras `fn` trabaja. Un Error sin mensaje solo lo vuelve a soltar. */
function boton(texto, fn, clase = '', attrs = {}) {
  const b = el('button', {class: clase, type: 'button', ...attrs}, texto);
  b.addEventListener('click', async () => {
    b.disabled = true;
    b.classList.add('ocupado');
    try {
      await fn();
    } catch (x) {
      if (x.message) toast(x.message, 'error');
    } finally {
      b.disabled = false;
      b.classList.remove('ocupado');
    }
  });
  return b;
}

// ---------- lista ----------
function fichaTemario(t, i) {
  return el('a', {class: 'ficha ficha-temario', style: `--i:${Math.min(i, 12)}`, href: `#/temario/${t.nombre}`},
    el('span', {class: 'temario-nivel'}, t.nivel || '?'),
    el('strong', {}, t.titulo),
    t.variante ? el('span', {class: 'suave'}, t.variante) : null,
    t.modulos ? el('span', {class: 'suave'}, resumenTemario(t)) : null,
    t.fase !== 'listo' ? el('span', {class: `fase fase-${t.fase}`}, textoDeFase(t.fase)) : null,
    t.curso ? el('span', {class: 'suave'}, `Curso: ${bonito(t.curso)}`) : null,
    el('span', {class: 'suave fecha'}, fecha(t.actualizado)));
}

function panelImportar() {
  const zona = zonaSubida({acepta: ACEPTA.esquema, texto: 'Suelta aquí el temario en Word o PDF, o haz clic para elegirlo'});
  const nivel = el('select', {}, el('option', {value: ''}, 'El que diga el documento'), NIVELES.map((n) => el('option', {value: n}, n)));
  const aviso = el('p', {class: 'suave', hidden: true});
  const importar = boton('Importar', async () => {
    const f = zona.valor();
    if (!f) throw new Error('Elige el archivo del temario.');
    aviso.hidden = false;
    try {
      const archivo = await subir(f, (p) => (aviso.textContent = `Subiendo… ${p} %`));
      aviso.textContent = 'Leyendo el temario…';
      const r = await api('/api/temarios/importar', {method: 'POST', body: {archivo, ...(nivel.value ? {nivel: nivel.value} : {})}});
      toast(r.unidades ? `Temario importado: ${resumenTemario(r)}.` : 'Temario importado.', 'ok');
      ir(`#/temario/${r.nombre}`);
    } finally {
      aviso.hidden = true;
    }
  }, 'primario');
  return el('div', {class: 'formulario panel-form', hidden: true},
    el('h2', {}, 'Importar desde Word/PDF'),
    el('p', {class: 'suave'}, 'Leo los módulos y las unidades de la tabla (Unidad · Contenido Gramatical · Vocabulario Integrado). Después puedes cambiar lo que quieras.'),
    zona.nodo,
    el('div', {class: 'fila'}, el('label', {}, 'Nivel', nivel)),
    aviso,
    el('div', {class: 'botones'}, importar));
}

export async function vistaTemarios(cont) {
  let viva = true;
  let timer = null;
  const panel = panelImportar();
  const abrir = el('button', {type: 'button', onclick: () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) panel.classList.add('abriendo');
  }}, 'Importar desde Word/PDF');
  const galeria = el('div', {class: 'galeria'}, Array.from({length: 3}, () => el('div', {class: 'ficha'}, esqueleto(3))));
  cont.replaceChildren(
    el('header', {class: 'cabecera cabecera-fila'},
      el('div', {}, el('h1', {}, 'Temarios'), el('p', {class: 'suave'}, 'El programa de cada nivel: módulos y unidades con su gramática y vocabulario.')),
      el('div', {class: 'botones'}, el('a', {class: 'boton primario', href: '#/temarios/nuevo'}, 'Nuevo temario'), abrir)),
    panel,
    el('section', {class: 'bloque-seccion'}, galeria));

  async function pintar() {
    let lista;
    try {
      ({temarios: lista} = await api('/api/temarios'));
    } catch (e) {
      galeria.replaceChildren(el('div', {class: 'aviso error'}, el('strong', {}, 'No pude cargar los temarios'), el('span', {}, e.message)));
      return;
    }
    if (!viva) return;
    galeria.replaceChildren(...(lista.length ? lista.map(fichaTemario) : [el('p', {class: 'suave'}, 'Todavía no hay ninguno. Crea uno nuevo o importa el que ya tienes en Word.')]));
    // mientras Claude escribe alguno, mirar de vez en cuando
    const enMarcha = lista.some((t) => FASES_TEMARIO_EN_CURSO.includes(t.fase) || t.fase === 'en_cola');
    if (enMarcha && !timer) timer = setInterval(pintar, 6000);
    if (!enMarcha && timer) {
      clearInterval(timer);
      timer = null;
    }
  }
  await pintar();
  return () => {
    viva = false;
    if (timer) clearInterval(timer);
  };
}

// ---------- nuevo ----------
export async function vistaNuevoTemario(cont) {
  const cabecera = el('header', {class: 'cabecera'}, el('h1', {}, 'Nuevo temario'),
    el('p', {class: 'suave'}, 'Claude escribe el temario del nivel que elijas. Luego lo puedes cambiar todo.'));
  cont.replaceChildren(cabecera, esqueleto(4));
  let lista;
  try {
    ({temarios: lista} = await api('/api/temarios'));
  } catch (e) {
    cont.replaceChildren(cabecera, el('div', {class: 'aviso error'}, el('strong', {}, 'No pude cargar los temarios'), el('span', {}, e.message)));
    return;
  }
  const conContenido = lista.filter((t) => t.modulos > 0);

  const nivel = el('select', {}, el('option', {value: ''}, 'Elige el nivel'), NIVELES.map((n) => el('option', {value: n}, n)));
  const variante = el('input', {type: 'text', maxlength: '40', placeholder: 'Por ejemplo: Adultos, Niños, Negocios'});
  const textoVariante = el('span', {}, 'Variante (opcional)');
  const bases = el('div', {class: 'fila'});
  const tendra = el('p', {class: 'suave'});
  const selects = {}; // nivel → <select> de "Basarse en"

  const contarBases = () => {
    const usados = Object.entries(selects).filter(([, s]) => s.value).map(([n, s]) => `${n} (${s.selectedOptions[0].textContent})`);
    tendra.textContent = usados.length ? `Tendrá en cuenta: ${usados.join(', ')}.` : 'No tendrá en cuenta ningún temario anterior.';
  };
  const alCambiarNivel = () => {
    const n = nivel.value;
    const pide = n && variantePedida(lista, n);
    textoVariante.textContent = pide ? `Variante (obligatoria: ya hay un temario ${n} sin variante)` : 'Variante (opcional)';
    for (const k of Object.keys(selects)) delete selects[k];
    const defecto = n ? basesPorDefecto(lista, n) : {};
    const filas = [];
    for (const nb of Object.keys(defecto)) {
      const de = conContenido.filter((t) => t.nivel === nb);
      if (!de.length) continue;
      const s = el('select', {onchange: contarBases},
        de.map((t) => el('option', {value: t.nombre, selected: t.nombre === defecto[nb]}, t.variante ? `${t.titulo} · ${t.variante}` : t.titulo)),
        el('option', {value: ''}, 'ninguno'));
      selects[nb] = s;
      filas.push(el('label', {}, `Basarse en: ${nb}`, s));
    }
    bases.replaceChildren(...filas);
    if (n) contarBases();
    else tendra.textContent = '';
  };
  nivel.addEventListener('change', alCambiarNivel);

  const modulos = el('input', {type: 'number', min: '1', max: '20', placeholder: 'Los que hagan falta'});
  const unidades = el('input', {type: 'number', min: '1', max: String(MAX_UNIDADES), placeholder: 'Las que hagan falta'});
  const publico = el('input', {type: 'text', maxlength: '200', placeholder: 'Por ejemplo: adultos que empiezan'});
  const obligados = el('textarea', {rows: '3', placeholder: 'Uno por línea. Por ejemplo: Present perfect'});
  const libre = el('textarea', {rows: '3', maxlength: '3000', placeholder: 'Cualquier otra cosa que deba tener en cuenta'});

  const generar = boton('Generar', async () => {
    if (!nivel.value) {
      nivel.focus();
      throw new Error('Elige el nivel del temario.');
    }
    if (variantePedida(lista, nivel.value) && !variante.value.trim()) {
      variante.focus();
      throw new Error(`Ya hay un temario ${nivel.value} sin variante: ponle un nombre a este (por ejemplo, Adultos).`);
    }
    const brief = {};
    if (modulos.value) brief.modulos = Number(modulos.value);
    if (unidades.value) brief.unidades = Number(unidades.value);
    if (publico.value.trim()) brief.publico = publico.value.trim();
    const temas = obligados.value.split('\n').map((x) => x.trim()).filter(Boolean);
    if (temas.length) brief.obligados = temas;
    if (libre.value.trim()) brief.texto = libre.value.trim();
    const r = await api('/api/temarios', {method: 'POST', body: {
      nivel: nivel.value,
      variante: variante.value.trim() || undefined,
      base: Object.values(selects).map((s) => s.value).filter(Boolean),
      brief: Object.keys(brief).length ? brief : undefined,
    }});
    if (r.enCola) toast('En cola: empieza solo en cuanto termine lo de ahora.');
    ir(`#/temario/${r.nombre}`);
  }, 'primario');

  cont.replaceChildren(cabecera, el('div', {class: 'formulario'},
    el('div', {class: 'fila'}, el('label', {}, 'Nivel', nivel), el('label', {}, textoVariante, variante)),
    bases, tendra,
    el('h2', {}, 'Indicaciones (opcional)'),
    el('div', {class: 'fila'}, el('label', {}, 'Número de módulos', modulos), el('label', {}, 'Número de unidades', unidades)),
    el('label', {}, 'Para quién es', publico),
    el('label', {}, 'Temas que tiene que tener', obligados),
    el('label', {}, 'Algo más', libre),
    el('div', {class: 'botones'}, generar, el('a', {class: 'boton', href: '#/temarios'}, 'Volver'))));
}

// ---------- un temario ----------
export async function vistaTemario(cont, nombre) {
  const enc = encodeURIComponent(nombre);
  const ruta = (x = '') => `/api/temarios/${enc}${x}`;
  let limpiar = [];
  let viva = true;
  let w = null; // copia editable del temario
  let sucio = false;
  let ultimo = null; // última respuesta de GET
  let descarga = null; // formato que pidió exportar esta página
  const listos = new Set(); // formatos exportados en esta visita
  let modal = null; // modal de propuestas abierto
  const muertos = new Set(); // trabajos ya acabados o perdidos (la web se reinició)
  const soltar = () => {
    for (const f of limpiar) f();
    limpiar = [];
  };
  const alSalir = (e) => {
    if (!sucio) return;
    e.preventDefault();
    e.returnValue = '';
  };
  window.addEventListener('beforeunload', alSalir);

  // ----- acciones -----
  const post = (x, body) => api(ruta(x), {method: 'POST', body});
  async function lanzar(x, body) {
    const r = await post(x, body);
    if (r.enCola) toast('En cola: empieza solo en cuanto termine lo de ahora.');
    await pintar();
  }
  const pendientesDe = (p) => (p && Array.isArray(p.sugerencias)
    ? p.sugerencias.filter((s) => s && typeof s === 'object' && (s.estado || 'pendiente') === 'pendiente').length : 0);
  /** Revisar otra vez reemplaza la revisión: con propuestas sin decidir, antes se pregunta. */
  async function revisar() {
    const pend = pendientesDe(ultimo && ultimo.revision);
    if (pend && !(await confirmar({
      titulo: 'Ya hay propuestas sin decidir',
      texto: `Tienes ${pend} ${pend === 1 ? 'propuesta' : 'propuestas'} de la revisión sin decidir. Si revisas otra vez, se pierden.`,
      si: 'Revisar otra vez',
    }))) return;
    await lanzar('/revisar');
  }

  async function guardarYa() {
    const falta = faltaEnTemario(w);
    if (falta) throw new Error(falta);
    // si otro lo cambió mientras tanto → 409 con el texto para la profe; el editor se queda como está
    const r = await api(ruta(), {method: 'PUT', body: cuerpoTemario(w)});
    trasGuardarTemario(w, r);
    sucio = false;
    toast('Temario guardado.', 'ok');
  }
  /** Antes de algo que relee el temario: si hay cambios sin guardar, ofrece guardarlos. false = no seguir. */
  async function guardadoAntes() {
    if (!sucio) return true;
    const si = await confirmar({titulo: 'Tienes cambios sin guardar', texto: 'Guárdalos antes de seguir; si no, se trabajaría con la versión anterior y los perderías.', si: 'Guardar y seguir', no: 'Volver'});
    if (!si) return false;
    await guardarYa();
    return true;
  }
  const conGuardado = (fn) => async () => {
    if (await guardadoAntes()) await fn();
  };

  async function exportar(formato) {
    descarga = formato;
    await lanzar('/exportar', {formato});
  }
  async function crearCurso() {
    const datos = await post('/curso');
    soltar();
    const caja = el('div');
    cont.replaceChildren(el('header', {class: 'cabecera'}, el('h1', {}, 'Crear curso desde el temario'),
      el('p', {class: 'suave'}, 'Una clase por unidad. El curso te avisará cuando el temario cambie.')), caja);
    editorEsquema(caja, datos, {temario: nombre, volver: () => pintar()});
  }
  async function enlazar(cursos) {
    const curso = await confirmar({
      titulo: 'Enlazar con un curso',
      texto: 'Cada clase del curso queda unida a la unidad con su mismo número. Así el curso te avisará cuando el temario cambie.',
      opciones: cursos.map((c) => ({valor: c, texto: bonito(c)})),
    });
    if (!curso) return;
    await post('/enlazar', {curso});
    toast('Curso enlazado.', 'ok');
    await pintar();
  }
  async function deshacer() {
    const texto = `El temario vuelve a como estaba antes de ese cambio. Lo que guardaste después también se pierde.${sucio ? ' También se pierden los cambios sin guardar.' : ''}`;
    const si = await confirmar({titulo: '¿Deshacer el último cambio aplicado?', texto, si: 'Deshacer'});
    if (!si) return;
    await post('/deshacer');
    sucio = false;
    toast('Cambio deshecho.', 'ok');
    await pintar();
  }
  async function sugerencia(id, accion, origen) {
    if (accion === 'aplicar' && !(await guardadoAntes())) return;
    try {
      await post(`/sugerencias/${encodeURIComponent(id)}`, {accion, origen});
      toast(accion === 'aplicar' ? 'Propuesta aplicada.' : 'Propuesta ignorada.', 'ok');
    } catch (x) {
      if (x.status !== 409) {
        toast(x.message || 'No se pudo hacer.', 'error');
        throw x;
      }
      toast(x.message, 'error'); // p. ej. «Ya no se puede aplicar»: el modal lo muestra al recargar
    }
    await pintar();
  }
  async function aplicarTodas(origen) {
    if (!(await guardadoAntes())) return;
    try {
      const r = await post('/sugerencias', {accion: 'aplicar_todas', origen});
      const no = r.noAplicables ? ` ${r.noAplicables} ya no se ${r.noAplicables === 1 ? 'podía' : 'podían'} aplicar.` : '';
      toast(`${r.aplicadas === 1 ? 'Aplicada 1 propuesta' : `Aplicadas ${r.aplicadas} propuestas`}.${no}`, r.aplicadas ? 'ok' : 'error');
    } catch (x) {
      toast(x.message || 'No se pudo hacer.', 'error');
      throw x;
    }
    await pintar();
  }

  /** Baja a la fila de la unidad y la resalta un momento. */
  function verUnidad(id) {
    const fila = cont.querySelector(`.tem-fila[data-unidad="${CSS.escape(id)}"]`);
    if (!fila) return toast('No encuentro esa unidad en el temario.', 'error');
    fila.scrollIntoView({block: 'center', behavior: 'smooth'});
    fila.classList.remove('resaltada');
    void fila.offsetWidth; // reinicia la animación si ya estaba
    fila.classList.add('resaltada');
    setTimeout(() => fila.classList.remove('resaltada'), 2000);
  }

  /** Abre el modal de propuestas de la revisión o del cambio con lo último que dio el servidor. */
  function verPropuestas(origen) {
    const datos = ultimo && ultimo[origen];
    if (!datos || !Array.isArray(datos.sugerencias) || !datos.sugerencias.length) return;
    if (modal) modal.cerrar(false);
    const e = ultimo.estado;
    const ro = FASES_TEMARIO_EN_CURSO.includes(e.fase) || e.fase === 'en_cola' || Boolean(e.trabajo && !muertos.has(e.trabajo));
    modal = abrirPropuestas({
      origen, datos, ro,
      alAplicar: (id) => sugerencia(id, 'aplicar', origen),
      alIgnorar: (id) => sugerencia(id, 'ignorar', origen),
      alAplicarTodas: () => aplicarTodas(origen),
      alVer: verUnidad,
      recargar: async () => (ultimo && ultimo[origen]) || null, // aplicar/ignorar ya repintaron: `ultimo` está al día
    });
  }

  /** Al acabar un trabajo: descarga lo exportado y avisa. */
  function alAcabar(ev) {
    const e = ultimo && ultimo.estado;
    const bien = ev.ok && e && e.fase === 'listo' && e.mensaje !== 'Cancelado.';
    if (descarga) {
      const f = descarga;
      descarga = null;
      if (bien) {
        listos.add(f);
        if (f === 'pdf') listos.add('docx'); // el PDF sale del Word
        toast(f === 'pdf' ? 'PDF listo: se está descargando.' : 'Word listo: se está descargando.', 'ok');
        location.href = ruta(`/archivo/${f}`);
        pintar();
        return;
      }
    }
    toast(bien ? 'Claude terminó.' : 'El paso terminó con un error.', bien ? 'ok' : 'error');
    // revisión o cambio recién hechos: sus propuestas se abren solas
    const origen = bien && e.ultimaAccion ? {revisar: 'revision', cambio: 'cambio'}[e.ultimaAccion.accion] : null;
    if (origen && viva) verPropuestas(origen);
  }

  // ----- editor -----
  function editor(ro) {
    const caja = el('div', {class: 'temario-editor'});
    const sinGuardar = el('span', {class: 'suave'});
    const guardar = boton('Guardar', async () => {
      await guardarYa();
      await pintar();
    }, 'primario');
    const marcar = () => {
      sucio = true;
      sinGuardar.textContent = 'Cambios sin guardar';
    };
    const cambio = () => {
      marcar();
      dibujar();
    };
    const campo = (obj, k, attrs, tag = 'input') => {
      const n = tag === 'input'
        ? el('input', {type: 'text', value: obj[k] || '', disabled: ro, ...attrs})
        : el('textarea', {disabled: ro, ...attrs}, obj[k] || '');
      n.addEventListener('input', () => {
        obj[k] = n.value;
        marcar();
      });
      return n;
    };
    const mini = (texto, fn, attrs = {}) => el('button', {type: 'button', ...attrs, class: `mini ${attrs.class || ''}`, onclick: fn}, texto);
    const subirBajar = (lista, i, d) => {
      const [x] = lista.splice(i, 1);
      lista.splice(i + d, 0, x);
      cambio();
    };
    const total = () => w.modules.reduce((s, m) => s + m.units.length, 0);

    function unidad(m, mi, u, ui, n) {
      const acciones = ro ? null : el('div', {class: 'tem-acciones'},
        mini('↑', () => subirBajar(m.units, ui, -1), {disabled: ui === 0, 'aria-label': `Subir la unidad ${n}`}),
        mini('↓', () => subirBajar(m.units, ui, 1), {disabled: ui === m.units.length - 1, 'aria-label': `Bajar la unidad ${n}`}),
        w.modules.length > 1 ? el('select', {class: 'tem-mover', 'aria-label': `Mover la unidad ${n} a otro módulo`, onchange: (e) => {
          const destino = w.modules[Number(e.target.value)];
          if (!destino) return;
          m.units.splice(ui, 1);
          destino.units.push(u);
          cambio();
        }}, el('option', {value: ''}, 'Mover a…'), w.modules.map((x, xi) => (xi === mi ? null : el('option', {value: String(xi)}, x.title || `Módulo ${xi + 1}`)))) : null,
        mini('Quitar', () => {
          m.units.splice(ui, 1);
          cambio();
        }, {class: 'peligro', 'aria-label': `Quitar la unidad ${n}`}));
      return el('div', {class: 'tem-fila', 'data-unidad': u.id || null},
        el('div', {class: 'tem-fila-cabeza'},
          el('span', {class: 'clase-n'}, String(n)),
          campo(u, 'title', {class: 'esq-tema', maxlength: '120', placeholder: 'Título de la unidad', 'aria-label': `Título de la unidad ${n}`}),
          acciones),
        el('div', {class: 'tem-campos'},
          el('label', {class: 'tem-campo'}, 'Gramática', campo(u, 'grammar', {class: 'esq-notas', rows: '2', maxlength: '1500'}, 'textarea')),
          el('label', {class: 'tem-campo'}, 'Vocabulario', campo(u, 'vocabulary', {class: 'esq-notas', rows: '2', maxlength: '1500'}, 'textarea'))));
    }

    function dibujar() {
      let n = 0;
      const lleno = total() >= MAX_UNIDADES;
      const modulos = w.modules.map((m, mi) => {
        const vacio = !m.units.length;
        const acciones = ro ? null : el('div', {class: 'botones tem-mod-acciones'},
          mini('Añadir unidad', () => {
            m.units.push({title: '', grammar: '', vocabulary: ''});
            cambio();
            const nuevos = [...caja.querySelectorAll('.esq-tema')].filter((x) => !x.value);
            if (nuevos.length) nuevos[nuevos.length - 1].focus();
          }, {disabled: lleno, title: lleno ? `Como máximo ${MAX_UNIDADES} unidades` : null}),
          mini('↑', () => subirBajar(w.modules, mi, -1), {disabled: mi === 0, 'aria-label': `Subir el módulo ${mi + 1}`}),
          mini('↓', () => subirBajar(w.modules, mi, 1), {disabled: mi === w.modules.length - 1, 'aria-label': `Bajar el módulo ${mi + 1}`}),
          mini('Quitar', () => {
            w.modules.splice(mi, 1);
            cambio();
          }, {class: 'peligro', disabled: !vacio, title: vacio ? null : 'Solo se puede quitar un módulo vacío', 'aria-label': `Quitar el módulo ${mi + 1}`}));
        return el('section', {class: 'esq-modulo tem-modulo'},
          el('div', {class: 'esq-cabeza tem-mod-cabeza'},
            campo(m, 'title', {class: 'esq-grupo', maxlength: '120', placeholder: 'Título del módulo', 'aria-label': `Título del módulo ${mi + 1}`}),
            el('span', {class: 'tem-mod-cuenta suave'}, `${m.units.length} ${m.units.length === 1 ? 'unidad' : 'unidades'}`),
            acciones),
          m.units.map((u, ui) => unidad(m, mi, u, ui, (n += 1))),
          vacio ? el('p', {class: 'suave'}, 'Módulo sin unidades.') : null);
      });
      caja.replaceChildren(
        el('div', {class: 'formulario tem-cabeza'},
          el('h2', {}, 'Datos del temario'),
          el('div', {class: 'fila'},
            el('label', {}, 'Título', campo(w, 'title', {maxlength: '200'})),
            el('label', {}, 'Subtítulo', campo(w, 'subtitle', {maxlength: '200'}))),
          el('label', {}, 'Introducción', campo(w, 'intro', {rows: '3', maxlength: '3000'}, 'textarea'))),
        el('h2', {class: 'tem-titulo-seccion'}, 'Módulos y unidades'),
        el('div', {class: 'esquema-tabla tem-tabla'}, modulos),
        ro ? null : el('div', {class: 'botones barra-esquema tem-barra'},
          guardar,
          mini('Añadir módulo', () => {
            w.modules.push({title: `Módulo ${w.modules.length + 1}: `, units: []});
            cambio();
            const t = caja.querySelectorAll('.esq-grupo');
            if (t.length) t[t.length - 1].focus();
          }),
          sinGuardar));
      if (sucio) sinGuardar.textContent = 'Cambios sin guardar';
    }
    dibujar();
    return caja;
  }

  // ----- revisión CEFR y cambio pedido: resumen + «Ver propuestas» -----
  function resumenPropuestas(origen, rev, ro) {
    if (!rev) return null;
    const sugs = Array.isArray(rev.sugerencias) ? rev.sugerencias.filter((s) => s && typeof s === 'object') : [];
    const pend = sugs.filter((s) => (s.estado || 'pendiente') === 'pendiente').length;
    const esRev = origen === 'revision';
    const clases = esRev ? cuentaClases(sugs) : null;
    const cuenta = sugs.length
      ? el('p', {class: 'prop-resumen-cuenta'}, el('strong', {}, `${pend} ${pend === 1 ? 'pendiente' : 'pendientes'} de ${sugs.length}`),
        pend ? null : el('span', {class: 'suave'}, ' · todas decididas'))
      : el('p', {class: 'suave'}, esRev ? 'Sin sugerencias: Claude no ve nada que cambiar.' : 'Claude no propuso ningún cambio.');
    const ver = sugs.length ? el('button', {type: 'button', class: pend ? 'primario' : '', 'data-propuestas': origen, onclick: () => verPropuestas(origen)}, 'Ver propuestas') : null;
    return el('section', {class: 'bloque-seccion prop-resumen'},
      el('h2', {}, esRev ? 'Revisión CEFR' : 'Cambio pedido'),
      rev.fecha ? el('p', {class: 'suave'}, `${esRev ? 'Revisado' : 'Pedido'} el ${fecha(rev.fecha)}`) : null,
      !esRev && rev.pedido ? el('blockquote', {class: 'prop-pedido'}, rev.pedido) : null,
      esRev && rev.veredicto ? el('p', {class: 'tem-veredicto'}, rev.veredicto) : null,
      clases ? el('p', {class: 'prop-clases'},
        el('span', {class: 'prop-clases-error'}, `${clases.errores} ${clases.errores === 1 ? 'error' : 'errores'}`), ' · ',
        el('span', {class: 'prop-clases-sug'}, `${clases.sugerencias} ${clases.sugerencias === 1 ? 'sugerencia' : 'sugerencias'}`)) : null,
      !esRev && rev.resumen ? el('p', {class: 'tem-veredicto'}, rev.resumen) : null,
      rev.vieja ? el('div', {class: 'aviso'}, el('strong', {}, `El temario cambió desde ${esRev ? 'esta revisión' : 'este pedido'}.`),
        el('span', {}, 'Las propuestas se comparan con el temario de ahora; alguna puede que ya no se pueda aplicar.'),
        esRev && !ro ? el('div', {class: 'botones'}, boton('Volver a revisar', conGuardado(revisar))) : null) : null,
      el('div', {class: 'botones prop-resumen-pie'}, cuenta, ver));
  }

  // ----- pintar -----
  async function pintar() {
    if (!viva) return;
    soltar();
    let d;
    try {
      d = await api(ruta());
    } catch (e) {
      cont.replaceChildren(el('header', {class: 'cabecera'}, el('h1', {}, 'No encuentro ese temario'), el('p', {class: 'suave'}, e.message)), el('a', {class: 'boton', href: '#/temarios'}, 'Ver los temarios'));
      return;
    }
    if (!viva) return;
    ultimo = d;
    window.dispatchEvent(new Event('pendientes-cambiaron')); // abrirlo lo quita de pendientes
    const e = d.estado;
    const vivo = e.trabajo && !muertos.has(e.trabajo) ? e.trabajo : null;
    const trabajando = FASES_TEMARIO_EN_CURSO.includes(e.fase) || e.fase === 'en_cola' || Boolean(vivo);
    // con cambios sin guardar se conservan, salvo que el temario del servidor sea otro (p. ej. lo cambió Claude)
    if (sucio && d.temario && w && d.temario.updated !== w.updated) {
      sucio = false;
      toast('Claude cambió el temario; tus cambios sin guardar se perdieron.', 'error');
    }
    if (!sucio) w = d.temario ? JSON.parse(JSON.stringify(d.temario)) : null;
    if (w) {
      if (!Array.isArray(w.modules)) w.modules = [];
      for (const m of w.modules) if (!Array.isArray(m.units)) m.units = [];
    }
    const ro = trabajando;
    const titulo = (w && w.title) || bonito(nombre);
    const reg = registro([], {abierto: e.fase === 'error'});

    const descargas = ['docx', 'pdf'].filter((f) => listos.has(f)).map((f) => el('a', {class: 'boton', href: ruta(`/archivo/${f}`)}, f === 'pdf' ? 'Descargar PDF' : 'Descargar Word'));
    const exportes = w && !ro ? [boton('Exportar Word', conGuardado(() => exportar('docx'))), boton('Exportar PDF', conGuardado(() => exportar('pdf')))] : [];
    const zip = d.zip || {listo: false, faltan: []};
    const zipBoton = zip.listo
      ? el('a', {class: 'boton', href: ruta('/zip')}, 'Descargar todo (.zip)')
      : el('button', {type: 'button', disabled: true, title: 'Aún falta algo para poder bajarlo todo'}, 'Descargar todo (.zip)');
    const faltan = Array.isArray(zip.faltan) ? zip.faltan : [];
    const zipFalta = !zip.listo && faltan.length ? el('ul', {class: 'suave zip-faltan'}, faltan.map((x) => el('li', {}, x))) : null;
    const resumen = w ? [`Temario ${textoNivel(w)} · ${resumenTemario(w)}`] : [e.entrada && e.entrada.nivel ? `Temario ${e.entrada.nivel}` : 'Temario'];
    const partes = [el('header', {class: 'cabecera cabecera-fila'},
      el('div', {}, el('h1', {}, titulo), el('p', {class: 'suave'}, ...resumen,
        d.curso ? [' · Curso: ', el('a', {href: `#/curso/${d.curso}`}, bonito(d.curso))] : null)),
      el('div', {class: 'tem-cabeza-botones'}, el('div', {class: 'botones'}, ...exportes, ...descargas, zipBoton), zipFalta))];

    let prog = null;
    if (trabajando) {
      const msg = e.fase === 'en_cola' ? textoDeFase('en_cola') : e.mensaje || (FASES_TEMARIO_EN_CURSO.includes(e.fase) ? textoDeFase(e.fase) : 'Haciendo el archivo…');
      prog = progreso(msg);
      limpiar.push(prog.parar);
      partes.push(prog.nodo, el('div', {class: 'botones barra-acciones'}, boton('Cancelar', async () => {
        if (!(await confirmar({titulo: '¿Cancelar este paso?', texto: 'Se deja lo que se está haciendo. El temario queda como estaba.', si: 'Cancelar paso'}))) return;
        await lanzar('/cancelar');
        toast('Paso cancelado.');
      }, 'peligro')));
    } else {
      if (e.fase === 'error' && (e.error || e.accion)) partes.push(el('div', {class: 'aviso error'}, el('strong', {}, 'Qué pasó'), el('span', {class: 'pre'}, e.error || e.accion)));
      if (e.fase === 'interrumpido') partes.push(el('div', {class: 'aviso'}, el('strong', {}, 'Se cortó a la mitad'), el('span', {}, e.mensaje === 'Cancelado.' ? 'Lo cancelaste.' : 'Se cerró la web mientras trabajaba.')));
      const cajaCambio = el('form', {class: 'cambios', hidden: true});
      const texto = el('textarea', {rows: '3', maxlength: '1500', placeholder: 'Por ejemplo: junta las unidades 4 y 5 y añade una de comida'});
      cajaCambio.append(el('label', {}, '¿Qué cambio le pido a Claude?', texto),
        el('div', {class: 'botones'}, boton('Enviar a Claude', conGuardado(async () => {
          if (!texto.value.trim()) throw new Error('Escribe qué quieres cambiar.');
          await lanzar('/cambio', {texto: texto.value});
        }), 'primario')));
      cajaCambio.addEventListener('submit', (ev) => ev.preventDefault());
      const acciones = [];
      if (['error', 'interrumpido'].includes(e.fase)) acciones.push(boton('Reintentar', conGuardado(() => lanzar('/reintentar')), 'primario'));
      if (w) {
        acciones.push(
          boton('Crear curso', conGuardado(crearCurso), e.fase === 'listo' ? 'primario' : ''),
          boton('Revisar con CEFR', conGuardado(revisar)),
          el('button', {type: 'button', onclick: async () => {
            const pend = pendientesDe(d.cambio);
            if (cajaCambio.hidden && pend && !(await confirmar({titulo: 'Ya hay propuestas sin decidir', texto: 'Si pides otro cambio, las propuestas pendientes de este se pierden.', si: 'Pedir otro'}))) return;
            cajaCambio.hidden = !cajaCambio.hidden;
            if (!cajaCambio.hidden) texto.focus();
          }}, 'Pedir cambio a Claude'));
        if (d.deshacer) acciones.push(boton('Deshacer último cambio aplicado', deshacer));
        if (Array.isArray(d.enlazables) && d.enlazables.length) acciones.push(boton('Enlazar con un curso', () => enlazar(d.enlazables)));
      }
      acciones.push(el('button', {type: 'button', class: 'peligro', onclick: async () => {
        if (await pedirEliminar({tipo: 'temario', nombre, titulo})) {
          sucio = false;
          ir('#/temarios');
        }
      }}, 'Eliminar'));
      partes.push(el('div', {class: 'botones barra-acciones'}, acciones), cajaCambio);
    }

    const bases = Array.isArray(d.bases) ? d.bases : [];
    const siguen = bases.filter((b) => b.existe);
    if (siguen.length) partes.push(el('p', {class: 'suave'}, `Se basa en: ${siguen.map((b) => bonito(b.nombre)).join(', ')}.`));
    for (const b of bases.filter((x) => !x.existe)) partes.push(el('div', {class: 'aviso suave'}, el('span', {}, `Se basaba en «${bonito(b.nombre)}», ya no existe.`)));

    if (w) partes.push(el('section', {class: 'bloque-seccion'}, editor(ro)));
    else if (trabajando) partes.push(el('section', {class: 'bloque-seccion'}, el('h2', {}, 'Módulos'), esqueleto(6)));
    partes.push(resumenPropuestas('cambio', d.cambio, ro), resumenPropuestas('revision', d.revision, ro), reg.nodo);
    cont.replaceChildren(...partes.filter(Boolean));

    if (vivo) {
      limpiar.push(escuchar(vivo, (ev) => {
        if (ev.type === 'progreso' && prog) prog.actualizar(ev);
        if (ev.type === 'log' && ev.linea) reg.agregar(ev.linea); // el trabajo repite su registro desde el principio
        if (ev.type === 'fin') {
          muertos.add(vivo); // acabado o perdido: no volver a escucharlo aunque el estado aún lo nombre
          setTimeout(async () => {
            await pintar();
            if (!ev.desconectado) alAcabar(ev);
          }, 300);
        }
      }));
    } else if (trabajando) {
      // espera su turno o el trabajo ya no se puede oír: mirar de vez en cuando
      const t = setInterval(pintar, 4000);
      limpiar.push(() => clearInterval(t));
    }
  }

  cont.replaceChildren(esqueleto(6));
  await pintar();
  const cortar = () => {
    viva = false;
    if (modal) modal.cerrar(false);
    soltar();
    window.removeEventListener('beforeunload', alSalir);
  };
  cortar.sinGuardar = () => sucio;
  return cortar;
}
