// Diálogo y llamada para eliminar un deck, un curso o un temario (va a la papelera).
import {api, textosEliminar} from './comun.js';
import {confirmar, toast} from './ui.js';

/** Pide confirmación y borra. Devuelve true si se envió a la papelera. */
export async function pedirEliminar({tipo, nombre, titulo, clases = 0, curso = null}) {
  const t = textosEliminar({tipo, titulo, clases, curso});
  const valor = await confirmar({titulo: t.titulo, texto: t.texto, opciones: t.opciones});
  if (!valor) return false;
  try {
    const ruta = tipo === 'curso'
      ? `/api/cursos/${encodeURIComponent(nombre)}?modo=${valor}`
      : tipo === 'temario'
        ? `/api/temarios/${encodeURIComponent(nombre)}`
        : `/api/decks/${encodeURIComponent(nombre)}`;
    await api(ruta, {method: 'DELETE'});
  } catch (e) {
    toast(e.message, 'error');
    return false;
  }
  window.dispatchEvent(new Event('pendientes-cambiaron')); // main.js recuenta el contador
  toast('Enviado a la papelera.', 'ok');
  return true;
}
