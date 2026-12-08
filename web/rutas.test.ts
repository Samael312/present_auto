import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {crearServidor} = require('./server.js');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const jobs = require('./jobs.js');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const est = require('./estado.js');

let root: string;
let server: http.Server;
let base: string;
let port: number;
let llamadas: unknown[][];
let abiertas: string[];
let gestor: InstanceType<typeof jobs.Gestor>;
let syncExtra: object;
let zipRes: object;

const put = (rel: string, data: string | Buffer = 'x') => {
  const f = path.join(root, rel);
  fs.mkdirSync(path.dirname(f), {recursive: true});
  fs.writeFileSync(f, data);
};
const ok = (nombre: string) => ({ok: true, nombre, trabajo: 'abc', hecho: Promise.resolve()});

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pres-rutas-'));
  fs.mkdirSync(path.join(root, 'decks'));
  fs.mkdirSync(path.join(root, 'media', 'input'), {recursive: true});
  llamadas = [];
  abiertas = [];
  syncExtra = {};
  zipRes = {ok: true, listo: false, faltan: ['Exporta el temario en Word y PDF.', 'Falta 1 clase: 2.'], entradas: []};
  gestor = new jobs.Gestor();
  const flujo = {
    crear: async (d: unknown) => (llamadas.push(['crear', d]), ok('N')),
    crearCurso: async (d: unknown) => (llamadas.push(['crearCurso', d]), ok('C')),
    clase: async (c: string, n: string) => (llamadas.push(['clase', c, n]), ok('C_01')),
    accion: async (n: string, a: string, d: unknown) => (llamadas.push(['accion', n, a, d]), a === 'preview' ? {ok: false, status: 409, error: 'Esa acción no se puede hacer ahora.'} : ok(n)),
    accionCurso: async (n: string, a: string, d: unknown) => (llamadas.push(['accionCurso', n, a, d]), ok(n)),
    leerEsquema: async () => ({ok: true, titulo: 'T', nivel: 'A1', items: [{class: 1, topic: 'x'}]}),
    fondoCurso: (c: string, a: boolean) => (llamadas.push(['fondo', c, a]), ok(c)),
    eliminarDeck: (n: string) => (llamadas.push(['eliminarDeck', n]), {ok: true, nombre: n}),
    eliminarCurso: (c: string, m: string) => (llamadas.push(['eliminarCurso', c, m]), {ok: true, nombre: c}),
    listarTemarios: () => [{nombre: 'T1'}],
    generarTemario: async (d: unknown) => (llamadas.push(['generarTemario', d]), ok('T1')),
    importarTemario: async (d: unknown) => (llamadas.push(['importarTemario', d]), {ok: true, nombre: 'T1', unidades: 3}),
    leerTemario: (t: string) => (llamadas.push(['leerTemario', t]), {ok: true, nombre: t, temario: {}}),
    guardarTemario: async (t: string, d: unknown) => (llamadas.push(['guardarTemario', t, d]), {ok: true, nombre: t}),
    eliminarTemario: async (t: string) => (llamadas.push(['eliminarTemario', t]), {ok: true, nombre: t}),
    cambioTemario: async (t: string, x: string) => (llamadas.push(['cambioTemario', t, x]), ok(t)),
    revisarTemario: async (t: string) => (llamadas.push(['revisarTemario', t]), ok(t)),
    deshacerTemario: (t: string) => (llamadas.push(['deshacerTemario', t]), {ok: true, nombre: t}),
    exportarTemario: async (t: string, f: string) => (llamadas.push(['exportarTemario', t, f]), ok(t)),
    cursoDeTemario: (t: string) => (llamadas.push(['cursoDeTemario', t]), {ok: true, titulo: 'Tit', nivel: 'A1', items: [{class: 1}]}),
    enlazar: async (t: string, c: string) => (llamadas.push(['enlazar', t, c]), {ok: true, nombre: c}),
    sugerencia: async (t: string, id: string, a: string, o?: string) => (llamadas.push(['sugerencia', t, id, a, o]), {ok: true, nombre: t}),
    aplicarTodasSugerencias: async (t: string, o: string) => (llamadas.push(['aplicarTodasSugerencias', t, o]), {ok: true, nombre: t, aplicadas: 2, noAplicables: 1, temario: {}}),
    accionTemario: async (t: string, a: string) => (llamadas.push(['accionTemario', t, a]), ok(t)),
    sync: (c: string) => (llamadas.push(['sync', c]), {ok: true, nombre: c, temario: 'TT', cambios: [{hecha: false}, {hecha: true}, {hecha: false}], ...syncExtra}),
    aplicarSync: async (c: string) => (llamadas.push(['aplicarSync', c]), {ok: true, nombre: c}),
    datosZip: (t: string) => (llamadas.push(['datosZip', t]), zipRes),
    aplicarEstilos: async (n: string) => (llamadas.push(['aplicarEstilos', n]), n === 'A1' ? {ok: true, encolados: 3, saltados: 1, hecho: Promise.resolve()} : {ok: false, status: 400, error: 'Nivel no válido.'}),
  };
  server = crearServidor({
    root, publicDir: path.join(__dirname, 'public'), host: '127.0.0.1', port: 0, gestor, flujo,
    revisarRequisitos: async () => [{id: 'claude', ok: true, texto: 'Claude Code', arreglo: ''}],
    abrirCarpeta: (d: string) => abiertas.push(d),
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  port = (server.address() as {port: number}).port;
  base = `http://127.0.0.1:${port}`;
});
afterEach(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(root, {recursive: true, force: true});
});

const post = (p: string, body: unknown = {}) => fetch(base + p, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});

describe('API', () => {
  it('estado y estáticos', async () => {
    const r = await fetch(`${base}/api/estado`);
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.requisitos[0].id).toBe('claude');
    expect(j.trabajo).toBeNull();
    const h = await fetch(`${base}/`);
    expect(h.status).toBe(200);
    expect(await h.text()).toContain('<html');
  });
  it('Host ajeno → 403', async () => {
    const status = await new Promise<number>((res) => {
      http.get({host: '127.0.0.1', port, path: '/api/estado', headers: {Host: 'evil.com'}}, (r) => res(r.statusCode!)).end();
    });
    expect(status).toBe(403);
  });
  it('lista y ficha de decks', async () => {
    put('decks/T.deck.json', JSON.stringify({meta: {topic: 'Tema'}}));
    put('media/output/T/T_preview.png');
    const l = await (await fetch(`${base}/api/decks`)).json();
    expect(l.decks[0]).toMatchObject({nombre: 'T', titulo: 'Tema', fase: 'revision', miniatura: false});
    const d = await (await fetch(`${base}/api/decks/T`)).json();
    expect(d.estado.fase).toBe('revision');
    expect(d.archivos.preview).toBe(true);
    expect((await fetch(`${base}/api/decks/Nada`)).status).toBe(404);
    expect((await fetch(`${base}/api/decks/..%2Fx`)).status).toBe(400);
  });
  it('crear y acciones pasan al flujo', async () => {
    const r = await post('/api/decks', {tipo: 'tema', texto: 'X'});
    expect(r.status).toBe(202);
    expect(await r.json()).toEqual({nombre: 'N', trabajo: 'abc'});
    put('decks/N.deck.json', '{}');
    expect((await post('/api/decks/N/cambios', {texto: 'menos'})).status).toBe(202);
    expect(llamadas.at(-1)).toEqual(['accion', 'N', 'cambios', {texto: 'menos'}]);
    const no = await post('/api/decks/N/preview');
    expect(no.status).toBe(409);
    expect((await no.json()).error).toMatch(/no se puede/);
    expect((await post('/api/decks/N/volar')).status).toBe(404);
  });
  it('cursos', async () => {
    expect((await post('/api/cursos', {texto: 'C'})).status).toBe(202);
    put('decks/C.course.json', JSON.stringify({name: 'C', items: [{class: 1, topic: 'Uno', notes: '', deck: 'C_01'}]}));
    const c = await (await fetch(`${base}/api/cursos/C`)).json();
    expect(c.clases).toMatchObject([{clase: 1, tema: 'Uno', deck: 'C_01', fase: 'nueva'}]);
    expect((await post('/api/cursos/C/clases/1')).status).toBe(202);
    expect(llamadas.at(-1)).toEqual(['clase', 'C', '1']);
    expect((await post('/api/cursos/C/aprobar')).status).toBe(202);
  });
  it('el deck de un curso (sin entrada.curso) informa su curso', async () => {
    put('decks/K.course.json', JSON.stringify({name: 'K', items: [{class: 1, topic: 'Uno', notes: '', deck: 'K_01'}]}));
    put('decks/K_01.deck.json', '{}');
    const d = await (await fetch(`${base}/api/decks/K_01`)).json();
    expect(d.curso).toBe('K');
  });
  it('subidas', async () => {
    const r = await fetch(`${base}/api/subidas?ext=pdf&nombre=${encodeURIComponent('Mi clase.pdf')}`, {method: 'POST', headers: {'Content-Type': 'application/octet-stream'}, body: Buffer.from('%PDF-1.4')});
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({archivo: 'media/input/Mi_clase.pdf'});
    expect(fs.readFileSync(path.join(root, 'media', 'input', 'Mi_clase.pdf'), 'utf8')).toBe('%PDF-1.4');
    const malo = await fetch(`${base}/api/subidas?ext=exe&nombre=x`, {method: 'POST', headers: {'Content-Type': 'application/octet-stream'}, body: Buffer.from('x')});
    expect(malo.status).toBe(400);
  });
  it('descargas y abrir carpeta', async () => {
    put('decks/T.deck.json', '{}');
    put('media/output/T/T.pdf', '%PDF');
    const r = await fetch(`${base}/api/decks/T/archivo/pdf`);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-disposition')).toContain('attachment');
    expect(r.headers.get('content-type')).toBe('application/pdf');
    expect((await fetch(`${base}/api/decks/T/archivo/pptx`)).status).toBe(404);
    expect((await fetch(`${base}/api/decks/T/archivo/slide?n=..%2F..`)).status).toBe(404);
    expect((await post('/api/decks/T/abrir-carpeta')).status).toBe(200);
    expect(abiertas[0]).toBe(path.join(root, 'media', 'output', 'T'));
  });
  it('eventos de un trabajo', async () => {
    const job = gestor.crear({tipo: 'x', nombre: 'T'});
    job.emitir({type: 'progreso', mensaje: 'hola'});
    job.terminar();
    const r = await fetch(`${base}/api/trabajos/${job.id}/eventos`);
    expect(r.headers.get('content-type')).toContain('text/event-stream');
    expect(await r.text()).toContain('hola');
    expect((await fetch(`${base}/api/trabajos/nope/eventos`)).status).toBe(404);
  });
  it('trabajo en curso aparece en estado', async () => {
    gestor.crear({tipo: 'crear', nombre: 'N'});
    const j = await (await fetch(`${base}/api/estado`)).json();
    expect(j.trabajo).toMatchObject({nombre: 'N'});
  });
});

describe('DELETE', () => {
  const del = (p: string) => fetch(base + p, {method: 'DELETE', headers: {'Content-Type': 'application/json'}, body: '{}'});
  it('deck llama al flujo', async () => {
    const r = await del('/api/decks/D');
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ok: true});
    expect(llamadas).toContainEqual(['eliminarDeck', 'D']);
  });
  it('curso pasa el modo', async () => {
    await del('/api/cursos/C?modo=todo');
    expect(llamadas).toContainEqual(['eliminarCurso', 'C', 'todo']);
  });
  it('nombre raro → 400', async () => {
    expect((await del('/api/decks/..%2Fx')).status).toBe(400);
  });
  it('sin JSON → 403', async () => {
    expect((await fetch(base + '/api/decks/D', {method: 'DELETE'})).status).toBe(403);
  });
});

describe('arranque', () => {
  it('marca interrumpidos', () => {
    est.guardarEstado(root, 'A', {tipo: 'tema', fase: 'planificando'});
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const {alArrancar} = require('./server.js');
    expect(alArrancar(root)).toEqual(['A']);
  });
});

describe('ficha con título', () => {
  it('usa el tema del plan', async () => {
    put('decks/T.deck.json', JSON.stringify({meta: {topic: 'El Hogar y Posesión'}}));
    expect((await (await fetch(`${base}/api/decks/T`)).json()).titulo).toBe('El Hogar y Posesión');
  });
});

describe('esquemas', () => {
  it('POST /api/esquemas pasa al flujo', async () => {
    const r = await post('/api/esquemas', {archivo: 'media/input/T.docx'});
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({titulo: 'T', nivel: 'A1', items: [{class: 1, topic: 'x'}]});
  });
  it('GET /api/pendientes y POST fondo', async () => {
    est.guardarEstado(root, 'A', {tipo: 'tema', fase: 'revision'});
    const r = await fetch(`${base}/api/pendientes`);
    expect((await r.json()).pendientes.map((x: {nombre: string}) => x.nombre)).toEqual(['A']);
    const f = await post('/api/cursos/C/fondo', {activo: false});
    expect(f.ok).toBe(true);
    expect(llamadas.at(-1)).toEqual(['fondo', 'C', false]);
  });
});

describe('temarios', () => {
  const put_ = (p: string, body: unknown) => fetch(base + p, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  it('lista, generar, importar, leer, guardar y eliminar', async () => {
    expect((await (await fetch(`${base}/api/temarios`)).json()).temarios).toEqual([{nombre: 'T1'}]);
    const g = await post('/api/temarios', {nivel: 'A1'});
    expect(g.status).toBe(202);
    expect(llamadas.at(-1)).toEqual(['generarTemario', {nivel: 'A1'}]);
    const i = await post('/api/temarios/importar', {archivo: 'media/input/x.docx', nivel: 'B1'});
    expect(i.status).toBe(200);
    expect((await i.json()).unidades).toBe(3);
    expect(llamadas.at(-1)).toEqual(['importarTemario', {archivo: 'media/input/x.docx', nivel: 'B1'}]);
    expect((await (await fetch(`${base}/api/temarios/T1`)).json()).nombre).toBe('T1');
    expect((await put_('/api/temarios/T1', {title: 'N'})).status).toBe(200);
    expect(llamadas.at(-1)).toEqual(['guardarTemario', 'T1', {title: 'N'}]);
    const d = await fetch(`${base}/api/temarios/T1`, {method: 'DELETE', headers: {'Content-Type': 'application/json'}, body: '{}'});
    expect(d.status).toBe(200);
    expect(llamadas.at(-1)).toEqual(['eliminarTemario', 'T1']);
  });
  it('acciones con cuerpo y sin él', async () => {
    expect((await post('/api/temarios/T1/cambio', {texto: 'más'})).status).toBe(202);
    expect(llamadas.at(-1)).toEqual(['cambioTemario', 'T1', 'más']);
    expect((await post('/api/temarios/T1/revisar')).status).toBe(202);
    expect(llamadas.at(-1)).toEqual(['revisarTemario', 'T1']);
    expect((await post('/api/temarios/T1/deshacer')).status).toBe(200);
    expect(llamadas.at(-1)).toEqual(['deshacerTemario', 'T1']);
    expect((await post('/api/temarios/T1/exportar', {formato: 'docx'})).status).toBe(202);
    expect(llamadas.at(-1)).toEqual(['exportarTemario', 'T1', 'docx']);
    expect((await post('/api/temarios/T1/cancelar')).status).toBe(202);
    expect(llamadas.at(-1)).toEqual(['accionTemario', 'T1', 'cancelar']);
    expect((await post('/api/temarios/T1/reintentar')).status).toBe(202);
    expect(llamadas.at(-1)).toEqual(['accionTemario', 'T1', 'reintentar']);
    expect((await post('/api/temarios/T1/enlazar', {curso: 'C'})).status).toBe(200);
    expect(llamadas.at(-1)).toEqual(['enlazar', 'T1', 'C']);
    expect((await post('/api/temarios/T1/sugerencias/s2', {accion: 'aplicar'})).status).toBe(200);
    expect(llamadas.at(-1)).toEqual(['sugerencia', 'T1', 's2', 'aplicar', undefined]);
    expect((await post('/api/temarios/T1/sugerencias/c1', {accion: 'aplicar', origen: 'cambio'})).status).toBe(200);
    expect(llamadas.at(-1)).toEqual(['sugerencia', 'T1', 'c1', 'aplicar', 'cambio']);
    const todas = await post('/api/temarios/T1/sugerencias', {accion: 'aplicar_todas', origen: 'revision'});
    expect(todas.status).toBe(200);
    expect(await todas.json()).toMatchObject({aplicadas: 2, noAplicables: 1});
    expect(llamadas.at(-1)).toEqual(['aplicarTodasSugerencias', 'T1', 'revision']);
    expect((await post('/api/temarios/T1/sugerencias', {accion: 'otra', origen: 'revision'})).status).toBe(400);
    const c = await post('/api/temarios/T1/curso');
    expect(await c.json()).toEqual({titulo: 'Tit', nivel: 'A1', items: [{class: 1}]});
  });
  it('nombres y ids no válidos → 400/404', async () => {
    expect((await post('/api/temarios/..%2Fx/revisar')).status).toBe(400);
    expect((await fetch(`${base}/api/temarios/..%2Fx`)).status).toBe(400);
    expect((await post('/api/temarios/T1/enlazar', {curso: '../x'})).status).toBe(400);
    expect((await post('/api/temarios/T1/sugerencias/x1')).status).toBe(400);
    expect((await fetch(`${base}/api/cursos/..%2Fx/sync`)).status).toBe(400);
  });
  it('PUT: exige JSON y limita a 256 KB', async () => {
    expect((await fetch(`${base}/api/temarios/T1`, {method: 'PUT', body: '{}'})).status).toBe(403);
    const grande = await put_('/api/temarios/T1', {x: 'a'.repeat(300 * 1024)});
    expect(grande.status).toBe(413);
    expect(llamadas.some((l) => l[0] === 'guardarTemario')).toBe(false);
  });
  it('descarga del temario exportado', async () => {
    put('media/output/Temarios/T1/T1.docx', 'PK');
    const r = await fetch(`${base}/api/temarios/T1/archivo/docx`);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('wordprocessingml');
    expect(r.headers.get('content-disposition')).toContain('T1.docx');
    expect((await fetch(`${base}/api/temarios/T1/archivo/pdf`)).status).toBe(404);
    expect((await fetch(`${base}/api/temarios/..%2Fx/archivo/docx`)).status).toBe(404);
  });
  it('zip del nivel: no listo → 409 con el porqué; listo → .zip', async () => {
    const no = await fetch(`${base}/api/temarios/T1/zip`);
    expect(no.status).toBe(409);
    expect((await no.json()).error).toBe('Exporta el temario en Word y PDF. Falta 1 clase: 2.');
    put('media/output/Temarios/T1/T1.docx', 'hola');
    zipRes = {ok: true, listo: true, faltan: [], entradas: [{nombre: 'T1/T1.docx', ruta: path.join(root, 'media/output/Temarios/T1/T1.docx')}]};
    const r = await fetch(`${base}/api/temarios/T1/zip`);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('application/zip');
    expect(r.headers.get('content-disposition')).toBe('attachment; filename="T1.zip"');
    expect(r.headers.get('cache-control')).toBe('no-store');
    const buf = Buffer.from(await r.arrayBuffer());
    expect(buf.subarray(0, 4)).toEqual(Buffer.from('PK', 'latin1'));
    expect(buf.includes(Buffer.from('T1/T1.docx'))).toBe(true);
    expect(llamadas.filter((l) => l[0] === 'datosZip')).toEqual([['datosZip', 'T1'], ['datosZip', 'T1']]);
    expect((await fetch(`${base}/api/temarios/..%2Fx/zip`)).status).toBe(400);
  });
  it('zip del nivel: si un archivo falla a mitad, corta la respuesta sin tumbar el servidor', async () => {
    zipRes = {ok: true, listo: true, faltan: [], entradas: [{nombre: 'T1/no.docx', ruta: path.join(root, 'no-existe.docx')}]};
    await expect(fetch(`${base}/api/temarios/T1/zip`).then((r) => r.arrayBuffer())).rejects.toThrow();
    expect((await fetch(`${base}/api/temarios`)).status).toBe(200);
  });
  it('sync del curso', async () => {
    expect((await (await fetch(`${base}/api/cursos/C/sync`)).json()).cambios).toHaveLength(3);
    expect((await post('/api/cursos/C/sync')).status).toBe(200);
    expect(llamadas.at(-1)).toEqual(['aplicarSync', 'C']);
  });
  it('un temario no es un deck ni un curso', async () => {
    put('decks/TT.temario.json', '{}');
    expect((await fetch(`${base}/api/decks/TT`)).status).toBe(404);
    expect((await fetch(`${base}/api/cursos/TT`)).status).toBe(404);
  });
  it('la ficha del curso trae su temario solo si viene de uno', async () => {
    put('decks/C.course.json', JSON.stringify({name: 'C', items: [], source: {kind: 'temario', temario: 'TT'}}));
    put('decks/D.course.json', JSON.stringify({name: 'D', items: []}));
    expect((await (await fetch(`${base}/api/cursos/C`)).json()).temario).toEqual({nombre: 'TT', cambios: 2});
    expect((await (await fetch(`${base}/api/cursos/D`)).json()).temario).toBeNull();
  });
  it('sin aviso si el curso ya está al día con el temario (synced = updated)', async () => {
    put('decks/C.course.json', JSON.stringify({name: 'C', items: [], source: {kind: 'temario', temario: 'TT'}}));
    syncExtra = {synced: '2026-12-05T10:00:00Z', updated: '2026-12-05T10:00:00Z'};
    expect((await (await fetch(`${base}/api/cursos/C`)).json()).temario).toEqual({nombre: 'TT', cambios: 0});
    expect((await (await fetch(`${base}/api/cursos/C/sync`)).json()).cambios).toHaveLength(3); // pedirlo sí da la lista
    syncExtra = {synced: '2026-12-01T10:00:00Z', updated: '2026-12-05T10:00:00Z'};
    expect((await (await fetch(`${base}/api/cursos/C`)).json()).temario).toEqual({nombre: 'TT', cambios: 2});
  });
});

describe('estilos', () => {
  const put2 = (p: string, body: unknown) => fetch(base + p, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const NIVELES = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  it('GET: paletas y los 6 niveles en original sin estilos.json', async () => {
    const r = await fetch(`${base}/api/estilos`);
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.error).toBeUndefined();
    expect(j.paletas[0].id).toBe('original');
    expect(j.paletas).toHaveLength(8);
    expect(Object.keys(j.niveles)).toEqual(NIVELES);
    expect(j.niveles.B1).toMatchObject({paleta: 'original', principal: null, corregido: false, cambiado: null, viejos: 0, total: 0});
    expect(j.niveles.B1.efectivo).toMatchObject({principal: '#E91E8C', oscuro: '#C0166F'});
  });
  it('GET con estilos.json dañado: original y error', async () => {
    put('assets/estilos.json', '{"niveles": {"A1"');
    const j = await (await fetch(`${base}/api/estilos`)).json();
    expect(j.error).toMatch(/estilos\.json/);
    for (const n of NIVELES) expect(j.niveles[n].paleta).toBe('original');
  });
  it('GET: viejos y total; lo que tiene trabajo activo no cuenta en total', async () => {
    put('assets/estilos.json', JSON.stringify({version: 1, niveles: {A2: {paleta: 'oceano', principal: null, cambiado: '2026-12-01T00:00:00.000Z'}}}));
    const viejo = new Date('2026-11-01T00:00:00Z');
    for (const n of ['D1', 'D2']) {
      put(`decks/${n}.deck.json`, JSON.stringify({meta: {topic: n, level: 'A2'}, slides: []}));
      put(`media/output/${n}/${n}.pdf`);
      fs.utimesSync(path.join(root, 'decks', `${n}.deck.json`), viejo, viejo);
      fs.utimesSync(path.join(root, 'media', 'output', n, `${n}.pdf`), viejo, viejo);
      est.guardarEstado(root, n, {tipo: 'tema', fase: 'listo'});
    }
    const job = gestor.crear({tipo: 'exportar', plan: null, nombre: 'D2', pesado: true});
    const j = await (await fetch(`${base}/api/estilos`)).json();
    job.terminar();
    expect(j.niveles.A2).toMatchObject({paleta: 'oceano', viejos: 2, total: 1});
  });
  it('PUT guarda un nivel; 400 con error en español si algo no vale', async () => {
    const r = await put2('/api/estilos/A2', {paleta: 'oceano', principal: '#ffd54f'});
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.ok).toBe(true);
    expect(j.nivel).toMatchObject({paleta: 'oceano', principal: '#FFD54F', corregido: true});
    expect(j.nivel.efectivo.principal).toBe('#806B28');
    const f = JSON.parse(fs.readFileSync(path.join(root, 'assets', 'estilos.json'), 'utf8'));
    expect(f.niveles.A2.paleta).toBe('oceano');
    expect(typeof f.niveles.A2.cambiado).toBe('string');
    for (const [p, b] of [['/api/estilos/Z9', {paleta: 'oceano'}], ['/api/estilos/A2', {paleta: 'nada'}], ['/api/estilos/A2', {paleta: 'oceano', principal: 'rojo'}]] as const) {
      const m = await put2(p, b);
      expect(m.status).toBe(400);
      expect((await m.json()).error).toMatch(/[a-zá-ú]/);
    }
  });
  it('POST aplicar pasa al flujo y devuelve encolados y saltados', async () => {
    const r = await post('/api/estilos/A1/aplicar');
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ok: true, encolados: 3, saltados: 1});
    expect(llamadas.at(-1)).toEqual(['aplicarEstilos', 'A1']);
    const m = await post('/api/estilos/Z9/aplicar');
    expect(m.status).toBe(400);
    expect((await m.json()).error).toBe('Nivel no válido.');
  });
});
