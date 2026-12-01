import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const est = require('./estado.js');

let root: string;
const decks = () => path.join(root, 'decks');
const out = (n: string) => path.join(root, 'media', 'output', n);
const touch = (f: string, t: number) => {
  fs.mkdirSync(path.dirname(f), {recursive: true});
  fs.writeFileSync(f, '{}');
  fs.utimesSync(f, t, t);
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pres-estado-'));
  fs.mkdirSync(decks());
});
afterEach(() => fs.rmSync(root, {recursive: true, force: true}));

describe('leer y guardar', () => {
  it('sanea campos inválidos', () => {
    const e = est.guardarEstado(root, 'A', {
      tipo: 'tema', fase: 'volando', sessionId: 'no-uuid',
      cambios: Array.from({length: 60}, (_, i) => ({texto: `c${i}`, en: '2026-12-01T00:00:00Z'})),
      entrada: {texto: 'x'.repeat(7000)},
    });
    expect(e.fase).toBe('nueva');
    expect(e.sessionId).toBeNull();
    expect(e.cambios).toHaveLength(50);
    expect(e.cambios[49].texto).toBe('c59');
    expect(e.entrada.texto).toHaveLength(6000);
    expect(e.actualizado).toMatch(/^\d{4}-/);
  });
  it('mezcla con lo guardado y escribe atómico', () => {
    est.guardarEstado(root, 'A', {tipo: 'tema', fase: 'estructurando', sessionId: '12345678-1234-1234-1234-123456789abc'});
    const e = est.guardarEstado(root, 'A', {fase: 'estructura', estructura: 'E'});
    expect(e.sessionId).toBe('12345678-1234-1234-1234-123456789abc');
    expect(e.tipo).toBe('tema');
    expect(est.leerEstado(root, 'A').estructura).toBe('E');
    expect(fs.readdirSync(decks()).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });
  it('JSON dañado no lanza', () => {
    fs.writeFileSync(path.join(decks(), 'B.estado.json'), '{nope');
    expect(est.leerEstado(root, 'B').fase).toBe('nueva');
  });
  it('nombre inseguro', () => {
    expect(est.leerEstado(root, '../x')).toBeNull();
    expect(() => est.guardarEstado(root, '../x', {})).toThrow();
  });
  it('curso: fases propias', () => {
    const e = est.guardarEstado(root, 'C', {tipo: 'curso', fase: 'revision'});
    expect(e.fase).toBe('estructurando');
  });
});

describe('faseDeArchivos', () => {
  it('nueva / revision / listo', () => {
    expect(est.faseDeArchivos(root, 'D')).toBe('nueva');
    touch(path.join(decks(), 'D.deck.json'), 1000);
    expect(est.faseDeArchivos(root, 'D')).toBe('revision');
    touch(path.join(out('D'), 'D.pdf'), 900);
    expect(est.faseDeArchivos(root, 'D')).toBe('revision');
    touch(path.join(out('D'), 'D.pdf'), 1100);
    expect(est.faseDeArchivos(root, 'D')).toBe('listo');
  });
  it('deck sin estado se lee con fase de archivos', () => {
    touch(path.join(decks(), 'D.deck.json'), 1000);
    const e = est.leerEstado(root, 'D');
    expect(e.fase).toBe('revision');
    expect(e.tipo).toBeNull();
  });
  it('curso sin estado pero con course.json → listo', () => {
    touch(path.join(decks(), 'C.course.json'), 1000);
    expect(est.leerEstado(root, 'C').fase).toBe('listo');
    expect(est.leerEstado(root, 'C').tipo).toBe('curso');
  });
});

describe('marcarInterrumpidos', () => {
  it('solo los que estaban en curso', () => {
    est.guardarEstado(root, 'A', {tipo: 'tema', fase: 'planificando', ultimaAccion: {accion: 'aprobar', datos: {}}});
    est.guardarEstado(root, 'B', {tipo: 'tema', fase: 'revision'});
    expect(est.marcarInterrumpidos(root)).toEqual(['A']);
    expect(est.leerEstado(root, 'A').fase).toBe('interrumpido');
    expect(est.leerEstado(root, 'A').ultimaAccion).toEqual({accion: 'aprobar', datos: {}});
    expect(est.leerEstado(root, 'B').fase).toBe('revision');
  });
});

describe('transicionValida', () => {
  const t = (fase: string, accion: string, extra = {}) => est.transicionValida({fase}, accion, extra);
  it('tabla', () => {
    expect(t('estructura', 'aprobar')).toBe(true);
    expect(t('revision', 'aprobar')).toBe(true);
    expect(t('revision', 'aprobar', {hayPreview: false})).toBe(false);
    expect(t('listo', 'aprobar')).toBe(false);
    expect(t('estructura', 'cambios')).toBe(true);
    expect(t('revision', 'cambios')).toBe(true);
    expect(t('listo', 'cambios')).toBe(true);
    expect(t('planificando', 'cambios')).toBe(false);
    expect(t('revision', 'preview', {hayPreview: false})).toBe(true);
    expect(t('revision', 'preview', {hayPreview: true})).toBe(false);
    for (const f of ['error', 'interrumpido', 'necesita_accion']) expect(t(f, 'reintentar')).toBe(true);
    expect(t('listo', 'reintentar')).toBe(false);
    for (const f of ['estructurando', 'planificando', 'exportando']) expect(t(f, 'cancelar')).toBe(true);
    expect(t('revision', 'cancelar')).toBe(false);
    expect(t('revision', 'volar')).toBe(false);
  });
});

describe('listar', () => {
  it('mezcla decks de terminal, decks con estado y cursos', () => {
    fs.writeFileSync(path.join(decks(), 'T.deck.json'), JSON.stringify({meta: {topic: 'Tema T'}}));
    est.guardarEstado(root, 'W', {tipo: 'tema', fase: 'estructura', entrada: {texto: 'Unidad 1\nCasa'}});
    fs.writeFileSync(path.join(decks(), 'C.course.json'), JSON.stringify({name: 'C', items: []}));
    const l = est.listar(root);
    const by = Object.fromEntries(l.map((x: {nombre: string}) => [x.nombre, x]));
    expect(Object.keys(by).sort()).toEqual(['C', 'T', 'W']);
    expect(by.T.titulo).toBe('Tema T');
    expect(by.T.fase).toBe('revision');
    expect(by.W.fase).toBe('estructura');
    expect(by.C.tipo).toBe('curso');
  });
});

describe('log', () => {
  it('añade y lee', () => {
    est.agregarLog(root, 'A', 'uno\ndos');
    est.agregarLog(root, 'A', 'tres');
    expect(est.leerLog(root, 'A')).toEqual(['uno dos', 'tres']);
    expect(est.leerLog(root, '../x')).toEqual([]);
  });
});

describe('cola y segundo plano', () => {
  it('guarda en_cola con su acción y el interruptor fondo', () => {
    const r = fs.mkdtempSync(path.join(os.tmpdir(), 'pres-cola-'));
    fs.mkdirSync(path.join(r, 'decks'));
    est.guardarEstado(r, 'A', {tipo: 'tema', fase: 'en_cola', cola: {accion: 'aprobar', datos: {}, desde: 'estructura', en: 5}});
    const e = est.leerEstado(r, 'A');
    expect(e.fase).toBe('en_cola');
    expect(e.cola).toEqual({accion: 'aprobar', datos: {}, desde: 'estructura', en: 5});
    expect(est.transicionValida(e, 'cancelar')).toBe(true);
    est.guardarEstado(r, 'A', {cola: null});
    expect(est.leerEstado(r, 'A').cola).toBeNull();
    est.guardarEstado(r, 'C', {tipo: 'curso', fase: 'listo', fondo: true});
    expect(est.leerEstado(r, 'C').fondo).toBe(true);
    expect(est.leerEstado(r, 'A').fondo).toBe(false);
    expect(est.marcarInterrumpidos(r)).toEqual([]); // en_cola sobrevive a un reinicio
    fs.rmSync(r, {recursive: true, force: true});
  });
});

describe('listar con cursos', () => {
  it('una presentación nombrada por un curso sale con su curso', () => {
    const r = fs.mkdtempSync(path.join(os.tmpdir(), 'pres-lc-'));
    fs.mkdirSync(path.join(r, 'decks'));
    fs.writeFileSync(path.join(r, 'decks', 'C.course.json'), JSON.stringify({items: [{class: 10, topic: 'x', deck: 'D'}]}));
    est.guardarEstado(r, 'D', {tipo: 'tema', fase: 'listo'});
    expect(est.listar(r).find((x: {nombre: string}) => x.nombre === 'D')).toMatchObject({curso: 'C', clase: 10});
    fs.rmSync(r, {recursive: true, force: true});
  });
});
