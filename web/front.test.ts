// Funciones puras del navegador (web/public/comun.js) y el esqueleto de index.html.
import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {etapaDeFase, textoDeFase, botonesDeFase, mb, reloj, tipoDeLinea, ACEPTA, agrupar, carpetas, resumenCurso, tituloConPendientes, ESTADOS_EN_CURSO} from './public/comun.js';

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
    for (const id of ['vista-inicio', 'vista-deck', 'vista-curso', 'vista-mis', 'avisos']) expect(html).toContain(`id="${id}"`);
    expect(html).toMatch(/<script type="module" src="main\.js"><\/script>/);
  });
  it('los módulos importados existen', () => {
    const dir = path.join(__dirname, 'public');
    for (const f of ['main.js', 'comun.js', 'ui.js', 'esquema.js', 'pendientes.js', 'inicio.js', 'deck.js', 'curso.js', 'mis.js', 'style.css']) expect(fs.existsSync(path.join(dir, f))).toBe(true);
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
