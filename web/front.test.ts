// Funciones puras del navegador (web/public/comun.js) y el esqueleto de index.html.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {describe, expect, it} from 'vitest';
import {etapaDeFase, textoDeFase, botonesDeFase, mb, reloj, tipoDeLinea, ACEPTA, agrupar, carpetas, resumenCurso, tituloConPendientes, ESTADOS_EN_CURSO, textosEliminar, presentacionesDe, textoNivel, resumenTemario, basesPorDefecto, variantePedida, etiquetaSugerencia, textoCambioSync, faltaEnTemario, cuerpoTemario, trasGuardarTemario, diffPalabras, cuentaClases, cuentaListo, esColorHex, corregirPrincipal, paletaConPrincipal, coloresDelWord, textoViejos, textoConfirmarAplicar, textoAplicado, ordenRespuestas, menuPlegadoGuardado, guardarMenuPlegado, estadoMenu, fichaTrasRespuesta} from './public/comun.js';
import * as servidorEstilos from './estilos.js';

describe('comun', () => {
  it('etapaDeFase', () => {
    expect(etapaDeFase('nueva')).toBe('estructura');
    expect(etapaDeFase('estructurando')).toBe('estructura');
    expect(etapaDeFase('estructura')).toBe('estructura');
    expect(etapaDeFase('planificando')).toBe('preview');
    expect(etapaDeFase('revision')).toBe('preview');
    expect(etapaDeFase('exportando')).toBe('exportar');
    expect(etapaDeFase('listo')).toBe('listo');
  });
  it('textoDeFase en español para todas', () => {
    for (const f of ['nueva', 'estructurando', 'estructura', 'planificando', 'revision', 'exportando', 'listo', 'error', 'necesita_accion', 'interrumpido']) {
      expect(textoDeFase(f)).toMatch(/\S/);
      expect(textoDeFase(f)).not.toBe(f);
    }
  });
  it('botonesDeFase', () => {
    expect(botonesDeFase('estructura')).toEqual(['aprobar', 'cambios']);
    expect(botonesDeFase('revision', {preview: true})).toEqual(['aprobar', 'cambios']);
    expect(botonesDeFase('revision', {preview: false})).toEqual(['preview', 'cambios']);
    expect(botonesDeFase('listo')).toEqual(['pdf', 'pptx', 'carpeta', 'cambios']);
    expect(botonesDeFase('error')).toEqual(['reintentar']);
    expect(botonesDeFase('interrumpido')).toEqual(['reintentar']);
    expect(botonesDeFase('necesita_accion')).toEqual(['reintentar']);
    expect(botonesDeFase('planificando')).toEqual(['cancelar']);
    expect(botonesDeFase('nueva')).toEqual([]);
  });
  it('mb y en curso', () => {
    expect(mb(500)).toBe('1 KB');
    expect(mb(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(ESTADOS_EN_CURSO).toEqual(['estructurando', 'planificando', 'exportando']);
  });
});

describe('nuevas utilidades', () => {
  it('reloj', () => {
    expect(reloj(0)).toBe('0:00');
    expect(reloj(65_000)).toBe('1:05');
    expect(reloj(3_725_000)).toBe('1:02:05');
  });
  it('tipoDeLinea', () => {
    expect(tipoDeLinea('== Claude (estructura) ==')).toBe('paso');
    expect(tipoDeLinea('> Write decks/T.deck.json')).toBe('claude');
    expect(tipoDeLinea('! permiso denegado')).toBe('error');
    expect(tipoDeLinea('FALLO en el paso: validar')).toBe('error');
    expect(tipoDeLinea('Aviso: imagen no encontrada')).toBe('aviso');
    expect(tipoDeLinea('Imagen 2/6')).toBe('motor');
  });
  it('Word y PDF en guion y esquema', () => {
    for (const k of ['guion', 'esquema'] as const) for (const x of ['.docx', '.pdf', '.md', '.txt']) expect(ACEPTA[k].split(',')).toContain(x);
  });
});

describe('index.html', () => {
  it('tiene las vistas y carga main.js como módulo', () => {
    const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
    for (const id of ['vista-inicio', 'vista-deck', 'vista-curso', 'vista-mis', 'vista-estilos', 'avisos']) expect(html).toContain(`id="${id}"`);
    expect(html).toMatch(/<script type="module" src="main\.js"><\/script>/);
  });
  it('los módulos importados existen', () => {
    const dir = path.join(__dirname, 'public');
    for (const f of ['main.js', 'comun.js', 'ui.js', 'esquema.js', 'pendientes.js', 'inicio.js', 'deck.js', 'curso.js', 'mis.js', 'estilos.js', 'style.css']) expect(fs.existsSync(path.join(dir, f))).toBe(true);
  });
});

describe('agrupar clases por módulo', () => {
  it('mantiene el orden y agrupa seguidas', () => {
    const items = [{group: 'M1', topic: 'a'}, {group: 'M1', topic: 'b'}, {group: 'M2', topic: 'c'}, {topic: 'd'}];
    expect(agrupar(items).map((g) => [g.grupo, g.filas.map((f) => f.i)])).toEqual([['M1', [0, 1]], ['M2', [2]], ['', [3]]]);
  });
});

describe('cola, carpetas y pendientes', () => {
  it('en_cola se puede cancelar y tiene texto', () => {
    expect(botonesDeFase('en_cola')).toEqual(['cancelar']);
    expect(textoDeFase('en_cola')).toMatch(/cola/i);
  });
  it('agrupar por otra clave', () => {
    expect(agrupar([{grupo: 'M1'}, {grupo: 'M1'}], 'grupo').map((g) => g.filas.length)).toEqual([2]);
  });
  it('carpetas mete las clases dentro de su curso', () => {
    const lista = [
      {nombre: 'A', tipo: 'deck'},
      {nombre: 'C', tipo: 'curso'},
      {nombre: 'C1', tipo: 'deck', curso: 'C'},
      {nombre: 'H', tipo: 'deck', curso: 'Borrado'},
    ];
    const r = carpetas(lista);
    expect(r.map((x) => x.nombre)).toEqual(['A', 'C', 'H']);
    expect(r[1].clases.map((x) => x.nombre)).toEqual(['C1']);
  });
  it('resumenCurso y título', () => {
    expect(resumenCurso([{fase: 'listo'}, {fase: 'revision'}, {fase: 'nueva'}, {fase: 'estructurando'}])).toEqual({total: 4, listas: 1, pendientes: 1, trabajando: 1});
    expect(tituloConPendientes(0)).toBe('Presentaciones');
    expect(tituloConPendientes(3)).toBe('(3) Presentaciones');
  });
});

describe('presentacionesDe', () => {
  it('cuenta solo las clases con presentación (no las nuevas)', () => {
    expect(presentacionesDe([{fase: 'listo'}, {fase: 'nueva'}, {fase: 'revision'}])).toBe(2);
    expect(presentacionesDe([])).toBe(0);
  });
});

describe('textosEliminar', () => {
  it('curso ofrece solo y todo con el número de clases', () => {
    const t = textosEliminar({tipo: 'curso', titulo: 'A1', clases: 21});
    expect(t.opciones.map((o) => o.valor)).toEqual(['solo', 'todo']);
    expect(t.opciones[1].texto).toBe('Curso y sus 21 presentaciones');
  });
  it('una clase avisa que sigue en el curso', () => {
    expect(textosEliminar({tipo: 'deck', titulo: 'U5', curso: 'A1'}).texto).toMatch(/seguirá en el curso/);
  });
  it('un deck suelto no menciona el curso', () => {
    const t = textosEliminar({tipo: 'deck', titulo: 'X'});
    expect(t.titulo).toBe('¿Eliminar «X»?');
    expect(t.texto).toBe('Va a la papelera. Puedes recuperarla desde allí.');
  });
});

describe('temarios', () => {
  it('textoNivel con y sin variante', () => {
    expect(textoNivel({nivel: 'A2', variante: 'Adultos'})).toBe('A2 · Adultos');
    expect(textoNivel({nivel: 'B1', variante: null})).toBe('B1');
    expect(textoNivel({level: 'C1', variant: 'Negocios'})).toBe('C1 · Negocios');
    expect(textoNivel({})).toBe('Sin nivel');
  });
  it('resumenTemario de la lista y del temario', () => {
    expect(resumenTemario({modulos: 6, unidades: 22})).toBe('6 módulos · 22 unidades');
    expect(resumenTemario({modulos: 1, unidades: 1})).toBe('1 módulo · 1 unidad');
    expect(resumenTemario({modules: [{units: [{}, {}]}, {units: [{}]}]})).toBe('2 módulos · 3 unidades');
    expect(resumenTemario({modules: []})).toBe('0 módulos · 0 unidades');
  });
  it('basesPorDefecto: el más reciente de cada nivel menor', () => {
    const lista = [
      {nombre: 'A1_viejo', nivel: 'A1', modulos: 2, actualizado: '2026-01-01T00:00:00Z'},
      {nombre: 'A1_nuevo', nivel: 'A1', modulos: 2, actualizado: '2026-06-01T00:00:00Z'},
      {nombre: 'A2_sin_archivo', nivel: 'A2', modulos: 0, actualizado: '2026-07-01T00:00:00Z'},
      {nombre: 'B2', nivel: 'B2', modulos: 3, actualizado: '2026-07-01T00:00:00Z'},
    ];
    expect(basesPorDefecto(lista, 'B1')).toEqual({A1: 'A1_nuevo', A2: null});
    expect(basesPorDefecto(lista, 'A1')).toEqual({});
    expect(basesPorDefecto(lista, 'C2')).toEqual({A1: 'A1_nuevo', A2: null, B1: null, B2: 'B2', C1: null});
  });
  it('variantePedida si ya hay uno de ese nivel sin variante', () => {
    const lista = [{nombre: 'X', nivel: 'A1', variante: null}, {nombre: 'Y', nivel: 'A2', variante: 'Niños'}];
    expect(variantePedida(lista, 'A1')).toBe(true);
    expect(variantePedida(lista, 'A2')).toBe(false);
    expect(variantePedida(lista, 'B1')).toBe(false);
  });
  it('textoCambioSync: nueva, quitada y cambiada', () => {
    expect(textoCambioSync({tipo: 'nueva', clase: 23, despues: {class: 23, topic: 'Viajes'}})).toBe('Nueva: Clase 23 «Viajes»');
    expect(textoCambioSync({tipo: 'quitada', clase: 4, antes: {class: 4, topic: 'Ropa'}})).toBe('Quitada: Clase 4 «Ropa»');
    const antes = {class: 5, topic: 'Comida', notes: 'a', group: 'M1'};
    expect(textoCambioSync({tipo: 'cambiada', clase: 5, antes, despues: {...antes, class: 6, notes: 'b'}})).toBe('Cambiada: Clase 5 «Comida» (número 5 → 6, gramática o vocabulario)');
    expect(textoCambioSync({tipo: 'cambiada', clase: 5, antes, despues: {...antes, topic: 'Bebida', group: 'M2'}})).toBe('Cambiada: Clase 5 «Comida» (tema, módulo)');
  });
  it('faltaEnTemario: textos claros y null si está bien', () => {
    const u = (title: string) => ({title, grammar: '', vocabulary: ''});
    const bien = {title: 'PROGRAMA A2', subtitle: 'Temario', modules: [{title: 'M1', units: [u('Hola')]}]};
    expect(faltaEnTemario(bien)).toBeNull();
    expect(faltaEnTemario({...bien, title: '  '})).toBe('Falta el título del temario.');
    expect(faltaEnTemario({...bien, subtitle: ''})).toBe('Falta el subtítulo del temario.');
    expect(faltaEnTemario({...bien, modules: [{title: '', units: [u('a')]}]})).toBe('El módulo 1 no tiene título.');
    expect(faltaEnTemario({...bien, modules: [{title: 'M1', units: [u('a'), u('')]}]})).toBe('La unidad 2 no tiene título.');
    expect(faltaEnTemario({...bien, modules: [{title: 'M1', units: []}]})).toBe('El temario necesita al menos una unidad.');
    expect(faltaEnTemario({...bien, modules: [{title: 'M1', units: Array.from({length: 41}, () => u('x'))}]})).toBe('Un temario puede tener como máximo 40 unidades.');
  });
  it('guardar: manda el updated que cargó y luego se queda con el del servidor', () => {
    const w = {title: 'T', subtitle: 'S', intro: '', modules: [], updated: '2026-12-01T10:00:00Z', name: 'X', base: []};
    expect(cuerpoTemario(w)).toEqual({title: 'T', subtitle: 'S', intro: '', modules: [], updated: '2026-12-01T10:00:00Z'});
    trasGuardarTemario(w, {temario: {updated: '2026-12-02T10:00:00Z'}});
    expect(w.updated).toBe('2026-12-02T10:00:00Z');
    trasGuardarTemario(w, {});
    expect(w.updated).toBe('2026-12-02T10:00:00Z');
    const js = fs.readFileSync(path.join(__dirname, 'public', 'temarios.js'), 'utf8');
    expect(js).toMatch(/body: cuerpoTemario\(w\)/);
    expect(js).toMatch(/trasGuardarTemario\(w, /);
  });
  it('etiquetaSugerencia por tipo', () => {
    expect(etiquetaSugerencia('falta')).toBe('+ Falta');
    expect(etiquetaSugerencia('sobra')).toBe('− Sobra');
    expect(etiquetaSugerencia('cambiar')).toBe('~ Cambiar');
    expect(etiquetaSugerencia('reorganizar')).toBe('⇅ Reorganizar');
    expect(etiquetaSugerencia('otra')).toBe('Sugerencia');
  });
  it('fases de Claude con temarios tienen texto', () => {
    for (const f of ['generando', 'cambiando', 'revisando']) expect(textoDeFase(f)).toMatch(/temario/);
  });
  it('eliminar un temario: un botón y va a la papelera', () => {
    const t = textosEliminar({tipo: 'temario', titulo: 'PROGRAMA A2'});
    expect(t.titulo).toBe('¿Eliminar el temario «PROGRAMA A2»?');
    expect(t.texto).toMatch(/papelera/);
    expect(t.opciones).toEqual([{valor: true, texto: 'Eliminar', clase: 'peligro'}]);
    const js = fs.readFileSync(path.join(__dirname, 'public', 'eliminar.js'), 'utf8');
    expect(js).toContain('/api/temarios/');
  });
  it('index.html, main.js y temarios.js tienen la sección', () => {
    const dir = path.join(__dirname, 'public');
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
    for (const id of ['vista-temarios', 'vista-temario']) expect(html).toContain(`id="${id}"`);
    // Temarios entre Crear y Mis presentaciones
    expect(html).toMatch(/data-ruta="inicio"[^>]*>.*?Crear<\/span><\/a>\s*<a href="#\/temarios" data-ruta="temarios"[^>]*>.*?Temarios<\/span><\/a>\s*<a href="#\/mis"/);
    const main = fs.readFileSync(path.join(dir, 'main.js'), 'utf8');
    expect(main).toMatch(/from '\.\/temarios\.js'/);
    for (const r of ['#/temarios', '#/temarios/nuevo', 'vistaTemario(c, m[1])']) expect(main).toContain(r);
    const js = fs.readFileSync(path.join(dir, 'temarios.js'), 'utf8');
    for (const f of ['vistaTemarios', 'vistaTemario', 'vistaNuevoTemario']) expect(js).toMatch(new RegExp(`export (async )?function ${f}[(]`));
    expect(js).not.toMatch(/\b(confirm|alert)\(/);
  });
});

describe('diffPalabras', () => {
  it('cambio al final', () => {
    expect(diffPalabras('To Be (afirmativas).', 'To Be (afirmativas) y a/an.')).toEqual([
      {tipo: 'igual', texto: 'To Be '},
      {tipo: 'menos', texto: '(afirmativas).'},
      {tipo: 'mas', texto: '(afirmativas) y a/an.'},
    ]);
  });
  it('menos antes que mas', () => {
    expect(diffPalabras('a b c', 'a x c')).toEqual([
      {tipo: 'igual', texto: 'a '},
      {tipo: 'menos', texto: 'b '},
      {tipo: 'mas', texto: 'x '},
      {tipo: 'igual', texto: 'c'},
    ]);
  });
  it('concatenaciones reconstruyen antes y despues', () => {
    const pares = [['a b c d', 'a c d e'], ['  hola mundo', 'hola  mundo feliz'], ['x y z', 'z y x']];
    for (const [a, d] of pares) {
      const r = diffPalabras(a, d);
      expect(r.filter((p) => p.tipo !== 'mas').map((p) => p.texto).join('')).toBe(a);
      expect(r.filter((p) => p.tipo !== 'menos').map((p) => p.texto).join('')).toBe(d);
    }
  });
  it('iguales y vacío', () => {
    expect(diffPalabras('a b', 'a b')).toEqual([{tipo: 'igual', texto: 'a b'}]);
    expect(diffPalabras('', 'a b')).toEqual([{tipo: 'mas', texto: 'a b'}]);
  });
  it('textos enormes sin LCS', () => {
    const a = 'a '.repeat(2000), d = 'b '.repeat(2000);
    expect(diffPalabras(a, d)).toEqual([{tipo: 'menos', texto: a}, {tipo: 'mas', texto: d}]);
  });
});

describe('cuentaClases', () => {
  it('cuenta errores y sugerencias pendientes', () => {
    const sugs = [
      {clase: 'error'}, {clase: 'error', estado: 'pendiente'}, {clase: 'sugerencia'},
      {clase: 'error', estado: 'ignorada'}, {clase: 'sugerencia', estado: 'aplicada'},
    ];
    expect(cuentaClases(sugs)).toEqual({errores: 2, sugerencias: 1});
  });
  it('null si ninguna trae clase (revisión vieja)', () => {
    expect(cuentaClases([{tipo: 'falta'}, {tipo: 'sobra', estado: 'ignorada'}])).toBeNull();
    expect(cuentaClases([])).toBeNull();
    expect(cuentaClases(undefined)).toBeNull();
  });
});

describe('cuentaListo', () => {
  const sugs = [
    {clase: 'error', estado: 'aplicada'}, {clase: 'sugerencia', estado: 'aplicada'}, {clase: 'sugerencia', estado: 'aplicada'},
    {clase: 'error', estado: 'ignorada'}, {clase: 'sugerencia', estado: 'no_aplicable'}, {clase: 'sugerencia'}, {clase: 'error'},
  ];
  it('cuenta sobre la lista completa aunque «Solo errores» esté puesto', () => {
    expect(cuentaListo(sugs, true)).toEqual({aplicadas: 3, ignoradas: 1, noAplicables: 1, ocultas: 1});
  });
  it('sin filtro no hay ocultas', () => {
    expect(cuentaListo(sugs, false)).toEqual({aplicadas: 3, ignoradas: 1, noAplicables: 1, ocultas: 0});
    expect(cuentaListo(undefined, true)).toEqual({aplicadas: 0, ignoradas: 0, noAplicables: 0, ocultas: 0});
  });
});

describe('estilos por nivel', () => {
  const srv = (servidorEstilos as any).default || servidorEstilos;
  const paletas = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'paletas.json'), 'utf8')).paletas;
  it('el menú tiene «Estilos» y la ruta va a su vista', () => {
    const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
    expect(html).toMatch(/<a href="#\/estilos" data-ruta="estilos"[^>]*>.*Estilos<\/span><\/a>/);
    const main = fs.readFileSync(path.join(__dirname, 'public', 'main.js'), 'utf8');
    expect(main).toContain("'vista-estilos': 'estilos'");
    expect(main).toContain("h === '#/estilos'");
  });
  it('fichaTrasRespuesta: el PUT guarda la paleta nueva aunque se esté arrastrando; el sondeo solo las cuentas', () => {
    const vieja = {paleta: 'oceano', principal: null, viejos: 1, total: 2};
    const nueva = {paleta: 'bosque', principal: null, viejos: 2, total: 3};
    expect(fichaTrasRespuesta(vieja, nueva, false)).toBe(nueva);
    expect(fichaTrasRespuesta(null, nueva, true)).toBe(nueva);
    expect(fichaTrasRespuesta(vieja, nueva, true)).toEqual({paleta: 'oceano', principal: null, viejos: 2, total: 3});
  });
  it('deck.js enseña el error de un reexportar fallido (fase listo)', () => {
    const js = fs.readFileSync(path.join(__dirname, 'public', 'deck.js'), 'utf8');
    expect(js).toContain("e.fase === 'listo' && e.error");
    expect(js).toContain('No pude volver a exportar con los colores nuevos');
  });
  it('esColorHex', () => {
    expect(esColorHex('#1e6fa8')).toBe(true);
    expect(esColorHex('#1E6FA8')).toBe(true);
    expect(esColorHex('1E6FA8')).toBe(false);
    expect(esColorHex('#1E6FA')).toBe(false);
    expect(esColorHex(null)).toBe(false);
  });
  it('la vista previa da los mismos colores que el servidor', () => {
    const colores = ['#1e6fa8', '#FFFF00', '#ffffff', '#000000', '#E91E8C', '#7fdbff', '#2ecc40', '#ff851b', '#b10dc9', '#aaaaaa', '#123456', '#f0f0f0'];
    for (const c of colores) expect(corregirPrincipal(c)).toBe(srv.corregirContraste(c));
    for (const p of paletas) {
      for (const c of [null, p.principal, p.principal.toLowerCase(), ...colores]) {
        const {paleta, corregido} = paletaConPrincipal(p, c);
        const esperado = srv.derivar(p, c);
        expect(paleta).toEqual(esperado);
        const propio = c && c.toUpperCase() !== p.principal.toUpperCase() ? c.toUpperCase() : null;
        expect(corregido).toBe(Boolean(propio) && srv.corregirContraste(propio) !== propio);
        const w = srv.coloresWord(esperado);
        expect(coloresDelWord(paleta)).toEqual({banda: `#${w.banda}`, titulo: `#${w.titulo}`, zebra: `#${w.zebra}`, borde: `#${w.borde}`});
      }
    }
  });
  it('paletaConPrincipal no cambia la paleta original', () => {
    const p = paletas[0];
    const copia = JSON.parse(JSON.stringify(p));
    paletaConPrincipal(p, '#FFFF00');
    expect(p).toEqual(copia);
    expect(paletaConPrincipal(p, '#FFFF00').corregido).toBe(true);
    expect(paletaConPrincipal(p, '#123456').corregido).toBe(false);
    expect(coloresDelWord(p)).toEqual({banda: '#1B365D', titulo: '#D4E3EB', zebra: '#F0F4F8', borde: '#CBD5E0'});
  });
  it('textos de material viejo y de «Aplicar a todo»', () => {
    expect(textoViejos(0)).toBe('0 archivos con colores viejos');
    expect(textoViejos(1)).toBe('1 archivo con colores viejos');
    expect(textoViejos(4)).toBe('4 archivos con colores viejos');
    expect(textoConfirmarAplicar(5)).toBe('Se volverán a exportar 5 archivos en segundo plano.');
    expect(textoConfirmarAplicar(1)).toBe('Se volverá a exportar 1 archivo en segundo plano.');
    expect(textoAplicado({encolados: 3, saltados: 0})).toBe('Puse 3 archivos en la cola.');
    expect(textoAplicado({encolados: 1, saltados: 2})).toBe('Puse 1 archivo en la cola. 2 no se pudieron poner en la cola ahora.');
    expect(textoAplicado({encolados: 0, saltados: 1})).toBe('Puse 0 archivos en la cola. 1 no se pudo poner en la cola ahora.');
  });
});

describe('ordenRespuestas', () => {
  it('descarta el GET pedido antes del último guardado', () => {
    const o = ordenRespuestas();
    const viejo = o.pedir(); // repaso periódico: lee Océano
    o.trasGuardar(); // la profe guarda Bosque
    const nuevo = o.pedir();
    expect(o.vale(nuevo)).toBe(true);
    expect(o.vale(viejo)).toBe(false); // llega tarde con Océano: no se usa
  });
  it('descarta respuestas fuera de orden y acepta las que van en orden', () => {
    const o = ordenRespuestas();
    const a = o.pedir();
    const b = o.pedir();
    expect(o.vale(b)).toBe(true);
    expect(o.vale(a)).toBe(false);
    const c = o.pedir();
    expect(o.vale(c)).toBe(true);
  });
  it('sin guardados, todo en orden vale', () => {
    const o = ordenRespuestas();
    for (let i = 0; i < 3; i++) expect(o.vale(o.pedir())).toBe(true);
  });
  it('un GET pedido después de guardar vale aunque otro anterior siga en vuelo', () => {
    const o = ordenRespuestas();
    const antes = o.pedir();
    o.trasGuardar();
    const despues = o.pedir();
    expect(o.vale(antes)).toBe(false);
    expect(o.vale(despues)).toBe(true);
  });
});

describe('menú lateral plegable', () => {
  const falso = () => {
    const m = new Map<string, string>();
    return {getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k)};
  };
  it('guarda y lee menuPlegado', () => {
    const a = falso();
    expect(menuPlegadoGuardado(a)).toBe(false);
    guardarMenuPlegado(a, true);
    expect(a.getItem('menuPlegado')).toBe('1');
    expect(menuPlegadoGuardado(a)).toBe(true);
    guardarMenuPlegado(a, false);
    expect(menuPlegadoGuardado(a)).toBe(false);
  });
  it('sin almacenamiento no falla', () => {
    expect(menuPlegadoGuardado(null)).toBe(false);
    expect(() => guardarMenuPlegado(null, true)).not.toThrow();
    const roto = {getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => { throw new Error('x'); }};
    expect(menuPlegadoGuardado(roto)).toBe(false);
    expect(() => guardarMenuPlegado(roto, true)).not.toThrow();
  });
  it('estadoMenu: texto y aria-expanded acordes al estado guardado', () => {
    const a = falso();
    expect(estadoMenu(menuPlegadoGuardado(a))).toEqual({texto: 'Plegar menú', expandido: 'true'});
    guardarMenuPlegado(a, true);
    expect(estadoMenu(menuPlegadoGuardado(a))).toEqual({texto: 'Desplegar menú', expandido: 'false'});
  });
  it('main.js aplica estadoMenu y index.html adelanta la clase plegado', () => {
    const dir = path.join(__dirname, 'public');
    expect(fs.readFileSync(path.join(dir, 'main.js'), 'utf8')).toContain('estadoMenu(plegado)');
    expect(fs.readFileSync(path.join(dir, 'index.html'), 'utf8')).toContain("localStorage.getItem('menuPlegado')");
  });
  it('index.html tiene el botón con aria-expanded y aria-controls', () => {
    const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
    expect(html).toMatch(/id="plegar"[^>]*aria-expanded="true"[^>]*aria-controls="nav"|id="plegar"[^>]*aria-controls="nav"[^>]*aria-expanded="true"/);
  });
});

describe('sintaxis de web/public/*.js', () => {
  it('cada módulo se puede analizar como ES module', () => {
    const dir = path.join(__dirname, 'public');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sintaxis-'));
    try {
      for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js'))) {
        const copia = path.join(tmp, f.replace(/\.js$/, '.mjs'));
        fs.copyFileSync(path.join(dir, f), copia);
        try {
          execFileSync(process.execPath, ['--check', copia], {stdio: 'pipe'});
        } catch (e) {
          throw new Error(`${f}: ${String((e as {stderr?: Buffer}).stderr ?? e)}`);
        }
      }
    } finally {
      fs.rmSync(tmp, {recursive: true, force: true});
    }
  }, 30_000);
});
