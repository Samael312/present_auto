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
  gestor = new jobs.Gestor();
  const flujo = {
    crear: async (d: unknown) => (llamadas.push(['crear', d]), ok('N')),
    crearCurso: async (d: unknown) => (llamadas.push(['crearCurso', d]), ok('C')),
    clase: async (c: string, n: string) => (llamadas.push(['clase', c, n]), ok('C_01')),
    accion: async (n: string, a: string, d: unknown) => (llamadas.push(['accion', n, a, d]), a === 'preview' ? {ok: false, status: 409, error: 'Esa acción no se puede hacer ahora.'} : ok(n)),
    accionCurso: async (n: string, a: string, d: unknown) => (llamadas.push(['accionCurso', n, a, d]), ok(n)),
    leerEsquema: async () => ({ok: true, titulo: 'T', nivel: 'A1', items: [{class: 1, topic: 'x'}]}),
    fondoCurso: (c: string, a: boolean) => (llamadas.push(['fondo', c, a]), ok(c)),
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
