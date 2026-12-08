import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const est = require('./estado.js');
const {rutasDeck, decksDeCurso, soltarClases, rutasTemario} = require('./eliminar.js');

let root: string;
let t = Date.now() / 1000 - 1000;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'eliminar-')); });
afterEach(() => { fs.rmSync(root, {recursive: true, force: true}); });

const put = (rel: string, txt = 'x') => {
  const f = path.join(root, rel);
  fs.mkdirSync(path.dirname(f), {recursive: true});
  fs.writeFileSync(f, txt);
};
const rel = (p: string) => path.relative(root, p).split(path.sep).join('/');
const curso = (nombre: string, items: unknown[]) => {
  put(`decks/${nombre}.course.json`, JSON.stringify({items}));
  t += 10;
  fs.utimesSync(path.join(root, `decks/${nombre}.course.json`), t, t);
};

describe('eliminar', () => {
  it('rutasTemario incluye las ignoradas', () => {
    put('decks/T.temario.json'); put('decks/T.revision.json'); put('decks/T.ignoradas.json', '[]');
    expect(rutasTemario(root, 'T').map(rel)).toEqual(['decks/T.temario.json', 'decks/T.revision.json', 'decks/T.ignoradas.json']);
  });
  it('rutasTemario incluye la revisión anterior', () => {
    put('decks/T.temario.json'); put('decks/T.revision.json'); put('decks/T.revision.anterior.json');
    expect(rutasTemario(root, 'T').map(rel)).toEqual(['decks/T.temario.json', 'decks/T.revision.json', 'decks/T.revision.anterior.json']);
  });
  it('rutasDeck: suelta, en orden carpetas → json', () => {
    put('decks/D.deck.json'); put('decks/D.estado.json', '{}'); put('decks/D.log');
    put('media/output/D/D.pptx'); put('media/work/D/content.json');
    expect(rutasDeck(root, 'D').map(rel)).toEqual(['media/output/D', 'media/work/D', 'decks/D.deck.json', 'decks/D.estado.json', 'decks/D.log']);
  });
  it('rutasDeck: clase de curso usa la carpeta del módulo', () => {
    curso('C', [{class: 1, topic: 't', notes: '', deck: 'D', group: 'Módulo 1: Uno'}]);
    put('decks/D.deck.json'); put('media/output/C/Módulo 1 - Uno/D/D.pdf');
    expect(rutasDeck(root, 'D').map(rel)[0]).toBe('media/output/C/Módulo 1 - Uno/D');
  });
  it('rutasDeck: solo las que existen y nombre no seguro vacío', () => {
    put('decks/D.deck.json');
    expect(rutasDeck(root, 'D').map(rel)).toEqual(['decks/D.deck.json']);
    expect(rutasDeck(root, '../x')).toEqual([]);
  });
  it('decksDeCurso: solo decks con nombre seguro', () => {
    curso('C', [{class: 1, deck: 'A'}, {class: 2, deck: '../mal'}, {class: 3, deck: 'B'}]);
    expect(decksDeCurso(root, 'C')).toEqual(['A', 'B']);
    expect(decksDeCurso(root, 'Nada')).toEqual([]);
  });
  it('soltarClases: la clase vuelve a media/output/<deck> y el curso va a la papelera', async () => {
    curso('C', [{class: 1, topic: 't', notes: '', deck: 'D', group: 'M'}]);
    put('decks/D.deck.json'); put('media/output/C/M/D/D.pdf');
    const movidas: string[] = [];
    const r = await soltarClases(root, 'C', {mover: async (xs: string[]) => (movidas.push(...xs.map(rel)), {ok: true})});
    expect(r.ok).toBe(true);
    expect(fs.existsSync(path.join(root, 'media/output/D/D.pdf'))).toBe(true);
    expect(movidas).toContain('decks/C.course.json');
    expect(movidas).toContain('media/output/C');
  });
  it('soltarClases: clase que también está en otro curso va a ese curso', async () => {
    curso('Viejo', [{class: 1, topic: 't', notes: '', deck: 'D', group: 'X'}]);
    curso('C', [{class: 1, topic: 't', notes: '', deck: 'D', group: 'M'}]); // más reciente: gana
    put('decks/D.deck.json'); put('media/output/C/M/D/D.pdf');
    await soltarClases(root, 'C', {mover: async () => ({ok: true})});
    expect(fs.existsSync(path.join(root, 'media/output/Viejo/X/D/D.pdf'))).toBe(true);
  });
  it('soltarClases: si la papelera falla devuelve el error', async () => {
    curso('C', [{class: 1, topic: 't', notes: '', deck: 'D', group: 'M'}]);
    const r = await soltarClases(root, 'C', {mover: async () => ({ok: false, error: 'ocupado', ruta: 'x'})});
    expect(r).toEqual({ok: false, error: 'ocupado'});
  });
  it('soltarClases: si el destino ya tiene sobras, antes van a la papelera (no se borra)', async () => {
    curso('C', [{class: 1, topic: 't', notes: '', deck: 'D', group: 'M'}]);
    put('decks/D.deck.json'); put('media/output/C/M/D/D.pdf', 'nuevo'); put('media/output/D/viejo.pdf', 'viejo');
    const movidas: string[] = [];
    const mover = async (xs: string[]) => { for (const x of xs) { movidas.push(rel(x)); if (rel(x) === 'media/output/D') fs.rmSync(x, {recursive: true}); } return {ok: true}; };
    const r = await soltarClases(root, 'C', {mover});
    expect(r.ok).toBe(true);
    expect(movidas[0]).toBe('media/output/D');
    expect(fs.readFileSync(path.join(root, 'media/output/D/D.pdf'), 'utf8')).toBe('nuevo');
    expect(fs.existsSync(path.join(root, 'media/output/D/viejo.pdf'))).toBe(false);
  });
  it('soltarClases: reintento tras fallo no pierde nada', async () => {
    curso('C', [{class: 1, topic: 't', notes: '', deck: 'D', group: 'M'}]);
    put('media/output/C/M/D/D.pdf'); put('media/output/C/M/D/D.pptx');
    const movidas: string[] = [];
    const papelera = {mover: async (xs: string[]) => (movidas.push(...xs.map(rel)), {ok: true})};
    const falla = () => { throw new Error('EBUSY'); };
    const r1 = await soltarClases(root, 'C', papelera, falla);
    expect(r1.ok).toBe(false);
    expect(r1.error).toContain('«D»');
    expect(fs.existsSync(path.join(root, 'media/output/D'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'media/output/C/M/D/D.pptx'))).toBe(true);
    expect(movidas).toEqual([]);
    const r2 = await soltarClases(root, 'C', papelera);
    expect(r2.ok).toBe(true);
    expect(fs.existsSync(path.join(root, 'media/output/D/D.pdf'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'media/output/D/D.pptx'))).toBe(true);
    expect(movidas).not.toContain('media/output/D');
  });
  it('soltarClases: no usa fusionar (nunca borra definitivo)', () => {
    expect(fs.readFileSync(path.join(__dirname, 'eliminar.js'), 'utf8')).not.toMatch(/fusionar/);
  });
  it('soltarClases: las clases sueltas dejan de decir que son del curso', async () => {
    curso('C', [{class: 1, topic: 't', notes: '', deck: 'D', group: 'M'}, {class: 2, topic: 't', notes: '', deck: 'E', group: 'M'}]);
    put('media/output/C/M/D/D.pdf'); put('media/output/C/M/E/E.pdf');
    est.guardarEstado(root, 'D', {tipo: 'tema', entrada: {curso: 'C', clase: 1, texto: 'hola'}});
    est.guardarEstado(root, 'E', {tipo: 'tema', entrada: {curso: 'Otro', clase: 2}});
    const r = await soltarClases(root, 'C', {mover: async () => ({ok: true})});
    expect(r.ok).toBe(true);
    const d = est.leerEstado(root, 'D');
    expect(d.entrada.curso).toBeNull();
    expect(d.entrada.clase).toBeNull();
    expect(d.entrada.texto).toBe('hola');
    expect(d.tipo).toBe('tema');
    expect(est.leerEstado(root, 'E').entrada.curso).toBe('Otro');
  });
  it('soltarClases: si el destino no se puede mandar a la papelera, devuelve el error', async () => {
    curso('C', [{class: 1, topic: 't', notes: '', deck: 'D', group: 'M'}]);
    put('media/output/C/M/D/D.pdf'); put('media/output/D/viejo.pdf');
    const r = await soltarClases(root, 'C', {mover: async () => ({ok: false, error: 'ocupado', ruta: 'x'})});
    expect(r).toEqual({ok: false, error: 'ocupado'});
    expect(fs.existsSync(path.join(root, 'media/output/C/M/D/D.pdf'))).toBe(true);
  });
  it('soltarClases: si algo queda sin mover (abierto), avisa y no toca el curso', async () => {
    curso('C', [{class: 1, topic: 't', notes: '', deck: 'D', group: 'M'}]);
    put('media/output/C/M/D/D.pdf');
    const movidas: string[] = [];
    const r = await soltarClases(root, 'C', {mover: async (xs: string[]) => (movidas.push(...xs), {ok: true})}, () => { throw new Error('EBUSY'); });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('«D»');
    expect(movidas).toEqual([]);
  });
});
