import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const files = require('./files.js');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const est = require('./estado.js');

let root: string;
const put = (rel: string, data = 'x') => {
  const f = path.join(root, rel);
  fs.mkdirSync(path.dirname(f), {recursive: true});
  fs.writeFileSync(f, data);
  return f;
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pres-files-'));
  fs.mkdirSync(path.join(root, 'decks'));
  fs.mkdirSync(path.join(root, 'media', 'input'), {recursive: true});
});
afterEach(() => fs.rmSync(root, {recursive: true, force: true}));

describe('subidas', () => {
  it('validarSubida', () => {
    expect(files.validarSubida({ext: 'pdf', bytes: 10}).ok).toBe(true);
    expect(files.validarSubida({ext: 'exe', bytes: 10}).error).toMatch(/pptx, pdf, docx, md, txt o potx/);
    expect(files.validarSubida({ext: 'pdf', bytes: 101 * 1024 * 1024}).error).toMatch(/100 MB/);
    expect(files.validarSubida({ext: 'pdf', bytes: 0}).error).toMatch(/vacío/);
  });
  it('rutaSubida sanea y no sobrescribe', () => {
    const inp = path.join(root, 'media', 'input');
    expect(files.rutaSubida(inp, 'English Idioms.pdf', 'pdf').archivo).toBe('media/input/English_Idioms.pdf');
    put('media/input/English_Idioms.pdf');
    const r = files.rutaSubida(inp, 'English Idioms.pdf', 'pdf');
    expect(r.archivo).toBe('media/input/English_Idioms_2.pdf');
    expect(r.ruta).toBe(path.join(inp, 'English_Idioms_2.pdf'));
  });
});

describe('descargas', () => {
  beforeEach(() => {
    put('media/output/N/N.pdf');
    put('media/output/N/N.pptx');
    put('media/output/N/N_preview.png');
    put('media/output/N/preview/slide_01.png');
    put('media/output/N/preview/slide_02.png');
  });
  it('válidas', () => {
    const pdf = files.resolverDescarga(root, 'N', 'pdf');
    expect(pdf.ruta).toBe(path.join(root, 'media', 'output', 'N', 'N.pdf'));
    expect(pdf.mime).toBe('application/pdf');
    expect(pdf.descarga).toBe('N.pdf');
    expect(files.resolverDescarga(root, 'N', 'preview').descarga).toBeNull();
    expect(files.resolverDescarga(root, 'N', 'slide', 2).ruta).toBe(path.join(root, 'media', 'output', 'N', 'preview', 'slide_02.png'));
  });
  it('rechaza lo raro', () => {
    for (const n of ['../N', '%2e%2e', 'N/..', '']) expect(files.resolverDescarga(root, n, 'pdf')).toBeNull();
    expect(files.resolverDescarga(root, 'N', 'exe')).toBeNull();
    expect(files.resolverDescarga(root, 'N', 'slide', 3)).toBeNull();
    expect(files.resolverDescarga(root, 'N', 'slide', 0)).toBeNull();
    expect(files.resolverDescarga(root, 'N', 'slide', '1; rm')).toBeNull();
    expect(files.resolverDescarga(root, 'X', 'pdf')).toBeNull();
  });
  it('archivosDe', () => {
    expect(files.archivosDe(root, 'N')).toEqual({preview: true, pptx: true, pdf: true, slides: 2});
    expect(files.archivosDe(root, 'X')).toEqual({preview: false, pptx: false, pdf: false, slides: 0});
  });
});

describe('cursos', () => {
  it('clasesDe', () => {
    put('decks/C.course.json', JSON.stringify({name: 'C', items: [
      {class: 1, topic: 'Uno', notes: '', deck: 'C_01'},
      {class: 2, topic: 'Dos', notes: '', deck: 'C_02'},
    ]}));
    est.guardarEstado(root, 'C_01', {tipo: 'clase', fase: 'revision'});
    expect(files.clasesDe(root, 'C')).toMatchObject([
      {clase: 1, tema: 'Uno', deck: 'C_01', fase: 'revision'},
      {clase: 2, tema: 'Dos', deck: 'C_02', fase: 'nueva'},
    ]);
    expect(files.leerCurso(root, 'X')).toBeNull();
    expect(files.clasesDe(root, 'X')).toEqual([]);
  });
});

describe('slides sobrantes', () => {
  it('cuenta según el deck, no PNG viejos', () => {
    const r = fs.mkdtempSync(path.join(os.tmpdir(), 'pres-sl-'));
    const w = (rel: string, d = 'x') => { const f = path.join(r, rel); fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, d); };
    w('decks/T.deck.json', JSON.stringify({slides: [{}, {}, {}]}));
    for (let i = 1; i <= 5; i++) w(`media/output/T/preview/slide_0${i}.png`);
    expect(files.archivosDe(r, 'T').slides).toBe(3);
    expect(files.resolverDescarga(r, 'T', 'slide', '4')).toBeNull();
    expect(files.resolverDescarga(r, 'T', 'slide', '3')).not.toBeNull();
    fs.rmSync(r, {recursive: true, force: true});
  });
});

describe('subidas Word', () => {
  it('acepta docx', () => {
    expect(files.validarSubida({ext: 'docx', bytes: 10}).ok).toBe(true);
    expect(files.validarSubida({ext: 'doc', bytes: 10}).ok).toBe(false);
  });
});

describe('carpeta del curso por módulos', () => {
  const curso = {
    version: 1, name: 'Ingles_A1', meta: {level: 'A1'}, source: null,
    items: [
      {class: 1, topic: 'Alfabeto, Saludos', group: 'Módulo 1: Fundamentos', deck: 'Unidad_1_Alfabeto'},
      {class: 10, topic: 'El Hogar / Posesión?', group: 'Módulo 3: Vida "Cotidiana"', deck: 'Unidad_10_Hogar'},
      {class: 11, topic: 'Sin módulo', deck: 'Unidad_11'},
    ],
  };
  beforeEach(() => put('decks/Ingles_A1.course.json', JSON.stringify(curso)));

  it('nombreWindows quita caracteres prohibidos', () => {
    expect(files.nombreWindows('Módulo 3: Vida "Cotidiana"')).toBe('Módulo 3 - Vida Cotidiana');
    expect(files.nombreWindows('El Hogar / Posesión?.')).toBe('El Hogar - Posesión');
    expect(files.nombreWindows('CON')).toBe('_CON');
  });

  it('las clases del curso salen en <curso>/<módulo>/<deck>/', () => {
    expect(est.outputDir(root, 'Unidad_10_Hogar')).toBe(path.join(root, 'media', 'output', 'Ingles_A1', 'Módulo 3 - Vida Cotidiana', 'Unidad_10_Hogar'));
    expect(est.outputDir(root, 'Unidad_11')).toBe(path.join(root, 'media', 'output', 'Ingles_A1', 'Sin módulo', 'Unidad_11'));
    expect(est.outputDir(root, 'Suelta')).toBe(path.join(root, 'media', 'output', 'Suelta'));
  });

  it('con la clase en dos cursos gana el más reciente', () => {
    const viejo = put('decks/Viejo.course.json', JSON.stringify({...curso, name: 'Viejo'}));
    fs.utimesSync(viejo, 1000, 1000);
    expect(est.cursoDe(root, 'Unidad_10_Hogar')).toEqual({curso: 'Ingles_A1', modulo: 'Módulo 3 - Vida Cotidiana'});
  });

  it('mueve las carpetas sueltas al curso y borra restos', () => {
    put('media/output/Unidad_10_Hogar/Unidad_10_Hogar.pdf', 'pdf');
    put('media/output/Unidad_10_Hogar/preview/slide_01.png', 'png');
    put('media/output/Unidad_11/Unidad_11.pdf', 'pdf11');
    const mod = 'media/output/Ingles_A1/Módulo 3 - Vida Cotidiana';
    put(`${mod}/10 - El Hogar - Posesión.pdf`, 'viejo'); // copia suelta antigua
    put(`${mod}/10 - El Hogar - Posesión/10 - El Hogar - Posesión.pptx`, 'viejo'); // carpeta antigua
    put(`${mod}/Unidad_10_Hogar/Unidad_10_Hogar.pptx`, 'pptx'); // ya generado en su sitio
    expect(files.organizarCurso(root, 'Ingles_A1')).toHaveLength(2);
    const u = path.join(root, mod, 'Unidad_10_Hogar');
    expect(fs.readFileSync(path.join(u, 'Unidad_10_Hogar.pdf'), 'utf8')).toBe('pdf');
    expect(fs.readFileSync(path.join(u, 'Unidad_10_Hogar.pptx'), 'utf8')).toBe('pptx');
    expect(fs.existsSync(path.join(u, 'preview', 'slide_01.png'))).toBe(true);
    expect(fs.readdirSync(path.join(root, mod))).toEqual(['Unidad_10_Hogar']);
    expect(fs.existsSync(path.join(root, 'media/output/Unidad_10_Hogar'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'media/output/Ingles_A1/Sin módulo/Unidad_11/Unidad_11.pdf'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'media/output/Ingles_A1/Módulo 1 - Fundamentos'))).toBe(false);
    expect(files.organizarCurso(root, 'Ingles_A1')).toHaveLength(0); // ya al día
    expect(files.archivosDe(root, 'Unidad_10_Hogar')).toMatchObject({pdf: true, pptx: true, slides: 1});
  });

  it('clasesDe incluye módulo y descargas', () => {
    put('media/output/Ingles_A1/Módulo 3 - Vida Cotidiana/Unidad_10_Hogar/Unidad_10_Hogar.pdf', 'pdf');
    const c = files.clasesDe(root, 'Ingles_A1');
    expect(c[1]).toMatchObject({clase: 10, grupo: 'Módulo 3: Vida "Cotidiana"', pdf: true, pptx: false});
    expect(c[2].grupo).toBe('');
  });
});

describe('resolverTemario', () => {
  it('el PDF solo si es de la versión actual del temario (mtime >= updated)', () => {
    put('decks/T.temario.json', JSON.stringify({updated: '2026-12-05T10:00:00Z'}));
    put('media/output/Temarios/T/T.docx', 'PK');
    const pdf = put('media/output/Temarios/T/T.pdf', '%PDF');
    const t = (iso: string) => new Date(iso);
    fs.utimesSync(pdf, t('2026-12-04T10:00:00Z'), t('2026-12-04T10:00:00Z'));
    expect(files.resolverTemario(root, 'T', 'pdf')).toBeNull();
    expect(files.resolverTemario(root, 'T', 'docx')).not.toBeNull();
    fs.utimesSync(pdf, t('2026-12-05T10:00:01Z'), t('2026-12-05T10:00:01Z'));
    expect(files.resolverTemario(root, 'T', 'pdf')).toMatchObject({descarga: 'T.pdf'});
  });
});
