import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const es = require('./estilos.js');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const est = require('./estado.js');

let root: string;
const put = (rel: string, data: string = 'x') => {
  const f = path.join(root, rel);
  fs.mkdirSync(path.dirname(f), {recursive: true});
  fs.writeFileSync(f, data);
};
const edad = (rel: string, ms: number) => {
  const t = new Date(ms);
  fs.utimesSync(path.join(root, rel), t, t);
};
const estilosFile = () => path.join(root, 'assets', 'estilos.json');
const leerArchivo = () => JSON.parse(fs.readFileSync(estilosFile(), 'utf8'));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pres-estilos-'));
  fs.mkdirSync(path.join(root, 'decks'));
});
afterEach(() => fs.rmSync(root, {recursive: true, force: true}));

describe('vectores compartidos con engine/paletas.py', () => {
  const vectores = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'engine', 'tests', 'fixtures', 'paletas_vectores.json'), 'utf8'));
  // sin assets/ en un root vacío: usa el paletas.json del repo
  const paletas = es.cargarPaletas(fs.mkdtempSync(path.join(os.tmpdir(), 'pres-estilos-vacio-')));
  it('son 17', () => expect(vectores).toHaveLength(17));
  for (const [i, v] of vectores.entries()) {
    it(`vector ${i}: ${v.paleta} + ${JSON.stringify(v.principal)}`, () => {
      const d = es.derivar(paletas[v.paleta], v.principal);
      const {colores_word: cw, ...colores} = v.esperado;
      for (const k of Object.keys(colores)) expect(d[k]).toBe(colores[k]);
      expect(es.coloresWord(d)).toEqual(cw);
    });
  }
  it('corregirContraste oscurece hasta 4.5:1 y deja los buenos tal cual', () => {
    expect(es.corregirContraste('#ffd54f')).toBe('#806B28');
    expect(es.corregirContraste('#FFFFFF')).toBe('#737373');
    expect(es.corregirContraste('#1e6fa8')).toBe('#1E6FA8');
    expect(es.contrasteBlanco('#000000')).toBeCloseTo(21, 5);
  });
  it('derivar no cambia la paleta de entrada', () => {
    const p = paletas.original;
    const copia = JSON.stringify(p);
    const d = es.derivar(p, '#123456');
    expect(d.word).toBeUndefined();
    expect(JSON.stringify(p)).toBe(copia);
  });
});

describe('cargarPaletas', () => {
  it('lee las 8 del repo, en orden, con original primero', () => {
    const ids = Object.keys(es.cargarPaletas(root));
    expect(ids[0]).toBe('original');
    expect(ids).toHaveLength(8);
  });
  it('un paletas.json propio válido manda; uno dañado o sin original usa el del repo', () => {
    const orig = es.cargarPaletas(root).original;
    put('assets/paletas.json', JSON.stringify({paletas: [orig, {...orig, id: 'otra', nombre: 'Otra'}, {id: 'mala'}]}));
    expect(Object.keys(es.cargarPaletas(root))).toEqual(['original', 'otra']);
    put('assets/paletas.json', '{roto');
    expect(Object.keys(es.cargarPaletas(root))).toHaveLength(8);
    put('assets/paletas.json', JSON.stringify({paletas: [{...orig, id: 'otra'}]}));
    expect(Object.keys(es.cargarPaletas(root))).toHaveLength(8);
  });
});

describe('leerEstilos', () => {
  it('sin archivo: todos en original, sin error', () => {
    const r = es.leerEstilos(root);
    expect(r.error).toBeUndefined();
    expect(Object.keys(r.niveles)).toEqual(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
    expect(r.niveles.A1).toEqual({paleta: 'original', principal: null, cambiado: null});
  });
  it('dañado o a medio escribir: todos en original con error', () => {
    for (const malo of ['{"niveles": {"A1": {"paleta": "oce', 'null', '[1]', '"x"']) {
      put('assets/estilos.json', malo);
      const r = es.leerEstilos(root);
      expect(r.error).toMatch(/estilos\.json/);
      expect(r.niveles.A1.paleta).toBe('original');
    }
  });
  it('entradas mal formadas: original; principal malo se ignora; cambiado se conserva', () => {
    put('assets/estilos.json', JSON.stringify({version: 1, niveles: {
      A1: {paleta: 'oceano', principal: '#1e6fa8', cambiado: '2026-12-01T10:00:00.000Z'},
      A2: {paleta: 'noexiste'}, B1: {paleta: ['oceano']}, B2: 'oceano', C1: {paleta: 'bosque', principal: 'rojo'},
    }}));
    const r = es.leerEstilos(root);
    expect(r.error).toBeUndefined();
    expect(r.niveles.A1).toEqual({paleta: 'oceano', principal: '#1E6FA8', cambiado: '2026-12-01T10:00:00.000Z'});
    expect(r.niveles.A2.paleta).toBe('original');
    expect(r.niveles.B1.paleta).toBe('original');
    expect(r.niveles.B2.paleta).toBe('original');
    expect(r.niveles.C1).toEqual({paleta: 'bosque', principal: null, cambiado: null});
    put('assets/estilos.json', JSON.stringify({niveles: []}));
    expect(es.leerEstilos(root).niveles.A1.paleta).toBe('original');
  });
  it('paletaDeNivel sigue las reglas de paleta_de_nivel', () => {
    put('assets/estilos.json', JSON.stringify({niveles: {A2: {paleta: 'oceano', principal: '#FFD54F'}}}));
    expect(es.paletaDeNivel(root, 'A2').principal).toBe('#806B28');
    expect(es.paletaDeNivel(root, 'A1').principal).toBe('#E91E8C');
    expect(es.paletaDeNivel(root, 'Z9').principal).toBe('#E91E8C');
  });
});

describe('guardarNivel', () => {
  it('valida nivel, paleta y color', () => {
    expect(es.guardarNivel(root, 'Z1', {paleta: 'oceano'})).toMatchObject({ok: false, error: expect.stringMatching(/nivel/i)});
    expect(es.guardarNivel(root, 'A1', {paleta: 'nada'})).toMatchObject({ok: false, error: expect.stringMatching(/paleta/i)});
    expect(es.guardarNivel(root, 'A1', {paleta: 3})).toMatchObject({ok: false});
    for (const malo of ['rojo', '#FFF', '#GGGGGG', 12, ['#123456']]) {
      expect(es.guardarNivel(root, 'A1', {paleta: 'oceano', principal: malo})).toMatchObject({ok: false, error: expect.stringMatching(/#RRGGBB/)});
    }
    expect(es.guardarNivel(root, 'A1', null)).toMatchObject({ok: false});
    expect(fs.existsSync(estilosFile())).toBe(false);
  });
  it('pone cambiado solo si algo cambia de verdad', () => {
    expect(es.guardarNivel(root, 'A1', {paleta: 'original', principal: null})).toMatchObject({ok: true});
    expect(leerArchivo().niveles.A1.cambiado ?? null).toBeNull(); // original sin color = lo de antes
    expect(es.guardarNivel(root, 'A2', {paleta: 'oceano', principal: null}).ok).toBe(true);
    const c1 = leerArchivo().niveles.A2.cambiado;
    expect(Number.isNaN(Date.parse(c1))).toBe(false);
    expect(leerArchivo().version).toBe(1);
    // el selector de color da minúsculas: el mismo principal de la paleta no es un cambio
    put('assets/estilos.json', JSON.stringify({version: 1, niveles: {...leerArchivo().niveles, A2: {paleta: 'oceano', principal: null, cambiado: '2026-01-01T00:00:00.000Z'}}}));
    es.guardarNivel(root, 'A2', {paleta: 'oceano', principal: '#1e6fa8'});
    expect(leerArchivo().niveles.A2.cambiado).toBe('2026-01-01T00:00:00.000Z');
    // principal propio: cambio; se guarda lo que eligió (en mayúsculas), sin corregir
    es.guardarNivel(root, 'A2', {paleta: 'oceano', principal: '#ffd54f'});
    const a2 = leerArchivo().niveles.A2;
    expect(a2.principal).toBe('#FFD54F');
    expect(a2.cambiado).not.toBe('2026-01-01T00:00:00.000Z');
    // otra vez el mismo en minúsculas: sin cambio
    put('assets/estilos.json', JSON.stringify({version: 1, niveles: {...leerArchivo().niveles, A2: {...a2, cambiado: '2026-02-02T00:00:00.000Z'}}}));
    es.guardarNivel(root, 'A2', {paleta: 'oceano', principal: '#ffd54f'});
    expect(leerArchivo().niveles.A2.cambiado).toBe('2026-02-02T00:00:00.000Z');
    // cambiar de paleta sí
    es.guardarNivel(root, 'A2', {paleta: 'bosque', principal: '#ffd54f'});
    expect(leerArchivo().niveles.A2.cambiado).not.toBe('2026-02-02T00:00:00.000Z');
    // los demás niveles no se tocan
    expect(leerArchivo().niveles.A1.paleta).toBe('original');
  });
  it('escribe con temporal + renombrar y sin restos; repara un archivo dañado', () => {
    put('assets/estilos.json', '{roto');
    expect(es.guardarNivel(root, 'B1', {paleta: 'ciruela'}).ok).toBe(true);
    expect(leerArchivo().niveles.B1.paleta).toBe('ciruela');
    expect(fs.readdirSync(path.join(root, 'assets')).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });
  it('un archivo dañado se copia a estilos.json.danado antes de reescribirlo', () => {
    put('assets/estilos.json', '{"niveles": {"A1": {"paleta": "oceano",');
    expect(es.guardarNivel(root, 'B1', {paleta: 'ciruela'}).ok).toBe(true);
    expect(fs.readFileSync(path.join(root, 'assets', 'estilos.json.danado'), 'utf8')).toBe('{"niveles": {"A1": {"paleta": "oceano",');
    // un archivo sano no deja copia
    fs.rmSync(path.join(root, 'assets', 'estilos.json.danado'));
    es.guardarNivel(root, 'B2', {paleta: 'bosque'});
    expect(fs.existsSync(path.join(root, 'assets', 'estilos.json.danado'))).toBe(false);
  });
  it('si no se puede escribir: 409 en español y sin restos', () => {
    fs.mkdirSync(path.join(root, 'assets', 'estilos.json'), {recursive: true}); // un directorio: rename falla
    const r = es.guardarNivel(root, 'A1', {paleta: 'oceano'});
    expect(r).toMatchObject({ok: false, status: 409, error: 'No pude guardar; repite en un momento.'});
    expect(fs.readdirSync(path.join(root, 'assets')).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });
  it('dos niveles guardados seguidos conservan las dos entradas', () => {
    es.guardarNivel(root, 'A1', {paleta: 'oceano'});
    es.guardarNivel(root, 'C1', {paleta: 'bosque', principal: '#123456'});
    const n = leerArchivo().niveles;
    expect(n.A1.paleta).toBe('oceano');
    expect(n.C1).toMatchObject({paleta: 'bosque', principal: '#123456'});
  });
  it('conserva entradas de otros niveles tal cual', () => {
    put('assets/estilos.json', JSON.stringify({version: 1, niveles: {C2: {paleta: 'pizarra', principal: null, cambiado: '2026-03-03T00:00:00.000Z', extra: 1}}}));
    es.guardarNivel(root, 'A1', {paleta: 'oceano'});
    expect(leerArchivo().niveles.C2).toEqual({paleta: 'pizarra', principal: null, cambiado: '2026-03-03T00:00:00.000Z', extra: 1});
  });
});

describe('material del nivel (viejos y total)', () => {
  const ANTES = Date.parse('2026-11-01T00:00:00Z');
  const DESPUES = Date.parse('2026-12-05T00:00:00Z');
  const CAMBIO = '2026-12-01T00:00:00.000Z';
  const deck = (n: string, level: string | null, extra: object = {}, pdfMs: number | null = ANTES) => {
    put(`decks/${n}.deck.json`, JSON.stringify({meta: {topic: n, ...(level ? {level} : {})}, slides: [], ...extra}));
    edad(`decks/${n}.deck.json`, ANTES - 1000);
    if (pdfMs !== null) {
      put(`media/output/${n}/${n}.pdf`);
      edad(`media/output/${n}/${n}.pdf`, pdfMs);
    }
  };
  const temario = (t: string, level: string, pdfMs: number | null = ANTES, docx = true) => {
    put(`decks/${t}.temario.json`, JSON.stringify({version: 1, name: t, level, title: t, modules: []}));
    if (docx) put(`media/output/Temarios/${t}/${t}.docx`);
    if (pdfMs !== null) {
      put(`media/output/Temarios/${t}/${t}.pdf`);
      edad(`media/output/Temarios/${t}/${t}.pdf`, pdfMs);
    }
  };
  const elegir = (nivel: string, cambiado: string | null = CAMBIO) => put('assets/estilos.json', JSON.stringify({version: 1, niveles: {[nivel]: {paleta: 'oceano', principal: null, cambiado}}}));

  it('cuenta los PDF anteriores a cambiado; plantillas y otros niveles no cuentan', () => {
    elegir('A2');
    deck('D1', 'A2'); // viejo
    deck('D2', 'A2', {}, DESPUES); // nuevo
    put('media/input/p.pptx');
    deck('D3', 'A2', {mode: 'homogeneizar', template: 'media/input/p.pptx'}); // plantilla: nunca viejo
    deck('D4', 'A2', {mode: 'homogeneizar', template: 'media/input/falta.pptx'}); // plantilla aunque falte el archivo: igual que _use_template
    deck('D8', 'A2', {template: 'media/input/p.pptx'}); // template sin homogeneizar: el motor usa la paleta
    deck('D5', 'A1'); // otro nivel
    deck('D6', null); // sin nivel
    deck('D7', 'A2', {}, null); // sin PDF
    temario('T1', 'A2'); // viejo
    temario('T2', 'A2', DESPUES); // nuevo
    temario('T3', 'B1'); // otro nivel
    temario('T4', 'A2', null); // solo Word: no cuenta como viejo, pero sí se reexporta
    const m = es.material(root);
    expect(m.A2.viejos).toBe(3); // D1, D8 y T1
    expect(m.A2.clases.map((c: {nombre: string}) => c.nombre).sort()).toEqual(['D1', 'D2', 'D8']);
    expect(m.A2.temarios.map((t: {nombre: string}) => t.nombre).sort()).toEqual(['T1', 'T2', 'T4']);
    expect(m.A1.viejos).toBe(0); // A1 sin cambiado
    expect(m.A1.clases.map((c: {nombre: string}) => c.nombre)).toEqual(['D5']);
    expect(m.B1.temarios.map((t: {nombre: string}) => t.nombre)).toEqual(['T3']);
  });
  it('total: lo que Aplicar volvería a exportar (sin lo ocupado ni lo que no está listo)', () => {
    elegir('A2');
    deck('D1', 'A2');
    deck('D2', 'A2');
    deck('D3', 'A2');
    est.guardarEstado(root, 'D1', {tipo: 'tema', fase: 'listo'});
    est.guardarEstado(root, 'D2', {tipo: 'tema', fase: 'en_cola', cola: {accion: 'reexportar', datos: {}, desde: 'listo', en: 1}});
    est.guardarEstado(root, 'D3', {tipo: 'tema', fase: 'revision'});
    temario('T1', 'A2');
    temario('T2', 'A2');
    temario('T3', 'A2');
    est.guardarEstado(root, 'T2', {tipo: 'temario', fase: 'en_cola', cola: {accion: 'exportar', datos: {}, desde: 'listo', en: 1}});
    const m = es.material(root, {activo: (n: string) => n === 'T3'});
    expect(m.A2.total).toBe(2); // D1 y T1
    expect(m.A2.clases.filter((c: {libre: boolean}) => c.libre).map((c: {nombre: string}) => c.nombre)).toEqual(['D1']);
    expect(m.A2.temarios.filter((t: {libre: boolean}) => t.libre).map((t: {nombre: string}) => t.nombre)).toEqual(['T1']);
  });
  it('sin cambiado no hay nada viejo', () => {
    elegir('A2', null);
    deck('D1', 'A2');
    expect(es.material(root).A2.viejos).toBe(0);
  });
});

describe('resumen (GET /api/estilos)', () => {
  it('paletas dañadas en root y en el repo: error claro en español, sin lanzar', () => {
    put('assets/paletas.json', '{"paletas": [');
    put('malo/paletas.json', 'no json');
    const r = es.resumen(root, {bundled: path.join(root, 'malo', 'paletas.json')});
    expect(r).toEqual({ok: false, status: 500, error: 'El archivo de paletas está dañado.'});
  });
  it('forma completa por nivel, con corregido', () => {
    put('assets/estilos.json', JSON.stringify({version: 1, niveles: {A2: {paleta: 'oceano', principal: '#ffd54f', cambiado: '2026-12-01T00:00:00.000Z'}}}));
    const r = es.resumen(root);
    expect(r.error).toBeUndefined();
    expect(r.paletas.map((p: {id: string}) => p.id)[0]).toBe('original');
    expect(r.niveles.A2).toMatchObject({paleta: 'oceano', principal: '#FFD54F', corregido: true, cambiado: '2026-12-01T00:00:00.000Z', viejos: 0, total: 0});
    expect(r.niveles.A2.efectivo.principal).toBe('#806B28');
    expect(r.niveles.A1).toMatchObject({paleta: 'original', principal: null, corregido: false, cambiado: null});
    expect(r.niveles.A1.efectivo.principal).toBe('#E91E8C');
  });
  it('estilos.json dañado: original con error', () => {
    put('assets/estilos.json', '{"niv');
    const r = es.resumen(root);
    expect(r.error).toMatch(/estilos\.json/);
    for (const n of ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']) expect(r.niveles[n].paleta).toBe('original');
  });
});
