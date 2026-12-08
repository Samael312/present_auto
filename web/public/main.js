// Enrutado por hash, tema claro/oscuro y avisos de requisitos.
import {api, el, tituloConPendientes, menuPlegadoGuardado, guardarMenuPlegado, estadoMenu} from './comun.js';
import {confirmar, icono} from './ui.js';
import {vistaInicio} from './inicio.js';
import {vistaDeck} from './deck.js';
import {vistaCurso} from './curso.js';
import {vistaMis} from './mis.js';
import {vistaPendientes} from './pendientes.js';
import {vistaEstilos} from './estilos.js';
import {vistaNuevoTemario, vistaTemario, vistaTemarios} from './temarios.js';

let cortar = null; // limpia la vista anterior (cierra EventSource, timers, teclado)
let hashActual = location.hash || '#/';
let sinPreguntar = false; // la profe ya dijo «Salir sin guardar»
let preguntando = false; // ya hay un aviso abierto: no abrir otro encima

// ---------- tema ----------
function leerTema() {
  try {
    return localStorage.getItem('tema');
  } catch {
    return null;
  }
}
function ponerTema(t) {
  if (t) document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  const oscuro = t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  const b = document.getElementById('tema');
  const txt = oscuro ? 'Modo claro' : 'Modo oscuro';
  b.title = txt;
  const span = document.createElement('span');
  span.className = 'txt';
  span.textContent = txt;
  b.replaceChildren(icono(oscuro ? 'sol' : 'luna'), span);
}
document.getElementById('tema').addEventListener('click', () => {
  const actual = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const nuevo = actual === 'dark' ? 'light' : 'dark';
  try {
    localStorage.setItem('tema', nuevo);
  } catch {
    /* sin almacenamiento: solo esta visita */
  }
  ponerTema(nuevo);
});
ponerTema(leerTema());

// ---------- menú plegable ----------
function plegarMenu(plegado, guardar) {
  const lateral = document.querySelector('.lateral');
  const b = document.getElementById('plegar');
  lateral.classList.toggle('plegado', plegado);
  const {texto: txt, expandido} = estadoMenu(plegado);
  b.setAttribute('aria-expanded', expandido);
  b.setAttribute('aria-label', txt);
  b.title = txt;
  b.querySelector('.txt').textContent = txt;
  if (guardar) guardarMenuPlegado(almacen(), plegado);
}
function almacen() {
  try {
    return localStorage;
  } catch {
    return null;
  }
}
document.getElementById('plegar').addEventListener('click', () => plegarMenu(!document.querySelector('.lateral').classList.contains('plegado'), true));
plegarMenu(menuPlegadoGuardado(almacen()), false);

// ---------- requisitos ----------
async function avisos() {
  const cont = document.getElementById('avisos');
  try {
    const {requisitos} = await api('/api/estado');
    cont.replaceChildren(...requisitos.filter((r) => !r.ok).map((r) => el('div', {class: r.id === 'env' ? 'aviso suave' : 'aviso'}, el('strong', {}, r.texto), el('span', {}, r.arreglo))));
  } catch {
    cont.replaceChildren(el('div', {class: 'aviso error'}, el('strong', {}, 'Sin conexión con la web'), el('span', {}, '¿Cerraste la ventana negra? Abre Iniciar-web.bat otra vez.')));
  }
}

// ---------- rutas ----------
async function enrutar() {
  const destino = location.hash || '#/';
  // la vista puede tener cambios sin guardar (cortar.sinGuardar): preguntar antes de irse
  if (!sinPreguntar && destino !== hashActual && cortar && cortar.sinGuardar && cortar.sinGuardar()) {
    history.replaceState(null, '', hashActual);
    if (preguntando) return;
    preguntando = true;
    let salir;
    try {
      salir = await confirmar({titulo: '¿Salir sin guardar?', texto: 'Tienes cambios sin guardar. Si sales ahora, se pierden.', si: 'Salir sin guardar', no: 'Seguir editando'});
    } finally {
      preguntando = false;
    }
    if (!salir) return;
    sinPreguntar = true;
    location.hash = destino; // vuelve a entrar por hashchange
    return;
  }
  sinPreguntar = false;
  hashActual = destino;
  if (cortar) cortar();
  cortar = null;
  const h = location.hash || '#/';
  for (const v of document.querySelectorAll('.vista')) v.hidden = true;
  let m;
  let id;
  let fn;
  if ((m = /^#\/deck\/([A-Za-z0-9_-]+)$/.exec(h))) [id, fn] = ['vista-deck', (c) => vistaDeck(c, m[1])];
  else if ((m = /^#\/curso\/([A-Za-z0-9_-]+)$/.exec(h))) [id, fn] = ['vista-curso', (c) => vistaCurso(c, m[1])];
  else if ((m = /^#\/temario\/([A-Za-z0-9_-]+)$/.exec(h))) [id, fn] = ['vista-temario', (c) => vistaTemario(c, m[1])];
  else if (h === '#/temarios') [id, fn] = ['vista-temarios', vistaTemarios];
  else if (h === '#/temarios/nuevo') [id, fn] = ['vista-temarios', vistaNuevoTemario];
  else if (h === '#/mis') [id, fn] = ['vista-mis', vistaMis];
  else if (h === '#/pendientes') [id, fn] = ['vista-pendientes', vistaPendientes];
  else if (h === '#/estilos') [id, fn] = ['vista-estilos', vistaEstilos];
  else [id, fn] = ['vista-inicio', vistaInicio];
  const RUTAS = {'vista-pendientes': 'pendientes', 'vista-mis': 'mis', 'vista-deck': 'mis', 'vista-curso': 'mis', 'vista-temarios': 'temarios', 'vista-temario': 'temarios', 'vista-estilos': 'estilos'};
  const ruta = RUTAS[id] || 'inicio';
  for (const a of document.querySelectorAll('#nav a')) a.toggleAttribute('aria-current', a.dataset.ruta === ruta);
  const cont = document.getElementById(id);
  cont.hidden = false;
  cont.classList.remove('entrando');
  void cont.offsetWidth; // reinicia la animación de entrada
  cont.classList.add('entrando');
  cortar = (await fn(cont)) || null;
  window.scrollTo({top: 0});
}

// ---------- pendientes: contador en la barra y en la pestaña ----------
let previos = null;
async function contarPendientes() {
  let lista;
  try {
    ({pendientes: lista} = await api('/api/pendientes'));
  } catch {
    return;
  }
  const n = lista.length;
  const c = document.getElementById('cuenta');
  c.textContent = String(n);
  c.hidden = !n;
  document.title = tituloConPendientes(n);
  const nuevos = previos ? lista.filter((d) => !previos.has(`${d.nombre}:${d.fase}`)) : [];
  if (nuevos.length) {
    c.classList.remove('late');
    void c.offsetWidth;
    c.classList.add('late');
  }
  previos = new Set(lista.map((d) => `${d.nombre}:${d.fase}`));
}
setInterval(contarPendientes, 8000);
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && contarPendientes());
contarPendientes();
window.addEventListener('pendientes-cambiaron', contarPendientes);

window.addEventListener('hashchange', enrutar);
avisos();
enrutar();
