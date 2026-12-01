// Enrutado por hash, tema claro/oscuro y avisos de requisitos.
import {api, el, tituloConPendientes} from './comun.js';
import {icono} from './ui.js';
import {vistaInicio} from './inicio.js';
import {vistaDeck} from './deck.js';
import {vistaCurso} from './curso.js';
import {vistaMis} from './mis.js';
import {vistaPendientes} from './pendientes.js';

let cortar = null; // limpia la vista anterior (cierra EventSource, timers, teclado)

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
  b.replaceChildren(icono(oscuro ? 'sol' : 'luna'), oscuro ? 'Modo claro' : 'Modo oscuro');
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
  if (cortar) cortar();
  cortar = null;
  const h = location.hash || '#/';
  for (const v of document.querySelectorAll('.vista')) v.hidden = true;
  let m;
  let id;
  let fn;
  if ((m = /^#\/deck\/([A-Za-z0-9_-]+)$/.exec(h))) [id, fn] = ['vista-deck', (c) => vistaDeck(c, m[1])];
  else if ((m = /^#\/curso\/([A-Za-z0-9_-]+)$/.exec(h))) [id, fn] = ['vista-curso', (c) => vistaCurso(c, m[1])];
  else if (h === '#/mis') [id, fn] = ['vista-mis', vistaMis];
  else if (h === '#/pendientes') [id, fn] = ['vista-pendientes', vistaPendientes];
  else [id, fn] = ['vista-inicio', vistaInicio];
  const ruta = id === 'vista-pendientes' ? 'pendientes' : id === 'vista-mis' || id === 'vista-deck' || id === 'vista-curso' ? 'mis' : 'inicio';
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

window.addEventListener('hashchange', enrutar);
avisos();
enrutar();
