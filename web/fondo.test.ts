import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {crearFondo} = require('./fondo.js');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const est = require('./estado.js');

let root: string;
let avisos: {titulo: string; texto: string; url: string}[];
let llamadas: string[];
const put = (rel: string, data = 'x') => {
  const f = path.join(root, rel);
  fs.mkdirSync(path.dirname(f), {recursive: true});
  fs.writeFileSync(f, data);
};
const flujoFalso = (cola: unknown = null) => ({
  procesarCola: async () => (llamadas.push('cola'), cola),
  adelantar: async () => (llamadas.push('adelantar'), null),
});

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pres-fondo-'));
  fs.mkdirSync(path.join(root, 'decks'));
  avisos = [];
  llamadas = [];
});
afterEach(() => fs.rmSync(root, {recursive: true, force: true}));

describe('fondo', () => {
  it('primero la cola; si no hay nada, adelanta', async () => {
    const f = crearFondo({root, flujo: flujoFalso(), avisar: (a: never) => avisos.push(a)});
    await f.tick();
    expect(llamadas).toEqual(['cola', 'adelantar']);
    llamadas = [];
    const g = crearFondo({root, flujo: flujoFalso({ok: true}), avisar: () => {}});
    await g.tick();
    expect(llamadas).toEqual(['cola']);
  });

  it('avisa cuando una presentación pasa a esperar aprobación, no al arrancar', async () => {
    est.guardarEstado(root, 'A', {tipo: 'tema', fase: 'estructura'});
    const f = crearFondo({root, flujo: flujoFalso(), avisar: (a: never) => avisos.push(a), base: 'http://localhost:3001/'});
    await f.tick();
    expect(avisos).toEqual([]); // lo que ya esperaba al arrancar no se repite
    est.guardarEstado(root, 'B', {tipo: 'tema', fase: 'estructurando'});
    await f.tick();
    est.guardarEstado(root, 'B', {fase: 'estructura'});
    await f.tick();
    expect(avisos).toHaveLength(1);
    expect(avisos[0].texto).toMatch(/estructura/i);
    expect(avisos[0].url).toBe('http://localhost:3001/#/deck/B');
    await f.tick();
    expect(avisos).toHaveLength(1);
  });

  it('al quedar lista una clase de curso mueve una carpeta suelta a la del curso', async () => {
    put('decks/Curso.course.json', JSON.stringify({version: 1, name: 'Curso', meta: {level: 'A1'}, source: null, items: [{class: 1, topic: 'Uno', group: 'Módulo 1', deck: 'C1'}]}));
    est.guardarEstado(root, 'C1', {tipo: 'clase', entrada: {curso: 'Curso', clase: 1}, fase: 'exportando'});
    const f = crearFondo({root, flujo: flujoFalso(), avisar: (a: never) => avisos.push(a)});
    await f.tick();
    put('media/output/C1/C1.pdf', 'pdf');
    est.guardarEstado(root, 'C1', {fase: 'listo'});
    await f.tick();
    expect(fs.existsSync(path.join(root, 'media/output/Curso/Módulo 1/C1/C1.pdf'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'media/output/C1'))).toBe(false);
    expect(avisos.at(-1)?.texto).toMatch(/descargar/i);
  });

  it('pendientes: lo que espera a la profe', () => {
    est.guardarEstado(root, 'A', {tipo: 'tema', fase: 'estructura'});
    est.guardarEstado(root, 'B', {tipo: 'tema', fase: 'listo'});
    est.guardarEstado(root, 'C', {tipo: 'clase', entrada: {curso: 'X', clase: 2}, fase: 'revision'});
    const p = est.pendientes(root);
    expect(p.map((x: {nombre: string}) => x.nombre).sort()).toEqual(['A', 'C']);
    expect(p.find((x: {nombre: string}) => x.nombre === 'C').curso).toBe('X');
  });
});
