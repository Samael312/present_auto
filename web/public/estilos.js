// Estilos: la paleta de colores de cada nivel (A1–C2) para el Word/PDF del temario y las presentaciones de sus clases.
import {NIVELES, api, coloresDelWord, el, esColorHex, fichaTrasRespuesta, ordenRespuestas, paletaConPrincipal, textoAplicado, textoConfirmarAplicar, textoViejos} from './comun.js';
import {confirmar, esqueleto, toast} from './ui.js';

const ESPERA_RADIO = 400; // ms sin moverse por las paletas antes de guardar
const VARIABLES = {principal: '--pv-principal', oscuro: '--pv-oscuro', claro: '--pv-claro', tinte50: '--pv-t50', tinte100: '--pv-t100'};

/** Pone los colores de una paleta efectiva en variables CSS (solo colores #RRGGBB válidos). */
function ponerColores(nodo, p) {
  const poner = (k, v) => esColorHex(v) && nodo.style.setProperty(k, v);
  for (const [k, v] of Object.entries(VARIABLES)) poner(v, p[k]);
  (p.fondo || []).forEach((c, i) => poner(`--pv-f${i}`, c));
  (p.acentos || []).forEach((c, i) => poner(`--pv-a${i}`, c));
  const w = coloresDelWord(p);
  for (const k of ['banda', 'titulo', 'zebra', 'borde']) poner(`--pv-${k}`, w[k]);
}

/** Muestra de una paleta: el principal y sus 5 acentos. */
function muestra(p) {
  const color = el('span', {class: 'muestra-color', 'aria-hidden': 'true'},
    el('span', {class: 'muestra-acentos'}, [0, 1, 2, 3, 4].map((i) => el('span', {style: `background: var(--pv-a${i})`}))));
  ponerColores(color, p);
  return color;
}

/** Mini portada del Word del temario y mini diapositiva, en HTML y CSS. */
function vistaPrevia(nivel) {
  const filas = Array.from({length: 4}, (_, i) => el('div', {class: 'pw-fila'},
    el('span', {class: 'pw-num'}, String(i + 1)), el('span', {class: 'pw-linea'}), el('span', {class: 'pw-linea corta'})));
  const word = el('figure', {class: 'previa-caja'},
    el('div', {class: 'previa-word', 'aria-hidden': 'true'},
      el('div', {class: 'pw-banda'}, el('span', {class: 'pw-kicker'}, 'Temario'), el('strong', {}, `Inglés ${nivel}`)),
      el('div', {class: 'pw-tabla'},
        el('div', {class: 'pw-fila pw-cabeza'}, el('span', {}, 'Unidad'), el('span', {}, 'Gramática'), el('span', {}, 'Vocabulario')),
        filas)),
    el('figcaption', {}, 'Word y PDF del temario'));
  const slide = el('figure', {class: 'previa-caja'},
    el('div', {class: 'previa-slide', 'aria-hidden': 'true'},
      el('span', {class: 'ps-circulo'}),
      el('span', {class: 'ps-chip'}, `${nivel} · Unit 3`),
      el('strong', {class: 'ps-titulo'}, 'Daily routines'),
      el('span', {class: 'ps-linea'}), el('span', {class: 'ps-linea corta'}),
      el('span', {class: 'ps-acentos'}, [0, 1, 2, 3, 4].map((i) => el('span', {style: `background: var(--pv-a${i})`})))),
    el('figcaption', {}, 'Presentaciones'));
  return el('div', {class: 'estilo-previa'}, word, slide);
}

export async function vistaEstilos(cont) {
  const cabecera = el('header', {class: 'cabecera'}, el('h1', {}, 'Estilos'),
    el('p', {class: 'suave'}, 'Los colores de cada nivel: se usan en el Word y el PDF del temario y en las presentaciones de sus clases. La web no cambia de color.'));
  const avisoDanado = el('div', {class: 'aviso error', hidden: true, role: 'alert'});
  const lista = el('div', {class: 'estilos'});
  cont.replaceChildren(cabecera, esqueleto(4));
  let viva = true;
  let paletas = [];
  const tarjetas = {};

  const orden = ordenRespuestas();
  let errorPuesto = null;

  /** El aviso de archivo dañado solo se reescribe (y se anuncia) si aparece o cambia. */
  function ponerError(error) {
    const e = error || null;
    if (e === errorPuesto) return;
    errorPuesto = e;
    avisoDanado.hidden = !e;
    avisoDanado.replaceChildren(...(e ? [el('strong', {}, 'No pude leer los estilos guardados'), el('span', {}, e)] : []));
  }

  /** GET con número de orden; null si la respuesta llega vieja (antes del último guardado o fuera de orden). */
  async function pedir() {
    const n = orden.pedir();
    const d = await api('/api/estilos');
    if (!viva || !orden.vale(n)) return null;
    paletas = d.paletas;
    ponerError(d.error);
    return d;
  }

  /** Vuelve a pedir y pone las cuentas de todos los niveles. completo: además repinta del todo ese nivel. */
  async function recargar({completo = null, avisar = false} = {}) {
    let d;
    try {
      d = await pedir();
    } catch (e) {
      if (avisar) toast(e.message, 'error');
      return;
    }
    if (!d) return;
    for (const n of NIVELES) if (tarjetas[n] && d.niveles[n]) tarjetas[n].actualizar(d.niveles[n], {soloCuentas: n !== completo});
  }

  function tarjeta(nivel) {
    let ficha = null;
    let cola = Promise.resolve();
    let aplicando = false;
    let arrastrando = false;
    let esperaRadio = null; // {timer, paleta}: paleta elegida que aún no se ha guardado
    const paletaDe = (id) => paletas.find((p) => p.id === id) || paletas[0];
    const idTitulo = `estilo-${nivel}`;

    const titulo = el('h2', {id: idTitulo, tabindex: '-1'}, `Nivel ${nivel}`);
    const insignia = el('span', {class: 'estilo-nivel', 'aria-hidden': 'true'}, nivel);
    const nombre = el('p', {class: 'suave'});
    const estado = el('span', {class: 'estilo-estado', 'aria-live': 'polite'});

    const radios = paletas.map((p) => {
      const input = el('input', {type: 'radio', name: `paleta-${nivel}`, value: p.id, class: 'oculto'});
      input.addEventListener('change', () => input.checked && elegirPaleta(p.id));
      return {id: p.id, input, nodo: el('label', {class: 'muestra'}, input, muestra(p), el('span', {class: 'muestra-nombre'}, p.nombre))};
    });
    const grupo = el('fieldset', {class: 'estilo-paletas'}, el('legend', {}, 'Paleta'), el('div', {class: 'muestras'}, radios.map((r) => r.nodo)));

    const color = el('input', {type: 'color', class: 'estilo-color-input'});
    const hex = el('code', {class: 'estilo-hex', 'aria-hidden': 'true'});
    const volver = el('button', {type: 'button', class: 'mini'}, 'Volver al color de la paleta');
    const corregido = el('p', {class: 'estilo-corregido', hidden: true}, el('span', {class: 'estilo-corregido-punto', 'aria-hidden': 'true'}), 'Oscurecido para que el texto se lea');
    const anuncio = el('span', {class: 'oculto', 'aria-live': 'polite'});
    const previa = vistaPrevia(nivel);

    const viejos = el('span', {class: 'estilo-viejos'});
    const aplicar = el('button', {type: 'button', class: 'primario'}, `Aplicar a todo ${nivel}`);
    const nodo = el('article', {class: 'estilo-tarjeta', 'aria-labelledby': idTitulo, style: `--i:${NIVELES.indexOf(nivel)}`},
      el('header', {class: 'estilo-cabeza'}, insignia, el('div', {}, titulo, nombre), estado),
      el('div', {class: 'estilo-cuerpo'},
        el('div', {class: 'estilo-controles'},
          grupo,
          el('div', {class: 'estilo-color'},
            el('label', {class: 'estilo-color-etiqueta'}, 'Color principal', el('span', {class: 'estilo-color-fila'}, color, hex)),
            volver),
          corregido, anuncio),
        previa),
      el('footer', {class: 'estilo-pie'}, viejos, aplicar));

    const pintarColores = (p, fueCorregido) => {
      ponerColores(nodo, p);
      if (fueCorregido && corregido.hidden) anuncio.textContent = 'Oscurecido para que el texto se lea';
      if (!fueCorregido) anuncio.textContent = '';
      corregido.hidden = !fueCorregido;
    };
    /** Subtítulo y «Volver» según la paleta y el color que se ven ahora. */
    const pintarNombre = (pal, principal) => {
      const propio = esColorHex(principal) && principal.toUpperCase() !== pal.principal.toUpperCase();
      nombre.textContent = propio ? `${pal.nombre} · color propio` : pal.nombre;
      volver.disabled = !propio;
    };
    const paletaVista = () => (esperaRadio ? esperaRadio.paleta : ficha.paleta);

    // en vivo mientras se arrastra; se guarda al soltar
    color.addEventListener('input', () => {
      if (!ficha) return;
      arrastrando = true;
      hex.textContent = color.value.toUpperCase();
      const pal = paletaDe(paletaVista());
      const local = paletaConPrincipal(pal, color.value);
      pintarColores(local.paleta, local.corregido);
      pintarNombre(pal, color.value);
    });
    color.addEventListener('blur', () => { arrastrando = false; }); // cerrar el selector sin «change»
    color.addEventListener('change', () => {
      arrastrando = false;
      if (ficha) guardar({paleta: paletaVista(), principal: color.value});
    });
    volver.addEventListener('click', () => ficha && guardar({paleta: paletaVista(), principal: null}));

    /** Elegir paleta: se ve al momento y se guarda cuando la profe deja de moverse (flechas del teclado). */
    function elegirPaleta(id) {
      if (!ficha) return;
      if (esperaRadio) clearTimeout(esperaRadio.timer);
      esperaRadio = {paleta: id, timer: setTimeout(soltarRadio, ESPERA_RADIO)};
      const pal = paletaDe(id);
      color.value = pal.principal.toLowerCase();
      hex.textContent = pal.principal.toUpperCase();
      pintarColores(pal, false);
      pintarNombre(pal, null);
    }
    function soltarRadio() {
      if (!esperaRadio) return null;
      clearTimeout(esperaRadio.timer);
      const {paleta} = esperaRadio;
      esperaRadio = null;
      return guardar({paleta, principal: null});
    }

    aplicar.addEventListener('click', async () => {
      if (!ficha) return;
      const si = await confirmar({titulo: `¿Aplicar los colores a todo ${nivel}?`, texto: textoConfirmarAplicar(ficha.total), si: `Aplicar a todo ${nivel}`, no: 'Volver', seguro: true});
      if (!si) return;
      aplicando = true;
      aplicar.disabled = true;
      aplicar.classList.add('ocupado');
      try {
        const r = await api(`/api/estilos/${nivel}/aplicar`, {method: 'POST', body: {}});
        toast(textoAplicado(r), r.saltados ? 'info' : 'ok');
        window.dispatchEvent(new Event('pendientes-cambiaron'));
      } catch (e) {
        toast(e.message, 'error');
      } finally {
        aplicando = false;
        aplicar.classList.remove('ocupado');
        pintarCuentas();
        await recargar();
        (aplicar.disabled ? titulo : aplicar).focus();
      }
    });

    /** PUT y después GET; uno detrás de otro aunque la profe cambie rápido. La tarjeta se repinta con la respuesta
     *  del PUT; si falla, con un GET nuevo. Los demás niveles solo ponen sus cuentas. */
    function guardar(cuerpo) {
      cola = cola.then(async () => {
        nodo.classList.add('guardando');
        estado.textContent = 'Guardando…';
        let ok = false;
        try {
          const r = await api(`/api/estilos/${nivel}`, {method: 'PUT', body: cuerpo});
          orden.trasGuardar();
          ok = true;
          estado.textContent = 'Guardado';
          if (viva && r.nivel) actualizar(r.nivel);
        } catch (e) {
          estado.textContent = '';
          toast(e.message, 'error');
        } finally {
          nodo.classList.remove('guardando');
          await recargar({completo: ok ? null : nivel});
        }
      });
      return cola;
    }

    function pintarCuentas() {
      viejos.textContent = ficha.total ? textoViejos(ficha.viejos) : `${textoViejos(ficha.viejos)} · nada que volver a exportar ahora`;
      viejos.classList.toggle('hay', ficha.viejos > 0);
      aplicar.disabled = aplicando || !ficha.total;
    }

    /** soloCuentas: solo viejos y total (nunca paleta ni color). Lo completo espera si la profe aún está eligiendo. */
    function actualizar(f, {soloCuentas = false} = {}) {
      const parcial = soloCuentas || esperaRadio || arrastrando;
      ficha = fichaTrasRespuesta(ficha, f, soloCuentas);
      pintarCuentas();
      if (parcial) return; // parcial: no se repintan los controles (la profe aún elige o arrastra)
      const pal = paletaDe(f.paleta);
      for (const r of radios) r.input.checked = r.id === f.paleta;
      const propio = esColorHex(f.principal) && f.principal.toUpperCase() !== pal.principal.toUpperCase();
      const elegido = propio ? f.principal : pal.principal;
      if (esColorHex(elegido)) color.value = elegido.toLowerCase();
      hex.textContent = color.value.toUpperCase();
      pintarNombre(pal, f.principal);
      pintarColores(f.efectivo, f.corregido);
    }

    return {nivel, nodo, actualizar, soltarRadio};
  }

  let d;
  try {
    d = await pedir();
  } catch (e) {
    cont.replaceChildren(cabecera, el('div', {class: 'aviso error'}, el('strong', {}, 'No pude cargar los estilos'), el('span', {}, e.message)));
    return () => (viva = false);
  }
  if (!d) return null;
  for (const n of NIVELES) {
    tarjetas[n] = tarjeta(n);
    tarjetas[n].actualizar(d.niveles[n]);
  }
  lista.replaceChildren(...NIVELES.map((n) => tarjetas[n].nodo));
  // el primer pintado no anuncia «Oscurecido…»: solo cuando aparece después
  for (const a of lista.querySelectorAll('.oculto[aria-live]')) a.textContent = '';
  cont.replaceChildren(cabecera, avisoDanado, lista);

  // lo viejo baja a medida que la cola exporta
  const t = setInterval(() => recargar(), 10000);
  return () => {
    for (const n of NIVELES) tarjetas[n].soltarRadio(); // una paleta elegida justo antes de salir se guarda igual
    viva = false;
    clearInterval(t);
  };
}
