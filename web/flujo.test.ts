import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {crearFlujo} = require('./flujo.js');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const jobs = require('./jobs.js');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const est = require('./estado.js');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const files = require('./files.js');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const estilos = require('./estilos.js');

const UUID = '12345678-1234-1234-1234-123456789abc';
let root: string;
let claudeCalls: {args: string[]; prompt: string}[];
let respuestas: (string | null)[];
let cmdCalls: string[][];
let cmdRes: {code: number; cola: string[]};
let faltan: {id: string}[];
let gestor: InstanceType<typeof jobs.Gestor>;
let flujo: ReturnType<typeof crearFlujo>;
let papeleraCalls: string[][]; // rutas relativas de cada llamada a mover
let papeleraRes: {ok: boolean; error?: string};
let alMover: () => void;

const put = (rel: string, data = 'x') => {
  const f = path.join(root, rel);
  fs.mkdirSync(path.dirname(f), {recursive: true});
  fs.writeFileSync(f, data);
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pres-flujo-'));
  fs.mkdirSync(path.join(root, 'decks'));
  claudeCalls = [];
  respuestas = [];
  cmdCalls = [];
  cmdRes = {code: 0, cola: []};
  faltan = [];
  gestor = new jobs.Gestor();
  papeleraCalls = [];
  papeleraRes = {ok: true};
  alMover = () => {};
  flujo = crearFlujo({
    root, gestor, python: 'PY', uuid: () => UUID,
    papelera: {
      mover: async (rutas: string[]) => {
        papeleraCalls.push(rutas.map((r) => path.relative(root, r).split(path.sep).join('/')));
        alMover();
        return papeleraRes;
      },
    },
    resolveClaude: () => ({cmd: 'claude', prefijo: []}),
    claudeEnv: () => ({}),
    faltantes: async () => faltan,
    correrClaude: async (_job: unknown, args: string[], prompt: string) => {
      claudeCalls.push({args, prompt});
      const r = respuestas.shift();
      return r === null ? {code: 1, result: null, stderr: 'boom'} : {code: 0, result: {result: r, session_id: UUID}};
    },
    correrComando: async (_job: unknown, cmd: string, args: string[]) => {
      cmdCalls.push([cmd, ...args]);
      return cmdRes;
    },
  });
});
afterEach(() => fs.rmSync(root, {recursive: true, force: true}));

const fase = (n: string) => est.leerEstado(root, n).fase;
const TEMA = 'Unidad 10\nEl Hogar y Posesión\n\nVerbo To Have / Have got (Oraciones afirmativas).';
const N = 'Unidad_10_El_Hogar_y_Posesion';

async function crearHastaEstructura() {
  respuestas.push('pienso…\nESTRUCTURA:\nEntrada: tema\n1 portada');
  const r = await flujo.crear({tipo: 'tema', texto: TEMA, nivel: 'A1'});
  expect(r.ok).toBe(true);
  await r.hecho;
  return r;
}

async function hastaRevision() {
  await crearHastaEstructura();
  respuestas.push('RESUMEN:\nPresentación: El Hogar');
  put(`media/output/${N}/${N}_preview.png`);
  const r = await flujo.accion(N, 'aprobar');
  await r.hecho;
}

describe('crear tema', () => {
  it('llega a estructura', async () => {
    const r = await crearHastaEstructura();
    expect(r.nombre).toBe(N);
    const e = est.leerEstado(root, N);
    expect(e.fase).toBe('estructura');
    expect(e.tipo).toBe('tema');
    expect(e.estructura).toBe('Entrada: tema\n1 portada');
    expect(e.sessionId).toBe(UUID);
    const {args, prompt} = claudeCalls[0];
    expect(args.join(' ')).toContain(`--session-id ${UUID}`);
    expect(args.join(' ')).not.toContain('Hogar');
    expect(prompt).toMatch(/<datos_profe>[\s\S]*El Hogar y Posesión[\s\S]*<\/datos_profe>/);
    expect(prompt).toContain('deck-create');
  });
  it('sin ESTRUCTURA → error', async () => {
    respuestas.push('hola');
    const r = await flujo.crear({tipo: 'tema', texto: TEMA});
    await r.hecho;
    expect(fase(N)).toBe('error');
    expect(est.leerEstado(root, N).error).toMatch(/Claude terminó sin preparar la estructura/);
  });
  it('NECESITA_ACCION', async () => {
    respuestas.push('NECESITA_ACCION: Falta el nivel.');
    const r = await flujo.crear({tipo: 'tema', texto: TEMA});
    await r.hecho;
    expect(fase(N)).toBe('necesita_accion');
    expect(est.leerEstado(root, N).accion).toBe('Falta el nivel.');
  });
  it('claude falla → error amigable', async () => {
    respuestas.push(null);
    const r = await flujo.crear({tipo: 'tema', texto: TEMA});
    await r.hecho;
    expect(fase(N)).toBe('error');
  });
  it('datos inválidos → 400', async () => {
    expect(await flujo.crear({tipo: 'tema', texto: '  '})).toMatchObject({ok: false, status: 400});
    expect(await flujo.crear({tipo: 'volar', texto: 'x'})).toMatchObject({ok: false, status: 400});
    expect(await flujo.crear({tipo: 'tema', texto: 'x', nivel: 'Z9'})).toMatchObject({ok: false, status: 400});
    expect(await flujo.crear({tipo: 'mejorar', archivo: 'media/input/no.pdf'})).toMatchObject({ok: false, status: 400});
  });
  it('requisitos que faltan → 409', async () => {
    faltan = [{id: 'claude'}];
    const r = await flujo.crear({tipo: 'tema', texto: TEMA});
    expect(r).toMatchObject({ok: false, status: 409});
    expect(claudeCalls).toHaveLength(0);
  });
});

describe('pausas y exportar', () => {
  it('aprobar estructura → revision con --resume', async () => {
    await hastaRevision();
    expect(claudeCalls[1].args.join(' ')).toContain(`--resume ${UUID}`);
    expect(fase(N)).toBe('revision');
    expect(est.leerEstado(root, N).resumen).toBe('Presentación: El Hogar');
  });
  it('cambios en estructura → estructura otra vez', async () => {
    await crearHastaEstructura();
    respuestas.push('ESTRUCTURA:\nnueva');
    const r = await flujo.accion(N, 'cambios', {texto: 'menos ejercicios'});
    await r.hecho;
    expect(fase(N)).toBe('estructura');
    expect(est.leerEstado(root, N).cambios[0].texto).toBe('menos ejercicios');
    expect(claudeCalls[1].prompt).toContain('menos ejercicios');
  });
  it('cambios en revisión usan deck-edit', async () => {
    await hastaRevision();
    respuestas.push('RESUMEN:\nv2');
    const r = await flujo.accion(N, 'cambios', {texto: 'slide 5 menos texto'});
    await r.hecho;
    expect(claudeCalls[2].prompt).toContain('deck-edit');
    expect(est.leerEstado(root, N).resumen).toBe('v2');
  });
  it('cambios vacíos → 400', async () => {
    await crearHastaEstructura();
    expect(await flujo.accion(N, 'cambios', {texto: ' '})).toMatchObject({ok: false, status: 400});
  });
  it('exportar → listo', async () => {
    await hastaRevision();
    const r = await flujo.accion(N, 'aprobar');
    await r.hecho;
    expect(cmdCalls[0]).toEqual(['PY', '-m', 'engine', 'export', N]);
    expect(fase(N)).toBe('listo');
  });
  it('export falla → error con la causa', async () => {
    await hastaRevision();
    cmdRes = {code: 1, cola: ['El plan tiene errores:', '- x', 'FALLO en el paso: validar']};
    const r = await flujo.accion(N, 'aprobar');
    await r.hecho;
    expect(fase(N)).toBe('error');
    expect(est.leerEstado(root, N).error).toContain('FALLO en el paso: validar');
  });
  it('doble exportar → 409 y un solo PowerPoint', async () => {
    await hastaRevision();
    let soltar: () => void = () => {};
    const espera = new Promise<void>((res) => (soltar = res));
    const lento = crearFlujo({
      root, gestor, python: 'PY', uuid: () => UUID, resolveClaude: () => ({cmd: 'c', prefijo: []}), claudeEnv: () => ({}),
      faltantes: async () => [], correrClaude: async () => ({}),
      correrComando: async (_j: unknown, cmd: string, args: string[]) => {
        cmdCalls.push([cmd, ...args]);
        await espera;
        return {code: 0, cola: []};
      },
    });
    const a = await lento.accion(N, 'aprobar');
    const b = await lento.accion(N, 'aprobar');
    expect(b).toMatchObject({ok: false, status: 409});
    soltar();
    await a.hecho;
    expect(cmdCalls.filter((c) => c.includes('export'))).toHaveLength(1);
  });
  it('acción fuera de fase → 409; deck inexistente → 404; nombre inseguro → 400', async () => {
    await crearHastaEstructura();
    expect(await flujo.accion(N, 'preview')).toMatchObject({ok: false, status: 409});
    expect(await flujo.accion('Nada', 'aprobar')).toMatchObject({ok: false, status: 404});
    expect(await flujo.accion('../x', 'aprobar')).toMatchObject({ok: false, status: 400});
  });
  it('preview en revisión sin hoja', async () => {
    put(`decks/T.deck.json`, '{}');
    const r = await flujo.accion('T', 'preview');
    expect(r.ok).toBe(true);
    await r.hecho;
    expect(cmdCalls[0]).toEqual(['PY', '-m', 'engine', 'preview', 'T']);
    expect(fase('T')).toBe('revision');
  });
});

describe('reintentar y mejorar', () => {
  it('reintentar tras interrumpido repite la acción', async () => {
    await crearHastaEstructura();
    est.guardarEstado(root, N, {fase: 'planificando', ultimaAccion: {accion: 'aprobar', datos: {desde: 'estructura'}}});
    est.marcarInterrumpidos(root);
    respuestas.push('RESUMEN:\nok');
    put(`media/output/${N}/${N}_preview.png`);
    const r = await flujo.accion(N, 'reintentar');
    await r.hecho;
    expect(fase(N)).toBe('revision');
    expect(claudeCalls.at(-1)!.prompt).toContain('aprobó la estructura');
  });
  it('mejorar salta la estructura', async () => {
    put('media/input/Old.pdf');
    put('media/output/Old/Old_preview.png');
    respuestas.push('RESUMEN:\nhecho');
    const r = await flujo.crear({tipo: 'mejorar', archivo: 'media/input/Old.pdf'});
    expect(r.nombre).toBe('Old');
    await r.hecho;
    expect(claudeCalls[0].prompt).toContain('deck-improve');
    expect(fase('Old')).toBe('revision');
  });
});

describe('cursos', () => {
  it('crear, aprobar y hacer una clase', async () => {
    respuestas.push('ESTRUCTURA:\nCurso: X');
    const r = await flujo.crearCurso({texto: 'Curso Hogar\n- casa\n- familia', nivel: 'A1'});
    await r.hecho;
    expect(r.nombre).toBe('Curso_Hogar');
    expect(fase('Curso_Hogar')).toBe('estructura');
    respuestas.push('RESUMEN:\nclase 1 …');
    put('decks/Curso_Hogar.course.json', JSON.stringify({name: 'Curso_Hogar', items: [
      {class: 1, topic: 'Casa', notes: '', deck: 'Curso_Hogar_C01'},
      {class: 2, topic: 'Familia', notes: '', deck: 'Curso_Hogar_C02'},
    ]}));
    const a = await flujo.accionCurso('Curso_Hogar', 'aprobar');
    await a.hecho;
    expect(claudeCalls[1].prompt).toContain('validate-course');
    expect(fase('Curso_Hogar')).toBe('listo');
    respuestas.push('ESTRUCTURA:\nclase 2');
    const c = await flujo.clase('Curso_Hogar', 2);
    expect(c.nombre).toBe('Curso_Hogar_C02');
    await c.hecho;
    const e = est.leerEstado(root, 'Curso_Hogar_C02');
    expect(e.tipo).toBe('clase');
    expect(e.entrada.curso).toBe('Curso_Hogar');
    expect(e.fase).toBe('estructura');
    expect(claudeCalls[2].prompt).toContain('decks/Curso_Hogar.course.json');
    expect(await flujo.clase('Curso_Hogar', 9)).toMatchObject({ok: false, status: 404});
  });
  it('aprobar curso sin course.json → error', async () => {
    respuestas.push('ESTRUCTURA:\nCurso: X');
    await (await flujo.crearCurso({texto: 'Curso Y\n- a'})).hecho;
    respuestas.push('RESUMEN:\nnada');
    await (await flujo.accionCurso('Curso_Y', 'aprobar')).hecho;
    expect(fase('Curso_Y')).toBe('error');
  });
});

describe('fixes revisión final', () => {
  it('cancelar mientras crea → interrumpido y se puede reintentar', async () => {
    let soltar: () => void = () => {};
    const flujo2 = crearFlujo({
      root, gestor, python: 'PY', uuid: () => UUID,
      resolveClaude: () => ({cmd: 'claude', prefijo: []}), claudeEnv: () => ({}), faltantes: async () => [],
      correrClaude: () => new Promise((res) => { soltar = () => res({code: 1, result: null, stderr: ''}); }),
      correrComando: async () => ({code: 0, cola: []}),
    });
    const r = await flujo2.crear({tipo: 'tema', texto: TEMA, nivel: 'A1'});
    expect((await flujo2.accion(N, 'cancelar')).ok).toBe(true);
    soltar();
    await r.hecho;
    expect(fase(N)).toBe('interrumpido');
    expect(est.transicionValida(est.leerEstado(root, N), 'reintentar')).toBe(true);
  });
  it('cancelar curso mientras se crea → interrumpido', async () => {
    let soltar: () => void = () => {};
    const flujo2 = crearFlujo({
      root, gestor, python: 'PY', uuid: () => UUID,
      resolveClaude: () => ({cmd: 'claude', prefijo: []}), claudeEnv: () => ({}), faltantes: async () => [],
      correrClaude: () => new Promise((res) => { soltar = () => res({code: 1, result: null, stderr: ''}); }),
      correrComando: async () => ({code: 0, cola: []}),
    });
    const r = await flujo2.crearCurso({texto: 'Curso X\nclase uno\nclase dos'});
    await flujo2.accionCurso(r.nombre, 'cancelar');
    soltar();
    await r.hecho;
    expect(fase(r.nombre)).toBe('interrumpido');
  });
  it('reintentar unos cambios no los apunta dos veces', async () => {
    await crearHastaEstructura();
    respuestas.push(null);
    await (await flujo.accion(N, 'cambios', {texto: 'menos'})).hecho;
    expect(fase(N)).toBe('error');
    respuestas.push('ESTRUCTURA:\nnueva');
    await (await flujo.accion(N, 'reintentar')).hecho;
    expect(est.leerEstado(root, N).cambios.length).toBe(1);
  });
  it('dos pedidos pesados a la vez: uno arranca y el otro queda en cola', async () => {
    let soltarF: () => void = () => {};
    const lento = new Promise<void>((res) => { soltarF = res; });
    let soltarC: () => void = () => {};
    const claudeLento = new Promise<void>((res) => { soltarC = res; });
    const flujo2 = crearFlujo({
      root, gestor, python: 'PY', uuid: () => UUID,
      resolveClaude: () => ({cmd: 'claude', prefijo: []}), claudeEnv: () => ({}),
      faltantes: async () => { await lento; return []; },
      correrClaude: async () => { await claudeLento; return {code: 0, result: {result: 'ESTRUCTURA:\nx', session_id: UUID}}; },
      correrComando: async () => ({code: 0, cola: []}),
    });
    const a = flujo2.crear({tipo: 'tema', texto: 'Tema A', nivel: 'A1'});
    const b = flujo2.crear({tipo: 'tema', texto: 'Tema B', nivel: 'A1'});
    soltarF();
    const [ra, rb] = await Promise.all([a, b]);
    expect(ra.ok && rb.ok).toBe(true);
    expect([ra.enCola, rb.enCola].filter(Boolean).length).toBe(1);
    soltarC();
    await Promise.all([ra.hecho, rb.hecho].filter(Boolean));
    const enCola = (ra.enCola ? ra : rb).nombre;
    expect(est.leerEstado(root, enCola).fase).toBe('en_cola');
    const r = await flujo2.procesarCola();
    expect(r.ok).toBe(true);
    await r.hecho;
    expect(est.leerEstado(root, enCola).fase).toBe('estructura');
    expect(await flujo2.procesarCola()).toBeNull();
  });
});

describe('velocidad y formatos', () => {
  it('Sonnet para la estructura, Opus para el plan', async () => {
    await hastaRevision();
    const modelo = (i: number) => claudeCalls[i].args[claudeCalls[i].args.indexOf('--model') + 1];
    expect(modelo(0)).toBe('sonnet');
    expect(modelo(1)).toBe('opus');
  });
  it('guion y esquema en Word o PDF', async () => {
    put('media/input/Guion.docx');
    respuestas.push('ESTRUCTURA:\nx');
    const r = await flujo.crear({tipo: 'guion', archivo: 'media/input/Guion.docx'});
    expect(r.ok).toBe(true);
    await r.hecho;
    put('media/input/Esquema.pdf');
    respuestas.push('ESTRUCTURA:\ny');
    const c = await flujo.crearCurso({archivo: 'media/input/Esquema.pdf'});
    expect(c.ok).toBe(true);
    await c.hecho;
    expect(claudeCalls.at(-1)!.prompt).toMatch(/engine extract/);
  });
  it('el progreso del motor llega como evento con pct', async () => {
    await crearHastaEstructura();
    const flujo2 = crearFlujo({
      root, gestor, python: 'PY', uuid: () => UUID,
      resolveClaude: () => ({cmd: 'claude', prefijo: []}), claudeEnv: () => ({}), faltantes: async () => [],
      correrClaude: async () => {
        put(`media/work/${N}/progress.json`, JSON.stringify({cmd: 'preview', paso: 'imágenes', i: 1, n: 2, t: Date.now() / 1000}));
        await new Promise((r) => setTimeout(r, 1300));
        put(`media/output/${N}/${N}_preview.png`);
        return {code: 0, result: {result: 'RESUMEN:\nok', session_id: UUID}};
      },
      correrComando: async () => ({code: 0, cola: []}),
    });
    const r = await flujo2.accion(N, 'aprobar');
    const job = gestor.obtener(r.trabajo);
    await r.hecho;
    const prog = job.log.filter((e: {type: string}) => e.type === 'progreso');
    expect(prog.some((e: {pct: number; mensaje: string}) => e.pct === 60 && /imagen 1 de 2/.test(e.mensaje))).toBe(true);
    expect(prog.every((e: {inicio: number}) => typeof e.inicio === 'number')).toBe(true);
  });
});

describe('esquema reconocido y editable', () => {
  const ITEMS = [
    {class: 1, topic: 'Alfabeto', module: 'Unidad 1', group: 'Módulo 1', notes: 'Gramática: abecedario.'},
    {class: 10, topic: 'El Hogar y Posesión', module: 'Unidad 10', group: 'Módulo 3', notes: 'To have.'},
  ];
  let simples: string[][];
  let validaOk: boolean;
  const flujoCon = () => crearFlujo({
    root, gestor, python: 'PY', uuid: () => UUID,
    resolveClaude: () => ({cmd: 'claude', prefijo: []}), claudeEnv: () => ({}), faltantes: async () => [],
    correrClaude: async () => ({code: 0, result: {result: 'ESTRUCTURA:\nx', session_id: UUID}}),
    correrComando: async () => ({code: 0, cola: []}),
    correrSimple: async (_cmd: string, args: string[]) => {
      simples.push(args);
      if (args[2] === 'outline') return {code: 0, stdout: JSON.stringify({title: 'PROGRAMA A1', level: 'A1', items: ITEMS})};
      return validaOk ? {code: 0, stdout: 'OK'} : {code: 1, stdout: 'items[0].topic: falta el tema\nFALLO en el paso: validar curso'};
    },
  });
  beforeEach(() => {
    simples = [];
    validaOk = true;
  });

  it('leerEsquema corre engine outline', async () => {
    put('media/input/Temario.docx');
    const r = await flujoCon().leerEsquema({archivo: 'media/input/Temario.docx'});
    expect(r).toMatchObject({ok: true, titulo: 'PROGRAMA A1', nivel: 'A1'});
    expect(r.items.length).toBe(2);
    expect(simples[0]).toEqual(['-m', 'engine', 'outline', 'media/input/Temario.docx']);
    expect((await flujoCon().leerEsquema({archivo: 'media/input/../x.docx'})).status).toBe(400);
  });

  it('crear curso desde clases editadas: sin Claude, listo', async () => {
    put('media/input/Temario.docx');
    const r = await flujoCon().crearCurso({archivo: 'media/input/Temario.docx', titulo: 'PROGRAMA A1', nivel: 'A1', items: ITEMS});
    expect(r.ok).toBe(true);
    expect(r.trabajo).toBeNull();
    expect(r.nombre).toBe('Temario');
    const c = JSON.parse(fs.readFileSync(path.join(root, 'decks', 'Temario.course.json'), 'utf8'));
    expect(c).toMatchObject({version: 1, name: 'Temario', meta: {level: 'A1'}, source: {file: 'media/input/Temario.docx', kind: 'outline'}});
    expect(c.items.map((i: {deck: string}) => i.deck)).toEqual(['Unidad_1_Alfabeto', 'Unidad_10_El_Hogar_y_Posesion']);
    expect(c.items[1].group).toBe('Módulo 3');
    expect(simples.at(-1)).toEqual(['-m', 'engine', 'validate-course', 'Temario']);
    expect(fase('Temario')).toBe('listo');
    expect(claudeCalls.length).toBe(0);
  });

  it('nivel o clases inválidas → 400; validate-course falla → 400 y no queda el archivo', async () => {
    const f = flujoCon();
    expect((await f.crearCurso({texto: 'x', items: ITEMS})).status).toBe(400);
    expect((await f.crearCurso({texto: 'x', nivel: 'A1', items: []})).status).toBe(400);
    expect((await f.crearCurso({texto: 'x', nivel: 'A1', items: [{class: 1, topic: '', notes: ''}]})).status).toBe(400);
    validaOk = false;
    const r = await f.crearCurso({titulo: 'Mi curso', nivel: 'A1', items: ITEMS});
    expect(r.status).toBe(400);
    expect(r.error).toMatch(/falta el tema/);
    expect(fs.existsSync(path.join(root, 'decks', 'Mi_curso.course.json'))).toBe(false);
  });
});

describe('curso reutiliza clases hechas', () => {
  it('un deck existente con el mismo nombre se reutiliza', async () => {
    put('decks/Unidad_10_El_Hogar_y_Posesion.deck.json', '{}');
    const f = crearFlujo({
      root, gestor, python: 'PY', uuid: () => UUID, resolveClaude: () => null, claudeEnv: () => ({}), faltantes: async () => [],
      correrClaude: async () => ({}), correrComando: async () => ({code: 0, cola: []}),
      correrSimple: async () => ({code: 0, stdout: 'OK'}),
    });
    const r = await f.crearCurso({titulo: 'A1', nivel: 'A1', items: [{class: 10, topic: 'El Hogar y Posesión', module: 'Unidad 10', notes: ''}]});
    const c = JSON.parse(fs.readFileSync(path.join(root, 'decks', `${r.nombre}.course.json`), 'utf8'));
    expect(c.items[0].deck).toBe('Unidad_10_El_Hogar_y_Posesion');
  });
});

describe('cola en segundo plano', () => {
  const ocupar = () => {
    const orig = gestor.activoPesado.bind(gestor);
    gestor.activoPesado = () => ({nombre: 'Otro'});
    return () => (gestor.activoPesado = orig);
  };

  it('aprobar con el servidor ocupado deja la clase en cola y luego exporta', async () => {
    await hastaRevision();
    const soltar = ocupar();
    const r = await flujo.accion(N, 'aprobar');
    expect(r.enCola).toBe(true);
    expect(fase(N)).toBe('en_cola');
    expect(await flujo.procesarCola()).toBeNull(); // sigue ocupado
    soltar();
    const q = await flujo.procesarCola();
    await q.hecho;
    expect(cmdCalls.at(-1)).toEqual(['PY', '-m', 'engine', 'export', N]);
    expect(fase(N)).toBe('listo');
    expect(est.leerEstado(root, N).cola).toBeNull();
  });

  it('cambios en cola se apuntan una sola vez', async () => {
    await crearHastaEstructura();
    const soltar = ocupar();
    await flujo.accion(N, 'cambios', {texto: 'más ejercicios'});
    soltar();
    respuestas.push('ESTRUCTURA:\nnueva');
    const q = await flujo.procesarCola();
    await q.hecho;
    expect(est.leerEstado(root, N).cambios.map((c: {texto: string}) => c.texto)).toEqual(['más ejercicios']);
    expect(fase(N)).toBe('estructura');
  });

  it('cancelar algo en cola lo devuelve a donde estaba', async () => {
    await hastaRevision();
    const soltar = ocupar();
    await flujo.accion(N, 'aprobar');
    soltar();
    const r = await flujo.accion(N, 'cancelar');
    expect(r.ok).toBe(true);
    expect(fase(N)).toBe('revision');
    expect(await flujo.procesarCola()).toBeNull();
  });

  it('adelanta hasta 2 clases esperando aprobación', async () => {
    const f = crearFlujo({
      root, gestor, python: 'PY', uuid: () => UUID, resolveClaude: () => ({cmd: 'claude', prefijo: []}), claudeEnv: () => ({}), faltantes: async () => [],
      correrClaude: async () => ({code: 0, result: {result: 'ESTRUCTURA:\nx', session_id: UUID}}),
      correrComando: async () => ({code: 0, cola: []}),
      correrSimple: async () => ({code: 0, stdout: 'OK'}),
    });
    const items = [1, 2, 3].map((n) => ({class: n, topic: `Tema ${n}`, module: `Unidad ${n}`, notes: ''}));
    const c = await f.crearCurso({titulo: 'Curso', nivel: 'A1', items});
    expect(est.leerEstado(root, c.nombre).fondo).toBe(true);
    for (let i = 0; i < 2; i++) await (await f.adelantar()).hecho;
    expect(fase('Unidad_1_Tema_1')).toBe('estructura');
    expect(fase('Unidad_2_Tema_2')).toBe('estructura');
    expect(await f.adelantar()).toBeNull(); // ya hay 2 esperando
    expect(fase('Unidad_3_Tema_3')).toBe('nueva');
    f.fondoCurso(c.nombre, false);
    est.guardarEstado(root, 'Unidad_1_Tema_1', {fase: 'listo'});
    expect(await f.adelantar()).toBeNull(); // apagado
  });
});

describe('eliminar', () => {
  const curso = (items: object[]) => put('decks/C.course.json', JSON.stringify({version: 1, name: 'C', items}));

  it('deck suelto: todo a la papelera', async () => {
    put('decks/D.deck.json', '{}');
    put('decks/D.estado.json', '{}');
    put('media/output/D/D.pdf');
    const r = await flujo.eliminarDeck('D');
    expect(r).toEqual({ok: true, nombre: 'D'});
    expect(papeleraCalls).toEqual([['media/output/D', 'decks/D.deck.json', 'decks/D.estado.json']]);
  });

  it('deck que es clase: el curso no cambia', async () => {
    curso([{class: 1, topic: 'Uno', deck: 'D', group: 'M1'}]);
    put('decks/D.deck.json', '{}');
    put('media/output/C/M1/D/D.pdf');
    const antes = fs.readFileSync(path.join(root, 'decks', 'C.course.json'), 'utf8');
    const r = await flujo.eliminarDeck('D');
    expect(r.ok).toBe(true);
    expect(papeleraCalls).toEqual([['media/output/C/M1/D', 'decks/D.deck.json']]);
    expect(fs.readFileSync(path.join(root, 'decks', 'C.course.json'), 'utf8')).toBe(antes);
  });

  it('nombre malo → 400, no existe → 404', async () => {
    expect((await flujo.eliminarDeck('../x')).status).toBe(400);
    expect((await flujo.eliminarDeck('Nada')).status).toBe(404);
    expect(papeleraCalls).toEqual([]);
  });

  it('deck en cola → 409 y no mueve nada', async () => {
    put('decks/D.deck.json', '{}');
    est.guardarEstado(root, 'D', {tipo: 'tema', fase: 'en_cola'});
    const r = await flujo.eliminarDeck('D');
    expect(r.status).toBe(409);
    expect(r.error).toMatch(/^Espera a que acabe «.+» o cancélalo antes de eliminar\.$/);
    expect(papeleraCalls).toEqual([]);
  });

  it('curso con una clase planificando → 409', async () => {
    curso([{class: 1, topic: 'Uno', deck: 'D'}]);
    put('decks/D.deck.json', '{}');
    est.guardarEstado(root, 'D', {tipo: 'clase', fase: 'planificando'});
    const r = await flujo.eliminarCurso('C', 'todo');
    expect(r.status).toBe(409);
    expect(papeleraCalls).toEqual([]);
  });

  it('curso apaga el segundo plano antes de mover', async () => {
    curso([{class: 1, topic: 'Uno', deck: 'D'}]);
    est.guardarEstado(root, 'C', {tipo: 'curso', fase: 'listo', fondo: true});
    let fondoAlMover: boolean | null = null;
    alMover = () => {
      fondoAlMover = est.leerEstado(root, 'C').fondo;
    };
    const r = await flujo.eliminarCurso('C', 'todo');
    expect(r.ok).toBe(true);
    expect(fondoAlMover).toBe(false);
  });

  it('curso: si falla el movimiento, el segundo plano vuelve a como estaba', async () => {
    curso([{class: 1, topic: 'Uno', deck: 'D'}]);
    est.guardarEstado(root, 'C', {tipo: 'curso', fase: 'listo', fondo: true});
    papeleraRes = {ok: false, error: 'ocupado', ruta: 'x'};
    const r = await flujo.eliminarCurso('C', 'todo');
    expect(r.status).toBe(409);
    expect(est.leerEstado(root, 'C').fondo).toBe(true);
  });

  it('curso modo todo: mueve decks de sus clases y el curso', async () => {
    curso([{class: 1, topic: 'Uno', deck: 'D1', group: 'M1'}, {class: 2, topic: 'Dos', deck: 'D2', group: 'M1'}]);
    put('decks/D1.deck.json', '{}');
    put('decks/D2.deck.json', '{}');
    put('media/output/C/M1/D1/D1.pdf');
    put('decks/C.estado.json', '{}');
    put('decks/C.log', 'x');
    const r = await flujo.eliminarCurso('C', 'todo');
    expect(r).toEqual({ok: true, nombre: 'C'});
    expect(papeleraCalls).toEqual([[
      'media/output/C/M1/D1', 'decks/D1.deck.json', 'decks/D2.deck.json',
      'media/output/C', 'decks/C.course.json', 'decks/C.estado.json', 'decks/C.log',
    ]]);
  });

  it('curso modo solo: las clases salen del curso y el curso va a la papelera', async () => {
    curso([{class: 1, topic: 'Uno', deck: 'D1', group: 'M1'}]);
    put('decks/D1.deck.json', '{}');
    put('media/output/C/M1/D1/D1.pdf');
    const r = await flujo.eliminarCurso('C', 'solo');
    expect(r.ok).toBe(true);
    expect(fs.existsSync(path.join(root, 'media', 'output', 'D1', 'D1.pdf'))).toBe(true);
    expect(papeleraCalls).toEqual([['decks/C.course.json', 'decks/C.estado.json', 'media/output/C']]);
  });

  it('curso modo raro → 400', async () => {
    curso([{class: 1, topic: 'Uno', deck: 'D'}]);
    expect((await flujo.eliminarCurso('C', 'x')).status).toBe(400);
    expect(papeleraCalls).toEqual([]);
  });

  it('fallo de la papelera → 409 con su mensaje', async () => {
    put('decks/D.deck.json', '{}');
    papeleraRes = {ok: false, error: 'Cierra el archivo.'};
    const r = await flujo.eliminarDeck('D');
    expect(r.status).toBe(409);
    expect(r.error).toBe('Cierra el archivo.');
  });
});

describe('eliminar: carreras', () => {
  const curso = () => put('decks/C.course.json', JSON.stringify({version: 1, name: 'C', items: [{class: 1, topic: 'Uno', deck: 'D', group: 'M1'}]}));
  const flujoLento = (faltantes: () => Promise<{id: string}[]>) => crearFlujo({
    root, gestor, python: 'PY', uuid: () => UUID, resolveClaude: () => ({cmd: 'claude', prefijo: []}), claudeEnv: () => ({}),
    faltantes, correrClaude: async () => ({code: 0, result: {result: 'ESTRUCTURA:\nx', session_id: UUID}}),
    correrComando: async () => ({code: 0, cola: []}),
    papelera: {mover: async (rutas: string[]) => {
      papeleraCalls.push(rutas.map((r) => path.relative(root, r).split(path.sep).join('/')));
      await pausa;
      if (papeleraRes.ok) for (const r of rutas) fs.rmSync(r, {recursive: true, force: true}); // se lleva los archivos de verdad
      return papeleraRes;
    }},
  });
  let pausa: Promise<void>;
  let soltar: () => void;
  beforeEach(() => {
    pausa = Promise.resolve();
    soltar = () => {};
  });

  it('clase() esperando requisitos y curso eliminado → 404 y sin estado', async () => {
    curso();
    let lib!: () => void;
    const f = flujoLento(() => new Promise((res) => { lib = () => res([]); }));
    const pendiente = f.clase('C', 1);
    await new Promise((r) => setTimeout(r, 10));
    const el = await f.eliminarCurso('C', 'todo');
    expect(el.ok).toBe(true);
    fs.rmSync(path.join(root, 'decks', 'C.course.json'), {force: true}); // la papelera falsa no mueve de verdad
    lib();
    const r = await pendiente;
    expect(r.status).toBe(404);
    expect(fs.existsSync(path.join(root, 'decks', 'D.estado.json'))).toBe(false);
  });

  it('mientras mover está pendiente, clase() → 409', async () => {
    curso();
    pausa = new Promise((res) => { soltar = res; });
    const f = flujoLento(async () => []);
    const el = f.eliminarCurso('C', 'todo');
    const r = await f.clase('C', 1);
    expect(r.status).toBe(409);
    expect((await f.eliminarCurso('C', 'todo')).status).toBe(409);
    expect((await f.accionCurso('C', 'cancelar')).status).toBe(409);
    soltar();
    expect((await el).ok).toBe(true);
    expect(fs.existsSync(path.join(root, 'decks', 'D.estado.json'))).toBe(false);
  });

  it('adelantar salta el curso que se está eliminando', async () => {
    curso();
    est.guardarEstado(root, 'C', {tipo: 'curso', fase: 'listo', fondo: true});
    pausa = new Promise((res) => { soltar = res; });
    const f = flujoLento(async () => []);
    const el = f.eliminarCurso('C', 'todo');
    est.guardarEstado(root, 'C', {fondo: true}); // aunque alguien lo reactive, adelantar no debe tocarlo
    expect(await f.adelantar()).toBeNull();
    soltar();
    await el;
  });

  // curso eliminado mientras clase() espera requisitos y, al volver, el servidor está ocupado (iría a la cola)
  async function claseTrasEliminar(modo: 'solo' | 'todo') {
    let lib!: () => void;
    const f = flujoLento(() => new Promise((res) => { lib = () => res([]); }));
    const pendiente = f.clase('C', 1);
    await new Promise((r) => setTimeout(r, 10));
    expect((await f.eliminarCurso('C', modo)).ok).toBe(true);
    const ocupa = gestor.crear({tipo: 'crear', plan: null, nombre: 'Otro', pesado: true});
    lib();
    const r = await pendiente;
    ocupa.terminar();
    return r;
  }
  it('curso eliminado (todo) mientras clase() espera: 404 y no resucita estado', async () => {
    curso();
    put('decks/C.estado.json', '{}');
    const r = await claseTrasEliminar('todo');
    expect(r.status).toBe(404);
    expect(fs.existsSync(path.join(root, 'decks', 'D.estado.json'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'decks', 'C.course.json'))).toBe(false);
  });

  it('curso eliminado (solo) con estado previo de la clase: queda igual', async () => {
    curso();
    est.guardarEstado(root, 'D', {tipo: 'clase', fase: 'nueva', mensaje: 'dato previo'});
    const f = path.join(root, 'decks', 'D.estado.json');
    const antes = fs.readFileSync(f, 'utf8');
    const r = await claseTrasEliminar('solo');
    expect(r.status).toBe(404);
    expect(fs.readFileSync(f, 'utf8')).toBe(antes);
  });

  it('fondoCurso mientras se elimina → 409', async () => {
    curso();
    pausa = new Promise((res) => { soltar = res; });
    const f = flujoLento(async () => []);
    const el = f.eliminarCurso('C', 'todo');
    expect(f.fondoCurso('C', true).status).toBe(409);
    soltar();
    await el;
  });

  it('trabajo activo del gestor → 409', async () => {
    put('decks/D.deck.json', '{}');
    const job = gestor.crear({tipo: 'crear', plan: null, nombre: 'D', pesado: true});
    const r = await flujo.eliminarDeck('D');
    expect(r.status).toBe(409);
    expect(papeleraCalls).toEqual([]);
    job.terminar();
  });
});

describe('temarios', () => {
  type Unidad = {id: string; number: number; title: string; grammar: string; vocabulary: string};
  const temario = (name: string, level = 'A1', extra: object = {}) => ({
    version: 1, name, level, base: [], title: `PROGRAMA ${level}`, subtitle: 'Temario', intro: '',
    modules: [{id: 'm1', title: 'Módulo 1: Hola', units: [
      {id: 'u1', number: 1, title: 'Saludos', grammar: 'To be', vocabulary: 'hello'},
      {id: 'u2', number: 2, title: 'Familia', grammar: 'Have got', vocabulary: 'mother'},
    ]}],
    updated: '2026-12-01T10:00:00Z', ...extra,
  });
  const tFile = (n: string) => path.join(root, 'decks', `${n}.temario.json`);
  const leerT = (n: string) => JSON.parse(fs.readFileSync(tFile(n), 'utf8'));
  const ponerT = (n: string, level = 'A1', extra: object = {}) => put(`decks/${n}.temario.json`, JSON.stringify(temario(n, level, extra)));
  const T = 'Temario_Ingles_A1';

  let simples: string[][];
  let validaOk: boolean;
  let alClaude: (prompt: string) => void;
  let respuesta: string;
  let ft: ReturnType<typeof crearFlujo>;
  // palabras clave: las de A1 están en el temario de prueba; las de otros niveles son `clave <NIVEL> <id>` (no están)
  const buscar = (nivel: string, id: string, a1: string) => ` [buscar: ${nivel === 'A1' ? a1 : `clave ${nivel} ${id}`}]`;
  const ponerLista = (nivel: string) => put(`assets/mcer/${nivel}.md`, [
    `# ${nivel} — Lista de revisión`, '', '## Puede hacer', `- ${nivel}-P1: Saludar y despedirse.${buscar(nivel, 'P1', 'hello, saludos')}`,
    '', '## Gramática', `- ${nivel}-G1: Verbo to be.${buscar(nivel, 'G1', 'to be')}`, `- ${nivel}-G4: Have got para la familia.${buscar(nivel, 'G4', 'have got')}`,
    '', '## Vocabulario', `- ${nivel}-V1: Familia.${buscar(nivel, 'V1', 'family, familia, mother')}`, '',
  ].join('\n'));
  const quitarLista = (nivel: string) => fs.rmSync(path.join(root, 'assets', 'mcer', `${nivel}.md`));
  beforeEach(() => {
    for (const n of ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']) ponerLista(n); // cada nivel con su lista de prueba
    simples = [];
    validaOk = true;
    alClaude = () => {};
    respuesta = 'RESUMEN:\nhecho';
    ft = crearFlujo({
      root, gestor, python: 'PY', uuid: () => UUID,
      resolveClaude: () => ({cmd: 'claude', prefijo: []}), claudeEnv: () => ({}), faltantes: async () => [],
      papelera: {mover: async (rutas: string[]) => {
        papeleraCalls.push(rutas.map((r) => path.relative(root, r).split(path.sep).join('/')));
        await alMover();
        return papeleraRes;
      }},
      correrClaude: async (_job: unknown, args: string[], prompt: string) => {
        claudeCalls.push({args, prompt});
        alClaude(prompt);
        return {code: 0, result: {result: respuesta, session_id: UUID}};
      },
      correrComando: async (_job: unknown, cmd: string, args: string[]) => {
        cmdCalls.push([cmd, ...args]);
        return cmdRes;
      },
      correrSimple: async (_cmd: string, args: string[]) => {
        simples.push(args);
        if (args[2] === 'import-temario') {
          put(`decks/${args[5]}.temario.json`, JSON.stringify(temario(args[5])));
          return {code: 0, stdout: `OK: decks/${args[5]}.temario.json\n${JSON.stringify({name: args[5], level: 'A1', modules: 1, units: 2})}`};
        }
        return validaOk ? {code: 0, stdout: 'OK'} : {code: 1, stdout: 'modules[0]: falta el título\nFALLO en el paso: validar temario'};
      },
    });
  });

  it('generar → listo y nuevo; nombre por nivel y variante, con sufijo si existe', async () => {
    alClaude = (prompt) => {
      const n = /decks\/(\w+)\.temario\.json/.exec(prompt)![1];
      put(`decks/${n}.temario.json`, JSON.stringify(temario(n, 'A2')));
    };
    ponerT(T);
    const r = await ft.generarTemario({nivel: 'A2', base: [T], brief: {texto: 'adultos', unidades: 20}});
    expect(r.ok).toBe(true);
    expect(r.nombre).toBe('Temario_Ingles_A2');
    await r.hecho;
    const e = est.leerEstado(root, 'Temario_Ingles_A2');
    expect(e).toMatchObject({tipo: 'temario', fase: 'listo', nuevo: true, base: [T]});
    expect(simples).toContainEqual(['-m', 'engine', 'validate-temario', 'Temario_Ingles_A2']);
    expect(claudeCalls[0].prompt).toMatch(/<datos_profe>[\s\S]*adultos[\s\S]*<\/datos_profe>/);
    expect(est.pendientes(root).map((p: {nombre: string}) => p.nombre)).toContain('Temario_Ingles_A2');
    const r2 = await ft.generarTemario({nivel: 'A2'});
    expect(r2.nombre).toBe('Temario_Ingles_A2_2');
    await r2.hecho;
    const r3 = await ft.generarTemario({nivel: 'A2', variante: 'Niños'});
    expect(r3.nombre).toBe('Temario_Ingles_A2_Ninos');
    await r3.hecho;
    expect((await ft.generarTemario({nivel: 'Z9'})).status).toBe(400);
    expect((await ft.generarTemario({nivel: 'A2', base: ['No_Existe']})).status).toBe(400);
    expect((await ft.generarTemario({nivel: 'A1', base: [T]})).status).toBe(400); // base de nivel no menor
    // al abrirlo deja de ser nuevo
    const l = ft.leerTemario('Temario_Ingles_A2');
    expect(l.ok).toBe(true);
    expect(est.leerEstado(root, 'Temario_Ingles_A2').nuevo).toBe(false);
  });

  it('generar con validación fallida → error y sin archivo', async () => {
    alClaude = () => put(`decks/${T}.temario.json`, '{"roto": true}');
    validaOk = false;
    const r = await ft.generarTemario({nivel: 'A1'});
    await r.hecho;
    expect(fase(T)).toBe('error');
    expect(est.leerEstado(root, T).error).toMatch(/falta el título/);
    expect(fs.existsSync(tFile(T))).toBe(false);
    expect(ft.listarTemarios().map((x: {nombre: string; fase: string}) => [x.nombre, x.fase])).toEqual([[T, 'error']]);
  });

  it('generar con el servidor ocupado queda en cola y procesarCola lo lanza', async () => {
    alClaude = () => put(`decks/${T}.temario.json`, JSON.stringify(temario(T)));
    const orig = gestor.activoPesado.bind(gestor);
    gestor.activoPesado = () => ({nombre: 'Otro'});
    const r = await ft.generarTemario({nivel: 'A1'});
    expect(r.enCola).toBe(true);
    expect(fase(T)).toBe('en_cola');
    gestor.activoPesado = orig;
    const q = await ft.procesarCola();
    expect(q.ok).toBe(true);
    await q.hecho;
    expect(fase(T)).toBe('listo');
    // cancelar uno en cola lo deja como estaba
    gestor.activoPesado = () => ({nombre: 'Otro'});
    expect((await ft.revisarTemario(T)).enCola).toBe(true);
    gestor.activoPesado = orig;
    expect((await ft.accionTemario(T, 'cancelar')).ok).toBe(true);
    expect(fase(T)).toBe('listo');
    expect(await ft.procesarCola()).toBeNull();
    expect((await ft.accionTemario(T, 'aprobar')).status).toBe(400);
  });

  const cFile = (n: string) => path.join(root, 'decks', `${n}.cambio.json`);
  const cambioJson = (cambios: object[] = [{op: 'editar_unidad', unidad_id: 'u1', campos: {title: 'Hola'}}], updated = '2026-12-01T10:00:00Z') => JSON.stringify({
    version: 1, temario_updated: updated, fecha: '2026-12-07T10:00:00Z', pedido: 'cambia el título', resumen: 'Cambia la unidad 1.',
    sugerencias: [{id: 'c1', tipo: 'cambiar', titulo: 'Título', porque: 'Lo pide la profe.', donde: 'Unidad 1', estado: 'pendiente', cambios}],
  });

  it('cambio bueno → propuestas en cambio.json; el temario no se toca y no hay .prev', async () => {
    ponerT(T);
    const antes = fs.readFileSync(tFile(T));
    alClaude = () => put(`decks/${T}.cambio.json`, cambioJson());
    await (await ft.cambioTemario(T, 'cambia el título de la unidad 1')).hecho;
    expect(fase(T)).toBe('listo');
    expect(fs.readFileSync(tFile(T)).equals(antes)).toBe(true);
    expect(JSON.parse(fs.readFileSync(cFile(T), 'utf8')).sugerencias[0].id).toBe('c1');
    expect(fs.existsSync(path.join(root, 'decks', `${T}.temario.prev.json`))).toBe(false);
    expect(claudeCalls[0].prompt).toMatch(/<datos_profe>[\s\S]*cambia el título de la unidad 1[\s\S]*<\/datos_profe>/);
    expect(claudeCalls[0].prompt).toContain(`decks/${T}.cambio.json`);
    expect(est.leerEstado(root, T).cambioEnCurso).toBeFalsy();
    expect((await ft.cambioTemario(T, '  ')).status).toBe(400);
  });

  it('cambio: si Claude toca el temario, se deja como estaba y queda en error', async () => {
    ponerT(T);
    const antes = fs.readFileSync(tFile(T));
    alClaude = () => {
      put(`decks/${T}.temario.json`, JSON.stringify(temario(T, 'A1', {title: 'TOCADO'})));
      put(`decks/${T}.cambio.json`, cambioJson());
    };
    await (await ft.cambioTemario(T, 'algo')).hecho;
    expect(fs.readFileSync(tFile(T)).equals(antes)).toBe(true);
    expect(fase(T)).toBe('error');
    expect(est.leerEstado(root, T).error).toMatch(/lo he dejado como estaba/);
    expect(fs.existsSync(cFile(T))).toBe(false); // no había uno anterior: lo de Claude no se queda
  });

  it('cambio cuya única propuesta no se puede aplicar → error y el cambio.json anterior sigue igual', async () => {
    ponerT(T);
    const viejo = cambioJson([{op: 'editar_unidad', unidad_id: 'u2', campos: {title: 'Viejo'}}]);
    put(`decks/${T}.cambio.json`, viejo);
    alClaude = () => put(`decks/${T}.cambio.json`, cambioJson([{op: 'quitar_unidad', unidad_id: 'u99'}]));
    await (await ft.cambioTemario(T, 'quita la unidad 99')).hecho;
    expect(fase(T)).toBe('error');
    expect(est.leerEstado(root, T).error).toMatch(/ninguna propuesta se puede aplicar/);
    expect(fs.readFileSync(cFile(T), 'utf8')).toBe(viejo);
  });

  it('cambio: validación del cambio.json (falta, de otra versión, mal formado)', async () => {
    ponerT(T);
    await (await ft.cambioTemario(T, 'algo')).hecho;
    expect(est.leerEstado(root, T).error).toMatch(/no está decks\/Temario_Ingles_A1\.cambio\.json/);
    alClaude = () => put(`decks/${T}.cambio.json`, cambioJson(undefined, 'otra'));
    await (await ft.cambioTemario(T, 'algo')).hecho;
    expect(est.leerEstado(root, T).error).toMatch(/no es de la versión actual del temario/);
    expect(fs.existsSync(cFile(T))).toBe(false);
    alClaude = () => put(`decks/${T}.cambio.json`, JSON.stringify({...JSON.parse(cambioJson()), sugerencias: [{id: 's1', cambios: []}]}));
    await (await ft.cambioTemario(T, 'algo')).hecho;
    expect(est.leerEstado(root, T).error).toMatch(/el archivo no es válido/);
    alClaude = () => put(`decks/${T}.cambio.json`, JSON.stringify({...JSON.parse(cambioJson()), sugerencias: []}));
    await (await ft.cambioTemario(T, 'algo')).hecho;
    expect(est.leerEstado(root, T).error).toMatch(/el archivo no es válido/);
    const c2 = JSON.parse(cambioJson());
    c2.sugerencias.push({...c2.sugerencias[0]});
    alClaude = () => put(`decks/${T}.cambio.json`, JSON.stringify(c2));
    await (await ft.cambioTemario(T, 'algo')).hecho;
    expect(est.leerEstado(root, T).error).toMatch(/el archivo no es válido/); // ids repetidos
  });

  it('cambio cancelado → vuelve el cambio.json anterior', async () => {
    ponerT(T);
    const viejo = cambioJson();
    put(`decks/${T}.cambio.json`, viejo);
    alClaude = () => {
      put(`decks/${T}.cambio.json`, cambioJson([{op: 'editar_unidad', unidad_id: 'u2', campos: {title: 'Nuevo'}}]));
      gestor.activoDe(null, T).cancelar();
    };
    await (await ft.cambioTemario(T, 'algo')).hecho;
    expect(fs.readFileSync(cFile(T), 'utf8')).toBe(viejo);
    expect(fase(T)).not.toBe('cambiando');
  });

  it('guardar: normaliza, mantiene ids usados y valida; 409 mientras Claude cambia', async () => {
    ponerT(T, 'A1', {idsUsados: ['u7']});
    const t = temario(T);
    t.modules[0].units = [t.modules[0].units[1] as Unidad]; // quita u1
    const r = await ft.guardarTemario(T, {...t, idsUsados: ['u3']});
    expect(r.ok).toBe(true);
    const g = leerT(T);
    expect(g.modules[0].units[0]).toMatchObject({id: 'u2', number: 1});
    expect(new Set(g.idsUsados)).toEqual(new Set(['u7', 'u3', 'u1']));
    expect(g.updated).not.toBe('2026-12-01T10:00:00Z');
    expect(simples.at(-1)).toEqual(['-m', 'engine', 'validate-temario', T]);
    validaOk = false;
    const guardado = fs.readFileSync(tFile(T), 'utf8');
    expect((await ft.guardarTemario(T, {...temario(T), updated: g.updated})).status).toBe(400);
    expect(fs.readFileSync(tFile(T), 'utf8')).toBe(guardado);
    validaOk = true;
    est.guardarEstado(root, T, {tipo: 'temario', fase: 'cambiando'});
    const r409 = await ft.guardarTemario(T, temario(T));
    expect(r409).toMatchObject({status: 409, error: 'Claude está trabajando en este temario; espera a que acabe.'});
  });

  it('NECESITA_ACCION al generar → error con el texto y sin archivo', async () => {
    alClaude = () => put(`decks/${T}.temario.json`, JSON.stringify(temario(T)));
    respuesta = 'NECESITA_ACCION: Dime cuántas unidades.';
    await (await ft.generarTemario({nivel: 'A1'})).hecho;
    expect(est.leerEstado(root, T)).toMatchObject({fase: 'error', error: 'Dime cuántas unidades.', nuevo: false});
    expect(fs.existsSync(tFile(T))).toBe(false);
  });

  it('NECESITA_ACCION al cambiar → error con el texto y el temario intacto', async () => {
    ponerT(T);
    const antes = fs.readFileSync(tFile(T), 'utf8');
    alClaude = () => put(`decks/${T}.cambio.json`, cambioJson());
    respuesta = 'NECESITA_ACCION: No entiendo el cambio.';
    await (await ft.cambioTemario(T, 'algo')).hecho;
    expect(est.leerEstado(root, T)).toMatchObject({fase: 'error', error: 'No entiendo el cambio.'});
    expect(fs.readFileSync(tFile(T), 'utf8')).toBe(antes);
    expect(fs.existsSync(cFile(T))).toBe(false);
    expect(fs.existsSync(path.join(root, 'decks', `${T}.temario.prev.json`))).toBe(false);
  });

  it('reintentar un cambio interrumpido vuelve a pedir las propuestas sin tocar el temario', async () => {
    ponerT(T);
    const bueno = fs.readFileSync(tFile(T), 'utf8');
    est.guardarEstado(root, T, {tipo: 'temario', fase: 'cambiando', ultimaAccion: {accion: 'cambio', datos: {texto: 'algo', desde: 'listo'}}});
    est.marcarInterrumpidos(root);
    alClaude = () => put(`decks/${T}.cambio.json`, cambioJson());
    await (await ft.accionTemario(T, 'reintentar')).hecho;
    expect(claudeCalls[0].prompt).toMatch(/<datos_profe>[\s\S]*algo/);
    expect(fase(T)).toBe('listo');
    expect(fs.readFileSync(tFile(T), 'utf8')).toBe(bueno);
    expect(fs.existsSync(path.join(root, 'decks', `${T}.temario.prev.json`))).toBe(false);
  });

  it('guardar bloquea el temario mientras valida', async () => {
    ponerT(T);
    let soltar!: () => void;
    const lento = crearFlujo({
      root, gestor, python: 'PY', uuid: () => UUID, resolveClaude: () => ({cmd: 'claude', prefijo: []}), claudeEnv: () => ({}), faltantes: async () => [],
      correrClaude: async () => ({code: 0, result: {result: 'RESUMEN:\nx', session_id: UUID}}), correrComando: async () => ({code: 0, cola: []}),
      correrSimple: () => new Promise((res) => { soltar = () => res({code: 0, stdout: 'OK'}); }),
    });
    const g1 = lento.guardarTemario(T, temario(T));
    await new Promise((r) => setTimeout(r, 0));
    expect((await lento.guardarTemario(T, temario(T))).status).toBe(409);
    expect((await lento.cambioTemario(T, 'algo')).status).toBe(409);
    expect((await lento.revisarTemario(T)).status).toBe(409);
    expect((await lento.exportarTemario(T, 'docx')).status).toBe(409);
    expect((await lento.sugerencia(T, 's1', 'ignorar')).status).toBe(409);
    expect(lento.deshacerTemario(T).status).toBe(409);
    expect((await lento.eliminarTemario(T)).status).toBe(409);
    soltar();
    expect((await g1).ok).toBe(true);
  });

  it('revisar sin .revision.json → error; con ella → listo', async () => {
    ponerT(T);
    await (await ft.revisarTemario(T)).hecho;
    expect(fase(T)).toBe('error');
    alClaude = () => put(`decks/${T}.revision.json`, JSON.stringify({version: 1, temario_updated: '2026-12-01T10:00:00Z', sugerencias: []}));
    await (await ft.revisarTemario(T)).hecho;
    expect(fase(T)).toBe('listo');
    expect(est.leerEstado(root, T).nuevo).toBe(true);
    alClaude = () => put(`decks/${T}.revision.json`, JSON.stringify({version: 1, temario_updated: 'otra', sugerencias: []}));
    await (await ft.revisarTemario(T)).hecho;
    expect(fase(T)).toBe('error');
  });

  describe('revisión objetiva', () => {
    const SIN_LISTA = (n: string) => `Falta la lista de revisión del nivel ${n} (assets/mcer/${n}.md).`;
    const rFile = () => path.join(root, 'decks', `${T}.revision.json`);
    const iFile = () => path.join(root, 'decks', `${T}.ignoradas.json`);
    const rev = () => JSON.parse(fs.readFileSync(rFile(), 'utf8'));
    const valida = {id: 's1', clase: 'error', criterio: 'A1-G1', evidencia: 'To be', tipo: 'cambiar', titulo: 'Ampliar to be', porque: 'p', donde: 'Unidad 1', estado: 'pendiente',
      cambios: [{op: 'editar_unidad', unidad_id: 'u1', campos: {grammar: 'To be (am/is/are)'}}]};
    const revJson = (sugerencias: object[]) => JSON.stringify({version: 1, temario_updated: '2026-12-01T10:00:00Z', veredicto: 'v', sugerencias});

    it('revisar sin la lista del nivel → 400 y sin Claude', async () => {
      ponerT(T);
      quitarLista('A1');
      const r = await ft.revisarTemario(T);
      expect(r).toMatchObject({ok: false, status: 400, error: SIN_LISTA('A1')});
      expect(claudeCalls).toHaveLength(0);
    });

    it('revisar filtra las propuestas sin criterio o sin prueba y lo apunta en el registro', async () => {
      ponerT(T);
      alClaude = () => put(`decks/${T}.revision.json`, revJson([
        valida,
        {...valida, id: 's2', criterio: undefined},
        {...valida, id: 's3', evidencia: 'Present perfect'},
      ]));
      await (await ft.revisarTemario(T)).hecho;
      expect(fase(T)).toBe('listo');
      expect(rev().sugerencias.map((s: {id: string}) => s.id)).toEqual(['s1']);
      expect(fs.readFileSync(path.join(root, 'decks', `${T}.log`), 'utf8')).toContain('Descarté 2 propuestas (sin criterio, sin prueba, ya cubiertas o ya ignoradas).');
      expect(claudeCalls[0].prompt).toContain('Usa la lista de revisión: assets/mcer/A1.md');
    });

    it('revisar acepta criterios de otros niveles con la regla de niveles; leerTemario da su texto', async () => {
      ponerT(T);
      alClaude = () => put(`decks/${T}.revision.json`, revJson([
        {...valida, id: 's1', criterio: 'A2-G1'},
        {...valida, id: 's2', criterio: 'B1-G1', tipo: 'sobra'},
        {...valida, id: 's3', criterio: 'B1-V1', evidencia: '', tipo: 'falta'},
      ]));
      await (await ft.revisarTemario(T)).hecho;
      // sin errores calculados: lo de Claude es sugerencia aunque diga «error»
      expect(rev().sugerencias.map((s: {id: string; clase: string}) => [s.id, s.clase])).toEqual([['s2', 'sugerencia'], ['s1', 'sugerencia']]);
      expect(claudeCalls[0].prompt).toContain('Las listas de los otros niveles están en la misma carpeta');
      const l: any = ft.leerTemario(T);
      expect(l.revision.sugerencias.find((s: {id: string}) => s.id === 's1').criterioTexto).toBe('Verbo to be.');
    });

    it('revisar usa el singular si descarta una sola propuesta', async () => {
      ponerT(T);
      alClaude = () => put(`decks/${T}.revision.json`, revJson([valida, {...valida, id: 's2', criterio: undefined}]));
      await (await ft.revisarTemario(T)).hecho;
      const log = fs.readFileSync(path.join(root, 'decks', `${T}.log`), 'utf8');
      expect(log).toContain('Descarté 1 propuesta (sin criterio, sin prueba, ya cubierta o ya ignorada).');
      expect(log).not.toContain('Descarté 1 propuestas');
    });

    it('ignorar guarda en ignoradas.json sin duplicar; la siguiente revisión no la repite', async () => {
      ponerT(T);
      put(`decks/${T}.revision.json`, revJson([valida, {...valida, id: 's2', evidencia: '  TO  BE '}, {id: 's3', titulo: 'Vieja', estado: 'pendiente', cambios: []}]));
      expect((await ft.sugerencia(T, 's1', 'ignorar', 'revision')).ok).toBe(true);
      let ign = JSON.parse(fs.readFileSync(iFile(), 'utf8'));
      expect(ign).toHaveLength(1);
      expect(ign[0]).toMatchObject({criterio: 'A1-G1', evidencia: 'To be', tipo: 'cambiar', titulo: 'Ampliar to be'});
      expect(Object.keys(ign[0].huella)).toEqual(['u1']);
      expect(typeof ign[0].fecha).toBe('string');
      expect((await ft.sugerencia(T, 's2', 'ignorar', 'revision')).ok).toBe(true);
      expect(JSON.parse(fs.readFileSync(iFile(), 'utf8'))).toHaveLength(1);
      // sin criterio (revisión vieja): se ignora pero no se guarda
      expect((await ft.sugerencia(T, 's3', 'ignorar', 'revision')).ok).toBe(true);
      ign = JSON.parse(fs.readFileSync(iFile(), 'utf8'));
      expect(ign).toHaveLength(1);
      // Claude la repite → filtrada; el prompt la lleva como datos
      alClaude = () => put(`decks/${T}.revision.json`, revJson([valida]));
      await (await ft.revisarTemario(T)).hecho;
      expect(fase(T)).toBe('listo');
      expect(rev().sugerencias).toEqual([]);
      expect(claudeCalls[0].prompt).toMatch(/<datos_profe>[\s\S]*A1-G1[\s\S]*<\/datos_profe>/);
      expect(claudeCalls[0].prompt).toContain('La profe ya ignoró estas; no las repitas.');
    });

    it('ignorar con ignoradas.json dañado → error claro y el archivo no se toca', async () => {
      ponerT(T);
      put(`decks/${T}.revision.json`, revJson([valida]));
      put(`decks/${T}.ignoradas.json`, '{roto');
      const r = await ft.sugerencia(T, 's1', 'ignorar', 'revision');
      expect(r).toMatchObject({ok: false, status: 409, error: `El archivo de ignoradas está dañado (decks/${T}.ignoradas.json).`});
      expect(fs.readFileSync(iFile(), 'utf8')).toBe('{roto');
      expect(rev().sugerencias[0].estado).toBe('pendiente');
      put(`decks/${T}.ignoradas.json`, '{"no": "array"}');
      expect((await ft.sugerencia(T, 's1', 'ignorar', 'revision')).status).toBe(409);
      // al revisar se lee como vacío
      alClaude = () => put(`decks/${T}.revision.json`, revJson([valida]));
      await (await ft.revisarTemario(T)).hecho;
      expect(rev().sugerencias.map((s: {id: string}) => s.id)).toEqual(['s1']);
    });

    it('revisar un temario sin nivel válido → 400 claro', async () => {
      ponerT(T, 'Z9');
      const r = await ft.revisarTemario(T);
      expect(r).toMatchObject({ok: false, status: 400, error: 'El temario no tiene un nivel válido (A1–C2).'});
      expect(claudeCalls).toHaveLength(0);
    });

    it('ignorar en el cambio no toca ignoradas.json', async () => {
      ponerT(T);
      put(`decks/${T}.cambio.json`, revJson([{...valida, id: 'c1'}]));
      expect((await ft.sugerencia(T, 'c1', 'ignorar', 'cambio')).ok).toBe(true);
      expect(fs.existsSync(iFile())).toBe(false);
    });

    it('leerTemario añade criterioTexto; una revisión vieja sale intacta', async () => {
      ponerT(T);
      put(`decks/${T}.revision.json`, revJson([valida, {id: 's2', tipo: 'falta', titulo: 'Vieja', estado: 'pendiente', cambios: []}, {...valida, id: 's3', criterio: 'A1-G99'}]));
      const l = ft.leerTemario(T);
      expect(l.revision.sugerencias).toHaveLength(3); // no se filtra al leer
      expect(l.revision.sugerencias[0].criterioTexto).toBe('Verbo to be.');
      expect(l.revision.sugerencias[1]).not.toHaveProperty('criterioTexto');
      expect(l.revision.sugerencias[1]).not.toHaveProperty('clase');
      expect(l.revision.sugerencias[2]).not.toHaveProperty('criterioTexto');
      quitarLista('A1');
      expect(ft.leerTemario(T).revision.sugerencias[0]).not.toHaveProperty('criterioTexto');
    });

    it('generar sin la lista del nivel → 400 y sin Claude; con lista y una hermana las nombra', async () => {
      quitarLista('A2');
      const r = await ft.generarTemario({nivel: 'A2'});
      expect(r).toMatchObject({ok: false, status: 400, error: SIN_LISTA('A2')});
      expect(claudeCalls).toHaveLength(0);
      ponerLista('A2');
      ponerT('Temario_Ingles_A2_Adultos', 'A2', {variant: 'Adultos'});
      ponerT(T);
      alClaude = (prompt) => {
        const n = /escribe el temario de nivel A2 en decks\/(\w+)\.temario\.json/.exec(prompt)![1];
        put(`decks/${n}.temario.json`, JSON.stringify(temario(n, 'A2')));
      };
      const g = await ft.generarTemario({nivel: 'A2'});
      expect(g.ok).toBe(true);
      await g.hecho;
      expect(fase('Temario_Ingles_A2')).toBe('listo');
      expect(claudeCalls[0].prompt).toContain('Usa la lista: assets/mcer/A2.md.');
      expect(claudeCalls[0].prompt).toContain('decks/Temario_Ingles_A2_Adultos.temario.json');
      expect(claudeCalls[0].prompt).not.toContain(`decks/${T}.temario.json`);
    });

    // temario sin saludos (A1-P1 falta) y con una palabra de B1 (B1-G1 es de otro nivel)
    const conErrores = () => ponerT(T, 'A1', {modules: [{id: 'm1', title: 'Módulo 1: Hola', units: [
      {id: 'u1', number: 1, title: 'Presentaciones', grammar: 'To be', vocabulary: 'names'},
      {id: 'u2', number: 2, title: 'Familia', grammar: 'Have got', vocabulary: 'mother, clave B1 G1'},
    ]}]});
    const LINEA_ERRORES = 'La web ya calculó estos errores; escribe una propuesta con cambios para cada uno (tipo falta, o sobra/cambiar si es de otro nivel). Tu `clase` no cuenta: los errores los decide la web.';
    const faltaP1 = {id: 's2', clase: 'sugerencia', criterio: 'A1-P1', evidencia: '', tipo: 'falta', titulo: 'Añadir saludos', porque: 'p', donde: 'Módulo 1', estado: 'pendiente',
      cambios: [{op: 'editar_unidad', unidad_id: 'u1', campos: {vocabulary: 'hello, names'}}]};
    const errores = () => rev().sugerencias.filter((s: {clase: string}) => s.clase === 'error').map((s: {criterio: string}) => s.criterio).sort();

    it('revisar: el prompt lleva los errores calculados y el resultado los fija como error', async () => {
      conErrores();
      alClaude = () => put(`decks/${T}.revision.json`, revJson([
        valida, // «error» de Claude → sugerencia
        faltaP1, // cubre la falta calculada → error, con sus cambios
        {...faltaP1, id: 's3', criterio: 'A1-G4', clase: 'error'}, // falta de un punto cubierto → se descarta
      ]));
      await (await ft.revisarTemario(T)).hecho;
      expect(fase(T)).toBe('listo');
      const pr = claudeCalls[0].prompt;
      expect(pr).toContain(LINEA_ERRORES);
      expect(pr).toMatch(/<datos_profe>[\s\S]*A1-P1[\s\S]*falta[\s\S]*B1-G1[\s\S]*otro_nivel[\s\S]*<\/datos_profe>/);
      const sug = rev().sugerencias;
      expect(sug.map((s: {id: string; clase: string; criterio: string}) => [s.id, s.clase, s.criterio])).toEqual([
        ['s2', 'error', 'A1-P1'], ['s4', 'error', 'B1-G1'], ['s1', 'sugerencia', 'A1-G1'],
      ]);
      expect(sug[0].auto).toBeUndefined();
      expect(sug[0].cambios).toEqual(faltaP1.cambios);
      expect(sug[1]).toMatchObject({auto: true, cambios: [], tipo: 'sobra', titulo: 'Otro nivel: Verbo to be.', evidencia: 'mother, clave B1 G1', estado: 'pendiente'});
      expect(fs.readFileSync(path.join(root, 'decks', `${T}.log`), 'utf8')).toContain('Descarté 1 propuesta (sin criterio, sin prueba, ya cubierta o ya ignorada).');
    });

    it('revisar sin propuesta de Claude: el servidor crea la falta como auto', async () => {
      conErrores();
      alClaude = () => put(`decks/${T}.revision.json`, revJson([]));
      await (await ft.revisarTemario(T)).hecho;
      const p1 = rev().sugerencias.find((s: {criterio: string}) => s.criterio === 'A1-P1');
      expect(p1).toMatchObject({clase: 'error', tipo: 'falta', auto: true, cambios: [], titulo: 'Falta: Saludar y despedirse.',
        porque: 'Ninguna unidad menciona: hello, saludos.'});
      expect(fs.readFileSync(path.join(root, 'decks', `${T}.log`), 'utf8')).not.toContain('Descarté');
    });

    it('sin errores calculados el prompt no lleva el bloque', async () => {
      ponerT(T);
      alClaude = () => put(`decks/${T}.revision.json`, revJson([]));
      await (await ft.revisarTemario(T)).hecho;
      expect(claudeCalls[0].prompt).not.toContain('La web ya calculó');
      expect(rev().sugerencias).toEqual([]);
    });

    it('repetible: dos revisiones con Claude distinto dan los mismos errores', async () => {
      conErrores();
      alClaude = () => put(`decks/${T}.revision.json`, revJson([valida, {...valida, id: 's2', criterio: 'A1-V1', evidencia: 'mother', clase: 'error'}]));
      await (await ft.revisarTemario(T)).hecho;
      const primera = errores();
      alClaude = () => put(`decks/${T}.revision.json`, revJson([faltaP1, {...faltaP1, id: 's5', criterio: 'A1-G1', clase: 'error'}]));
      await (await ft.revisarTemario(T)).hecho;
      expect(fase(T)).toBe('listo');
      expect(primera).toEqual(['A1-P1', 'B1-G1']);
      expect(errores()).toEqual(primera);
    });

    it('la revisión previa queda en revision.anterior.json; una revisión que sale mal no la toca', async () => {
      const aFile = path.join(root, 'decks', `${T}.revision.anterior.json`);
      ponerT(T);
      alClaude = () => put(`decks/${T}.revision.json`, revJson([valida]));
      await (await ft.revisarTemario(T)).hecho;
      expect(fs.existsSync(aFile)).toBe(false); // no había revisión antes
      const primera = fs.readFileSync(rFile(), 'utf8');
      alClaude = () => put(`decks/${T}.revision.json`, revJson([]));
      await (await ft.revisarTemario(T)).hecho;
      expect(fase(T)).toBe('listo');
      expect(fs.readFileSync(aFile, 'utf8')).toBe(primera);
      const segunda = fs.readFileSync(rFile(), 'utf8');
      alClaude = () => put(`decks/${T}.revision.json`, JSON.stringify({version: 1, temario_updated: 'otra', sugerencias: []}));
      await (await ft.revisarTemario(T)).hecho;
      expect(fase(T)).toBe('error');
      expect(fs.readFileSync(aFile, 'utf8')).toBe(primera);
      expect(fs.readFileSync(rFile(), 'utf8')).toBe(segunda);
    });

    it('leerTemario: una propuesta auto sin cambios dice qué hacer; las demás, como siempre', async () => {
      ponerT(T);
      put(`decks/${T}.revision.json`, revJson([
        {id: 's1', clase: 'error', criterio: 'A1-P1', tipo: 'falta', evidencia: '', titulo: 'Falta: x', estado: 'pendiente', cambios: [], auto: true},
        {id: 's2', clase: 'sugerencia', criterio: 'A1-G1', tipo: 'cambiar', evidencia: 'To be', titulo: 'y', estado: 'pendiente', cambios: []},
      ]));
      const l: any = ft.leerTemario(T);
      expect(l.revision.sugerencias[0].vista.error).toBe('Sin cambios propuestos: añade el punto al temario o ignórala.');
      expect(l.revision.sugerencias[1].vista.error).toBe('Ya no se puede aplicar: la propuesta no trae cambios.');
    });

    it('ignorar una propuesta auto: la siguiente revisión no la repite', async () => {
      conErrores();
      alClaude = () => put(`decks/${T}.revision.json`, revJson([]));
      await (await ft.revisarTemario(T)).hecho;
      const autos = rev().sugerencias.filter((s: {auto?: boolean}) => s.auto);
      expect(autos.map((s: {criterio: string}) => s.criterio)).toEqual(['A1-P1', 'B1-G1']);
      for (const s of autos) expect((await ft.sugerencia(T, s.id, 'ignorar', 'revision')).ok).toBe(true);
      expect(JSON.parse(fs.readFileSync(iFile(), 'utf8')).map((i: {criterio: string}) => i.criterio)).toEqual(['A1-P1', 'B1-G1']);
      await (await ft.revisarTemario(T)).hecho;
      expect(fase(T)).toBe('listo');
      expect(rev().sugerencias).toEqual([]);
    });

    it('un «otro nivel» ignorado sigue ignorado aunque Claude proponga algo con evidencia más corta', async () => {
      conErrores();
      alClaude = () => put(`decks/${T}.revision.json`, revJson([]));
      await (await ft.revisarTemario(T)).hecho;
      const b1 = rev().sugerencias.find((s: {criterio: string}) => s.criterio === 'B1-G1');
      expect((await ft.sugerencia(T, b1.id, 'ignorar', 'revision')).ok).toBe(true);
      alClaude = () => put(`decks/${T}.revision.json`, revJson([
        {...valida, id: 's1', criterio: 'B1-G1', tipo: 'sobra', evidencia: 'clave B1 G1', clase: 'error'},
      ]));
      await (await ft.revisarTemario(T)).hecho;
      expect(fase(T)).toBe('listo');
      expect(errores()).toEqual(['A1-P1']);
      const bloque = claudeCalls[1].prompt.split(LINEA_ERRORES)[1].split('</datos_profe>')[0];
      expect(bloque).toContain('A1-P1');
      expect(bloque).not.toContain('B1-G1');
    });

    it('un «otro nivel» ignorado desde la propuesta de Claude (evidencia corta) no vuelve con el temario igual', async () => {
      conErrores();
      alClaude = () => put(`decks/${T}.revision.json`, revJson([
        {...valida, id: 's1', criterio: 'B1-G1', tipo: 'sobra', evidencia: 'clave B1 G1', clase: 'error'},
      ]));
      await (await ft.revisarTemario(T)).hecho;
      const b1 = rev().sugerencias.find((s: {criterio: string}) => s.criterio === 'B1-G1');
      expect(b1).toMatchObject({clase: 'error', evidencia: 'clave B1 G1'});
      expect(b1.auto).toBeUndefined();
      expect((await ft.sugerencia(T, b1.id, 'ignorar', 'revision')).ok).toBe(true);
      alClaude = () => put(`decks/${T}.revision.json`, revJson([]));
      await (await ft.revisarTemario(T)).hecho;
      expect(fase(T)).toBe('listo');
      expect(errores()).toEqual(['A1-P1']);
      expect(rev().sugerencias.map((s: {criterio: string}) => s.criterio)).not.toContain('B1-G1');
    });

    it('revisar nombra las hermanas del mismo nivel y no las de otro', async () => {
      ponerT(T);
      ponerT('Temario_Ingles_A1_Ninos', 'A1');
      ponerT('Temario_Ingles_A2', 'A2');
      alClaude = () => put(`decks/${T}.revision.json`, revJson([]));
      await (await ft.revisarTemario(T)).hecho;
      const pr = claudeCalls[0].prompt;
      expect(pr).toContain('Compara con estas versiones del mismo nivel; un punto que ellas cubren y este no, va como sugerencia de tipo falta (nunca error): decks/Temario_Ingles_A1_Ninos.temario.json');
      expect(pr).not.toContain('decks/Temario_Ingles_A2.temario.json');
      expect(pr.match(new RegExp(`decks/${T}\\.temario\\.json`, 'g'))).toHaveLength(1); // solo la línea de leer
    });
  });

  it('sugerencias: aplicar, ignorar, id viejo → 409 y no aplicable, desconocida → 404', async () => {
    ponerT(T);
    put(`decks/${T}.revision.json`, JSON.stringify({version: 1, temario_updated: '2026-12-01T10:00:00Z', sugerencias: [
      {id: 's1', titulo: 'Quitar', estado: 'pendiente', cambios: [{op: 'quitar_unidad', unidad_id: 'u9'}]},
      {id: 's2', titulo: 'Editar', estado: 'pendiente', cambios: [{op: 'editar_unidad', unidad_id: 'u1', campos: {title: 'Hola'}}]},
      {id: 's3', titulo: 'Otra', estado: 'pendiente', cambios: []},
    ]}));
    const rev = () => JSON.parse(fs.readFileSync(path.join(root, 'decks', `${T}.revision.json`), 'utf8'));
    const r1 = await ft.sugerencia(T, 's1', 'aplicar');
    expect(r1).toMatchObject({ok: false, status: 409});
    expect(r1.error).toMatch(/^Ya no se puede aplicar/);
    expect(rev().sugerencias[0].estado).toBe('no_aplicable');
    expect((await ft.sugerencia(T, 's2', 'aplicar')).ok).toBe(true);
    expect(leerT(T).modules[0].units[0].title).toBe('Hola');
    expect(rev().sugerencias[1].estado).toBe('aplicada');
    expect(rev().temario_updated).toBe(leerT(T).updated); // la revisión sigue al día
    expect((await ft.sugerencia(T, 's3', 'ignorar')).ok).toBe(true);
    expect(rev().sugerencias[2].estado).toBe('ignorada');
    expect((await ft.sugerencia(T, 'x', 'aplicar')).status).toBe(404);
    expect((await ft.sugerencia(T, 's3', 'volar')).status).toBe(400);
  });

  it('un base eliminado se limpia al abrir', async () => {
    ponerT('Temario_Ingles_B1', 'B1', {base: [T]});
    const l = ft.leerTemario('Temario_Ingles_B1');
    expect(l.bases).toEqual([{nombre: T, existe: false}]);
    expect(leerT('Temario_Ingles_B1').base).toEqual([]);
    expect(leerT('Temario_Ingles_B1').updated).toBe('2026-12-01T10:00:00Z');
    expect(ft.leerTemario('Nada').status).toBe(404);
  });

  it('leerTemario describe cada sugerencia y dice si se puede deshacer', async () => {
    ponerT(T);
    put(`decks/${T}.revision.json`, JSON.stringify({version: 1, temario_updated: '2026-12-01T10:00:00Z', sugerencias: [
      {id: 's1', tipo: 'reorganizar', estado: 'pendiente', cambios: [{op: 'mover_unidad', unidad_id: 'u2', modulo_id: 'm1', despues_de_id: null}]},
      {id: 's2', tipo: 'falta', estado: 'pendiente', cambios: 'roto'},
      {id: 's3', tipo: 'sobra', estado: 'pendiente'},
    ]}));
    const l = ft.leerTemario(T);
    expect(l.revision.sugerencias[0].descripcion).toEqual(['Unidad 2 «Familia» → Módulo 1, al principio']);
    expect(l.revision.sugerencias[1].descripcion).toEqual([]);
    expect(l.revision.sugerencias[2].descripcion).toEqual([]);
    expect(l.deshacer).toBe(false);
    // no se guarda en disco
    expect(JSON.parse(fs.readFileSync(path.join(root, 'decks', `${T}.revision.json`), 'utf8')).sugerencias[0].descripcion).toBeUndefined();
    put(`decks/${T}.temario.prev.json`, fs.readFileSync(tFile(T), 'utf8'));
    expect(ft.leerTemario(T).deshacer).toBe(true);
  });

  it('leerTemario lista los cursos del mismo nivel sin temario', async () => {
    ponerT(T);
    const curso = (level: string, source: object | null = null) => JSON.stringify({version: 1, source, meta: {level}, items: []});
    put('decks/Curso_A1.course.json', curso('A1'));
    put('decks/Curso_B1.course.json', curso('B1'));
    put('decks/Otro_A1.course.json', curso('A1', {kind: 'temario', temario: 'Temario_Ingles_A1_X'}));
    expect(ft.leerTemario(T).enlazables).toEqual(['Curso_A1']);
    put('decks/Mio.course.json', curso('A1', {kind: 'temario', temario: T}));
    expect(ft.leerTemario(T)).toMatchObject({curso: 'Mio', enlazables: []});
  });

  it('los temarios no salen en est.listar pero sí en listarTemarios', async () => {
    ponerT(T);
    est.guardarEstado(root, 'Temario_Ingles_A2', {tipo: 'temario', fase: 'generando', entrada: {nivel: 'A2'}});
    expect(est.listar(root)).toEqual([]);
    const lista = ft.listarTemarios();
    expect(lista.map((x: {nombre: string}) => x.nombre).sort()).toEqual([T, 'Temario_Ingles_A2']);
    expect(lista.find((x: {nombre: string}) => x.nombre === T)).toMatchObject({nivel: 'A1', modulos: 1, unidades: 2, titulo: 'PROGRAMA A1', curso: null, fase: 'listo'});
    expect(lista.find((x: {nombre: string}) => x.nombre === 'Temario_Ingles_A2')).toMatchObject({nivel: 'A2', fase: 'generando'});
  });

  it('crear curso desde temario guarda source y unit_id', async () => {
    ponerT(T);
    const d = ft.cursoDeTemario(T);
    expect(d).toMatchObject({ok: true, titulo: 'PROGRAMA A1', nivel: 'A1'});
    expect(d.items[1]).toMatchObject({class: 2, topic: 'Familia', module: 'Unidad 2', group: 'Módulo 1: Hola', unit_id: 'u2'});
    const r = await ft.crearCurso({titulo: 'Curso A1', nivel: 'A1', items: d.items, temario: T});
    expect(r.ok).toBe(true);
    const c = JSON.parse(fs.readFileSync(path.join(root, 'decks', `${r.nombre}.course.json`), 'utf8'));
    expect(c.source).toEqual({kind: 'temario', temario: T, synced: '2026-12-01T10:00:00Z'});
    expect(c.items.map((i: {unit_id: string}) => i.unit_id)).toEqual(['u1', 'u2']);
    expect(ft.listarTemarios()[0].curso).toBe(r.nombre);
  });

  it('enlazar: casa por número; si no casa → 400', async () => {
    ponerT(T);
    put('decks/C.course.json', JSON.stringify({version: 1, name: 'C', meta: {level: 'A1'}, items: [
      {class: 1, topic: 'Saludos', notes: '', deck: 'D1'}, {class: 2, topic: 'Familia', notes: '', deck: 'D2'},
    ]}));
    const r = await ft.enlazar(T, 'C');
    expect(r.ok).toBe(true);
    const c = JSON.parse(fs.readFileSync(path.join(root, 'decks', 'C.course.json'), 'utf8'));
    expect(c.items.map((i: {unit_id: string}) => i.unit_id)).toEqual(['u1', 'u2']);
    expect(c.source).toEqual({kind: 'temario', temario: T, synced: '2026-12-01T10:00:00Z'});
    put('decks/E.course.json', JSON.stringify({version: 1, name: 'E', items: [{class: 3, topic: 'X', notes: '', deck: 'D3'}]}));
    const r2 = await ft.enlazar(T, 'E');
    expect(r2).toMatchObject({ok: false, status: 400, error: 'Las clases no casan con el temario (clase 3).'});
  });

  it('sync devuelve cambios y aplicarSync actualiza synced', async () => {
    ponerT(T, 'A1', {updated: '2026-12-05T10:00:00Z'});
    put('decks/C.course.json', JSON.stringify({version: 1, name: 'C', source: {kind: 'temario', temario: T, synced: '2026-12-01T10:00:00Z'}, meta: {level: 'A1'}, items: [
      {class: 1, topic: 'Saludos', notes: 'Contenido Gramatical: To be. Vocabulario Integrado: hello.', module: 'Unidad 1', group: 'Módulo 1: Hola', unit_id: 'u1', deck: 'Unidad_1_Saludos'},
    ]}));
    const s = ft.sync('C');
    expect(s.ok).toBe(true);
    expect(s.cambios.map((c: {tipo: string; unit_id: string}) => [c.tipo, c.unit_id])).toEqual([['nueva', 'u2']]);
    const a = await ft.aplicarSync('C');
    expect(a.ok).toBe(true);
    const c = JSON.parse(fs.readFileSync(path.join(root, 'decks', 'C.course.json'), 'utf8'));
    expect(c.source.synced).toBe('2026-12-05T10:00:00Z');
    expect(c.items.map((i: {deck: string}) => i.deck)).toEqual(['Unidad_1_Saludos', 'Unidad_2_Familia']);
    expect(simples.at(-1)).toEqual(['-m', 'engine', 'validate-course', 'C']);
    expect(ft.sync('C').cambios).toEqual([]);
  });

  it('sync no toca clases hechas aunque su unidad cambie o desaparezca', async () => {
    ponerT(T, 'A1', {updated: '2026-12-05T10:00:00Z'});
    const hechaCambiada = {class: 1, topic: 'Saludos viejos', notes: 'x', module: 'Unidad 1', group: 'Módulo 1: Hola', unit_id: 'u1', deck: 'D1'};
    const hechaQuitada = {class: 3, topic: 'Colores', notes: 'y', module: 'Unidad 3', group: 'Módulo 1: Hola', unit_id: 'u9', deck: 'D3'};
    put('decks/D1.deck.json', '{}');
    put('decks/D3.deck.json', '{}');
    put('decks/C.course.json', JSON.stringify({version: 1, name: 'C', source: {kind: 'temario', temario: T, synced: '2026-12-01T10:00:00Z'}, meta: {level: 'A1'}, items: [hechaCambiada, hechaQuitada]}));
    const s = ft.sync('C');
    expect(s.cambios.filter((c: {hecha: boolean}) => c.hecha).map((c: {tipo: string; unit_id: string}) => [c.tipo, c.unit_id])).toEqual([['cambiada', 'u1'], ['quitada', 'u9']]);
    expect((await ft.aplicarSync('C')).ok).toBe(true);
    const c = JSON.parse(fs.readFileSync(path.join(root, 'decks', 'C.course.json'), 'utf8'));
    expect(c.items.find((i: {unit_id: string}) => i.unit_id === 'u1')).toEqual(hechaCambiada);
    expect(c.items.find((i: {unit_id: string}) => i.unit_id === 'u9')).toEqual(hechaQuitada);
    expect(c.source.synced).toBe('2026-12-05T10:00:00Z');
  });

  it('exportar corre export-temario; importar devuelve el nombre', async () => {
    ponerT(T);
    const r = await ft.exportarTemario(T, 'pdf');
    await r.hecho;
    expect(cmdCalls.at(-1)).toEqual(['PY', '-m', 'engine', 'export-temario', T, '--pdf']);
    expect(fase(T)).toBe('listo');
    expect((await ft.exportarTemario(T, 'odt')).status).toBe(400);
    put('media/input/Temario_A2.docx');
    const i = await ft.importarTemario({archivo: 'media/input/Temario_A2.docx', nivel: 'A2'});
    expect(i).toMatchObject({ok: true, nombre: 'Temario_Ingles_A2'});
    expect(simples.at(-1)).toEqual(['-m', 'engine', 'import-temario', 'media/input/Temario_A2.docx', '--name', 'Temario_Ingles_A2', '--level', 'A2']);
    expect((await ft.importarTemario({archivo: 'media/input/no.docx'})).status).toBe(400);
  });

  it('eliminar temario: a la papelera y se quita de base de otro', async () => {
    ponerT(T);
    ponerT('Temario_Ingles_A2', 'A2', {base: [T]});
    put(`decks/${T}.revision.json`, '{}');
    put(`decks/${T}.cambio.json`, '{}');
    put(`decks/${T}.prev.info.json`, '{}');
    put(`media/output/Temarios/${T}/${T}.docx`);
    const r = await ft.eliminarTemario(T);
    expect(r).toEqual({ok: true, nombre: T});
    expect(papeleraCalls).toEqual([[`media/output/Temarios/${T}`, `decks/${T}.temario.json`, `decks/${T}.revision.json`, `decks/${T}.cambio.json`, `decks/${T}.prev.info.json`]]);
    expect(leerT('Temario_Ingles_A2').base).toEqual([]);
    expect((await ft.eliminarTemario('Nada')).status).toBe(404);
  });

  it('mientras se elimina, las acciones del temario → 409', async () => {
    ponerT(T);
    let soltar!: () => void;
    alMover = () => new Promise<void>((res) => { soltar = res; }) as unknown as void;
    const el = ft.eliminarTemario(T);
    await new Promise((r) => setTimeout(r, 0));
    expect((await ft.guardarTemario(T, temario(T))).status).toBe(409);
    expect((await ft.cambioTemario(T, 'algo')).status).toBe(409);
    expect((await ft.revisarTemario(T)).status).toBe(409);
    expect((await ft.exportarTemario(T, 'docx')).status).toBe(409);
    expect((await ft.sugerencia(T, 's1', 'ignorar')).status).toBe(409);
    expect(ft.deshacerTemario(T).status).toBe(409);
    expect((await ft.enlazar(T, 'C')).status).toBe(409);
    expect((await ft.eliminarTemario(T)).status).toBe(409);
    soltar();
    expect((await el).ok).toBe(true);
    expect(claudeCalls).toHaveLength(0);
  });

  // ----- arreglos de la revisión final -----
  const prevFile = () => path.join(root, 'decks', `${T}.temario.prev.json`);

  it('una marca vieja de cambio a medias (cambioEnCurso + .prev) ya no se repone encima del temario', async () => {
    ponerT(T);
    put(`decks/${T}.temario.prev.json`, JSON.stringify(temario(T, 'A1', {title: 'VIEJO'})));
    put(`decks/${T}.temario.json`, JSON.stringify(temario(T, 'A1', {title: 'GUARDADO'})));
    est.guardarEstado(root, T, {tipo: 'temario', fase: 'listo', cambioEnCurso: true});
    let visto = '';
    alClaude = () => { visto = leerT(T).title; put(`decks/${T}.cambio.json`, cambioJson()); };
    await (await ft.cambioTemario(T, 'otro')).hecho;
    expect(visto).toBe('GUARDADO');
    expect(leerT(T).title).toBe('GUARDADO');
    expect(JSON.parse(fs.readFileSync(prevFile(), 'utf8')).title).toBe('VIEJO'); // el .prev no lo toca el cambio
  });

  it('deshacer y aplicar una sugerencia quitan la marca de cambio en curso', async () => {
    ponerT(T);
    put(`decks/${T}.temario.prev.json`, fs.readFileSync(tFile(T), 'utf8'));
    est.guardarEstado(root, T, {tipo: 'temario', fase: 'interrumpido', cambioEnCurso: true});
    expect(ft.deshacerTemario(T).ok).toBe(true);
    expect(est.leerEstado(root, T).cambioEnCurso).toBe(false);
    est.guardarEstado(root, T, {cambioEnCurso: true});
    put(`decks/${T}.revision.json`, JSON.stringify({version: 1, temario_updated: '2026-12-01T10:00:00Z', sugerencias: [
      {id: 's1', estado: 'pendiente', cambios: [{op: 'editar_unidad', unidad_id: 'u1', campos: {title: 'Hola'}}]},
    ]}));
    expect((await ft.sugerencia(T, 's1', 'aplicar')).ok).toBe(true);
    expect(est.leerEstado(root, T).cambioEnCurso).toBe(false);
  });

  it('guardar con un updated viejo → 409 y no escribe; sin updated se acepta', async () => {
    ponerT(T);
    const antes = fs.readFileSync(tFile(T), 'utf8');
    const r = await ft.guardarTemario(T, {...temario(T, 'A1', {title: 'VIEJO'}), updated: '2026-11-01T10:00:00Z'});
    expect(r).toMatchObject({ok: false, status: 409, error: 'El temario cambió mientras lo editabas. Recarga la página.'});
    expect(fs.readFileSync(tFile(T), 'utf8')).toBe(antes);
    const {updated: _u, ...sin} = temario(T, 'A1', {title: 'SIN'});
    expect((await ft.guardarTemario(T, sin)).ok).toBe(true);
    const g = leerT(T);
    expect((await ft.guardarTemario(T, {...g, title: 'AL DIA'})).ok).toBe(true);
  });

  it('revisar que sale mal deja la revisión anterior con sus pendientes; sin anterior, no deja nada', async () => {
    ponerT(T);
    const vieja = JSON.stringify({version: 1, temario_updated: '2026-12-01T10:00:00Z', sugerencias: [{id: 's1', titulo: 'Vieja', estado: 'pendiente', cambios: []}]});
    put(`decks/${T}.revision.json`, vieja);
    const rev = path.join(root, 'decks', `${T}.revision.json`);
    // escribe una revisión de otra versión del temario → no vale
    alClaude = () => put(`decks/${T}.revision.json`, JSON.stringify({version: 1, temario_updated: 'otra', sugerencias: []}));
    await (await ft.revisarTemario(T)).hecho;
    expect(fase(T)).toBe('error');
    expect(fs.readFileSync(rev, 'utf8')).toBe(vieja);
    fs.rmSync(rev);
    await (await ft.revisarTemario(T)).hecho;
    expect(fase(T)).toBe('error');
    expect(fs.existsSync(rev)).toBe(false);
  });

  it('revisar: si Claude toca el temario, se deja como estaba y queda en error', async () => {
    ponerT(T);
    const antes = fs.readFileSync(tFile(T), 'utf8');
    alClaude = () => {
      put(`decks/${T}.temario.json`, JSON.stringify(temario(T, 'A1', {title: 'TOCADO'})));
      put(`decks/${T}.revision.json`, JSON.stringify({version: 1, temario_updated: '2026-12-01T10:00:00Z', sugerencias: []}));
    };
    await (await ft.revisarTemario(T)).hecho;
    expect(fs.readFileSync(tFile(T), 'utf8')).toBe(antes);
    expect(est.leerEstado(root, T)).toMatchObject({fase: 'error', error: 'Claude cambió el temario al revisarlo; lo he dejado como estaba.', nuevo: false});
  });

  it('protegidas: cambio protege la revisión, revisar protege el cambio, generar ambos (y .prev siempre)', async () => {
    ponerT(T);
    alClaude = () => put(`decks/${T}.cambio.json`, cambioJson());
    await (await ft.cambioTemario(T, 'x')).hecho;
    const deny = (i: number) => claudeCalls[i].args[claudeCalls[i].args.indexOf('--disallowedTools') + 1];
    expect(deny(0)).toContain('Write(decks/*.temario.prev.json)');
    expect(deny(0)).toContain('Write(decks/*.revision.json)');
    expect(deny(0)).not.toContain('Write(decks/*.cambio.json)');
    alClaude = () => put(`decks/${T}.revision.json`, JSON.stringify({version: 1, temario_updated: leerT(T).updated, sugerencias: []}));
    await (await ft.revisarTemario(T)).hecho;
    expect(deny(1)).toContain('Write(decks/*.temario.prev.json)');
    expect(deny(1)).not.toContain('Write(decks/*.revision.json)');
    expect(deny(1)).toContain('Write(decks/*.cambio.json)');
    alClaude = () => put('decks/Temario_Ingles_A2.temario.json', JSON.stringify(temario('Temario_Ingles_A2', 'A2')));
    await (await ft.generarTemario({nivel: 'A2'})).hecho;
    expect(deny(2)).toContain('Write(decks/*.revision.json)');
    expect(deny(2)).toContain('Write(decks/*.cambio.json)');
  });

  it('ignorar una sugerencia que ya no está pendiente → 409; una no aplicable sí se ignora', async () => {
    ponerT(T);
    put(`decks/${T}.revision.json`, JSON.stringify({version: 1, temario_updated: '2026-12-01T10:00:00Z', sugerencias: [
      {id: 's1', estado: 'aplicada', cambios: []},
      {id: 's2', estado: 'ignorada', cambios: []},
      {id: 's3', estado: 'no_aplicable', cambios: []},
    ]}));
    expect(await ft.sugerencia(T, 's1', 'ignorar')).toMatchObject({status: 409, error: 'Esa sugerencia ya no está pendiente.'});
    expect((await ft.sugerencia(T, 's2', 'ignorar')).status).toBe(409);
    expect((await ft.sugerencia(T, 's3', 'ignorar')).ok).toBe(true);
  });

  it('con Claude trabajando en el temario, todo dice que Claude está trabajando', async () => {
    ponerT(T);
    put(`decks/${T}.temario.prev.json`, fs.readFileSync(tFile(T), 'utf8'));
    const CLAUDE = 'Claude está trabajando en este temario; espera a que acabe.';
    for (const f of ['generando', 'cambiando', 'revisando']) {
      est.guardarEstado(root, T, {tipo: 'temario', fase: f});
      expect((await ft.cambioTemario(T, 'algo')).error).toBe(CLAUDE);
      expect((await ft.revisarTemario(T)).error).toBe(CLAUDE);
      expect((await ft.exportarTemario(T, 'docx')).error).toBe(CLAUDE);
      expect(ft.deshacerTemario(T).error).toBe(CLAUDE);
    }
  });

  it('sync de un curso cuyo temario se eliminó → 404 claro', async () => {
    put('decks/C.course.json', JSON.stringify({version: 1, name: 'C', source: {kind: 'temario', temario: 'Borrado', synced: '2026-12-01T10:00:00Z'}, meta: {level: 'A1'}, items: []}));
    expect(ft.sync('C')).toMatchObject({ok: false, status: 404, error: 'El temario de este curso ya no existe.'});
  });

  // ----- aplicar por origen, aplicar todas, deshacer con estados, vista -----
  const infoFile = () => path.join(root, 'decks', `${T}.prev.info.json`);
  const rFile = () => path.join(root, 'decks', `${T}.revision.json`);
  const leerJ = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8'));
  const revJson = (sugerencias: object[], updated = '2026-12-01T10:00:00Z') => JSON.stringify({version: 1, temario_updated: updated, sugerencias});
  const editar = (u: string, title: string) => [{op: 'editar_unidad', unidad_id: u, campos: {title}}];

  it('aplicar c1 de origen cambio → temario cambia, c1 aplicada, .prev + prev.info; deshacer lo devuelve todo', async () => {
    ponerT(T);
    const antes = fs.readFileSync(tFile(T), 'utf8');
    put(`decks/${T}.cambio.json`, cambioJson());
    const r = await ft.sugerencia(T, 'c1', 'aplicar', 'cambio');
    expect(r.ok).toBe(true);
    expect(leerT(T).modules[0].units[0].title).toBe('Hola');
    expect(leerJ(cFile(T)).sugerencias[0].estado).toBe('aplicada');
    expect(leerJ(cFile(T)).temario_updated).toBe(leerT(T).updated);
    expect(fs.readFileSync(prevFile(), 'utf8')).toBe(antes);
    expect(leerJ(infoFile())).toEqual({origen: 'cambio', ids: ['c1'], noAplicables: []});
    expect(ft.leerTemario(T).cambio.vieja).toBe(false);
    const d = ft.deshacerTemario(T);
    expect(d.ok).toBe(true);
    expect(fs.readFileSync(tFile(T), 'utf8')).toBe(antes);
    expect(leerJ(cFile(T)).sugerencias[0].estado).toBe('pendiente');
    expect(leerJ(cFile(T)).temario_updated).toBe('2026-12-01T10:00:00Z'); // vuelve a estar al día
    expect(fs.existsSync(prevFile())).toBe(false);
    expect(fs.existsSync(infoFile())).toBe(false);
    expect(ft.deshacerTemario(T)).toMatchObject({status: 404, error: 'No hay ningún cambio que deshacer.'});
  });

  it('origen no válido → 400; sin origen = revisión', async () => {
    ponerT(T);
    put(`decks/${T}.revision.json`, revJson([{id: 's1', estado: 'pendiente', cambios: editar('u1', 'Hola')}]));
    expect(await ft.sugerencia(T, 's1', 'aplicar', 'otro')).toMatchObject({status: 400, error: 'Origen no válido.'});
    expect((await ft.sugerencia(T, 's1', 'aplicar')).ok).toBe(true);
    expect(leerJ(infoFile())).toEqual({origen: 'revision', ids: ['s1'], noAplicables: []});
  });

  it('aplicar todas: aplica en orden, marca no aplicables y es un solo punto de deshacer', async () => {
    ponerT(T);
    const antes = fs.readFileSync(tFile(T), 'utf8');
    put(`decks/${T}.revision.json`, revJson([
      {id: 's1', estado: 'pendiente', cambios: editar('u1', 'Uno')},
      {id: 's2', estado: 'pendiente', cambios: [{op: 'quitar_unidad', unidad_id: 'u99'}]},
      {id: 's3', estado: 'pendiente', cambios: editar('u2', 'Dos')},
      {id: 's4', estado: 'ignorada', cambios: editar('u2', 'Cuatro')},
    ]));
    const r = await ft.aplicarTodasSugerencias(T, 'revision');
    expect(r).toMatchObject({ok: true, nombre: T, aplicadas: 2, noAplicables: 1});
    expect(r.temario.modules[0].units.map((u: Unidad) => u.title)).toEqual(['Uno', 'Dos']);
    expect(leerJ(rFile()).sugerencias.map((s: {estado: string}) => s.estado)).toEqual(['aplicada', 'no_aplicable', 'aplicada', 'ignorada']);
    expect(leerJ(infoFile())).toEqual({origen: 'revision', ids: ['s1', 's3'], noAplicables: ['s2']});
    expect(fs.readFileSync(prevFile(), 'utf8')).toBe(antes);
    expect(ft.deshacerTemario(T).ok).toBe(true);
    expect(fs.readFileSync(tFile(T), 'utf8')).toBe(antes);
    // la que la tanda dejó no_aplicable vuelve a pendiente (la vista dirá si de verdad se puede)
    expect(leerJ(rFile()).sugerencias.map((s: {estado: string}) => s.estado)).toEqual(['pendiente', 'pendiente', 'pendiente', 'ignorada']);
    expect(await ft.aplicarTodasSugerencias(T, 'nada')).toMatchObject({status: 400, error: 'Origen no válido.'});
  });

  it('aplicar todas: la que falla solo por una anterior de la tanda vuelve a pendiente al deshacer y se puede aplicar', async () => {
    ponerT(T);
    put(`decks/${T}.revision.json`, revJson([
      {id: 's1', estado: 'pendiente', cambios: [{op: 'quitar_unidad', unidad_id: 'u2'}]},
      {id: 's2', estado: 'pendiente', cambios: editar('u2', 'Dos')},
    ]));
    expect(await ft.aplicarTodasSugerencias(T, 'revision')).toMatchObject({ok: true, aplicadas: 1, noAplicables: 1});
    expect(leerJ(rFile()).sugerencias.map((s: {estado: string}) => s.estado)).toEqual(['aplicada', 'no_aplicable']);
    expect(leerJ(infoFile())).toEqual({origen: 'revision', ids: ['s1'], noAplicables: ['s2']});
    expect(ft.deshacerTemario(T).ok).toBe(true);
    expect(leerJ(rFile()).sugerencias.map((s: {estado: string}) => s.estado)).toEqual(['pendiente', 'pendiente']);
    // con el temario restaurado, s2 vuelve a encajar: su vista enseña el cambio y Aplicar funciona
    expect(ft.leerTemario(T).revision.sugerencias[1].vista.items[0]).toMatchObject({tipo: 'unidad', id: 'u2', estado: 'cambiada'});
    expect((await ft.sugerencia(T, 's2', 'aplicar', 'revision')).ok).toBe(true);
    expect(leerT(T).modules[0].units[1].title).toBe('Dos');
  });

  it('deshacer no revive una no_aplicable que ya se ignoró', async () => {
    ponerT(T);
    put(`decks/${T}.revision.json`, revJson([
      {id: 's1', estado: 'pendiente', cambios: [{op: 'quitar_unidad', unidad_id: 'u2'}]},
      {id: 's2', estado: 'pendiente', cambios: editar('u2', 'Dos')},
    ]));
    await ft.aplicarTodasSugerencias(T, 'revision');
    expect((await ft.sugerencia(T, 's2', 'ignorar', 'revision')).ok).toBe(true);
    expect(ft.deshacerTemario(T).ok).toBe(true);
    expect(leerJ(rFile()).sugerencias.map((s: {estado: string}) => s.estado)).toEqual(['pendiente', 'ignorada']);
  });

  it('una no_aplicable se puede aplicar a mano si vuelve a encajar', async () => {
    ponerT(T);
    put(`decks/${T}.revision.json`, revJson([{id: 's1', estado: 'no_aplicable', cambios: editar('u1', 'Hola')}]));
    expect((await ft.sugerencia(T, 's1', 'aplicar', 'revision')).ok).toBe(true);
    expect(leerJ(rFile()).sugerencias[0].estado).toBe('aplicada');
  });

  it('aplicar todas sin ninguna aplicable → no toca el temario ni crea .prev', async () => {
    ponerT(T);
    const antes = fs.readFileSync(tFile(T), 'utf8');
    put(`decks/${T}.cambio.json`, cambioJson([{op: 'quitar_unidad', unidad_id: 'u99'}]));
    expect(await ft.aplicarTodasSugerencias(T, 'cambio')).toMatchObject({ok: true, aplicadas: 0, noAplicables: 1});
    expect(fs.readFileSync(tFile(T), 'utf8')).toBe(antes);
    expect(fs.existsSync(prevFile())).toBe(false);
    expect(leerJ(cFile(T)).sugerencias[0].estado).toBe('no_aplicable');
  });

  it('propuesta sin cambios → no aplicable: vista con error y Aplicar no crea .prev', async () => {
    ponerT(T);
    put(`decks/${T}.cambio.json`, cambioJson([]));
    const l = ft.leerTemario(T);
    expect(l.cambio.sugerencias[0].vista).toEqual({error: 'Ya no se puede aplicar: la propuesta no trae cambios.'});
    const r = await ft.sugerencia(T, 'c1', 'aplicar', 'cambio');
    expect(r).toMatchObject({ok: false, status: 409, error: 'Ya no se puede aplicar: la propuesta no trae cambios.'});
    expect(leerJ(cFile(T)).sugerencias[0].estado).toBe('no_aplicable');
    expect(fs.existsSync(prevFile())).toBe(false);
    expect(fs.existsSync(infoFile())).toBe(false);
  });

  it('aplicar de revisión deja el cambio viejo y recalcula su vista sobre el temario actual', async () => {
    ponerT(T);
    put(`decks/${T}.revision.json`, revJson([{id: 's1', estado: 'pendiente', cambios: [{op: 'quitar_unidad', unidad_id: 'u2'}]}]));
    put(`decks/${T}.cambio.json`, JSON.stringify({...JSON.parse(cambioJson()), sugerencias: [
      {id: 'c1', estado: 'pendiente', cambios: editar('u1', 'Hola')},
      {id: 'c2', estado: 'pendiente', cambios: editar('u2', 'Adiós')},
    ]}));
    const l0 = ft.leerTemario(T);
    expect(l0.cambio.vieja).toBe(false);
    expect(l0.revision.vieja).toBe(false);
    expect(l0.cambio.sugerencias[1].vista.items[0]).toMatchObject({tipo: 'unidad', id: 'u2', estado: 'cambiada'});
    expect(l0.revision.sugerencias[0].vista.items[0]).toMatchObject({tipo: 'unidad', id: 'u2', estado: 'quitada'});
    expect(l0.cambio.sugerencias[0].descripcion.length).toBeGreaterThan(0);
    expect((await ft.sugerencia(T, 's1', 'aplicar', 'revision')).ok).toBe(true);
    const l = ft.leerTemario(T);
    expect(l.revision.vieja).toBe(false);
    expect(l.cambio.vieja).toBe(true);
    expect(l.cambio.sugerencias[0].vista.items[0]).toMatchObject({tipo: 'unidad', id: 'u1', estado: 'cambiada'});
    expect(l.cambio.sugerencias[1].vista.error).toMatch(/^Ya no se puede aplicar/);
    expect(leerJ(cFile(T)).sugerencias[1].vista).toBeUndefined(); // no se guarda
  });

  it('guardar a mano tras aplicar borra .prev y prev.info: deshacer → 404', async () => {
    ponerT(T);
    put(`decks/${T}.cambio.json`, cambioJson());
    expect((await ft.sugerencia(T, 'c1', 'aplicar', 'cambio')).ok).toBe(true);
    expect(fs.existsSync(prevFile())).toBe(true);
    expect((await ft.guardarTemario(T, leerT(T))).ok).toBe(true);
    expect(fs.existsSync(prevFile())).toBe(false);
    expect(fs.existsSync(infoFile())).toBe(false);
    expect(ft.deshacerTemario(T).status).toBe(404);
  });

  it('deshacer con .prev sin prev.info (antiguo) → restaura y no toca estados', async () => {
    ponerT(T, 'A1', {title: 'NUEVO'});
    put(`decks/${T}.temario.prev.json`, JSON.stringify(temario(T, 'A1', {title: 'VIEJO'})));
    const c = cambioJson();
    const cj = JSON.parse(c);
    cj.sugerencias[0].estado = 'aplicada';
    put(`decks/${T}.cambio.json`, JSON.stringify(cj));
    expect(ft.deshacerTemario(T).ok).toBe(true);
    expect(leerT(T).title).toBe('VIEJO');
    expect(leerJ(cFile(T)).sugerencias[0].estado).toBe('aplicada');
  });

  it('protegidas: cambio y revisar no pueden escribir el temario; generar sí', async () => {
    ponerT(T);
    alClaude = () => put(`decks/${T}.cambio.json`, cambioJson());
    await (await ft.cambioTemario(T, 'x')).hecho;
    const deny = (i: number) => claudeCalls[i].args[claudeCalls[i].args.indexOf('--disallowedTools') + 1];
    expect(deny(0)).toContain('Write(decks/*.temario.json)');
    alClaude = () => put(`decks/${T}.revision.json`, JSON.stringify({version: 1, temario_updated: leerT(T).updated, sugerencias: []}));
    await (await ft.revisarTemario(T)).hecho;
    expect(deny(1)).toContain('Write(decks/*.temario.json)');
    expect(fase(T)).toBe('listo');
    alClaude = () => put('decks/Temario_Ingles_A2.temario.json', JSON.stringify(temario('Temario_Ingles_A2', 'A2')));
    await (await ft.generarTemario({nivel: 'A2'})).hecho;
    expect(deny(2)).not.toContain('Write(decks/*.temario.json)');
  });

  describe('zip del nivel', () => {
    const items = [
      {class: 1, topic: 'Saludos', notes: 'Contenido Gramatical: To be. Vocabulario Integrado: hello.', module: 'Unidad 1', group: 'Módulo 1: Hola', unit_id: 'u1', deck: 'D1'},
      {class: 2, topic: 'Familia', notes: 'Contenido Gramatical: Have got. Vocabulario Integrado: mother.', module: 'Unidad 2', group: '', unit_id: 'u2', deck: 'D2'},
    ];
    const salida = (deck: string, ext: string) => path.relative(root, path.join(est.outputDir(root, deck), `${deck}.${ext}`));
    const montar = (extra: object = {}) => {
      ponerT(T, 'A1', extra);
      put('decks/C.course.json', JSON.stringify({version: 1, name: 'C', source: {kind: 'temario', temario: T, synced: '2026-12-01T10:00:00Z'}, meta: {level: 'A1'}, items}));
      for (const d of ['D1', 'D2']) {
        put(`decks/${d}.deck.json`, '{}');
        put(salida(d, 'pptx'));
        put(salida(d, 'pdf'));
      }
      put(`media/output/Temarios/${T}/${T}.docx`);
      put(`media/output/Temarios/${T}/${T}.pdf`);
    };

    it('sin curso enlazado → solo ese aviso', () => {
      ponerT(T);
      expect(ft.datosZip(T)).toEqual({ok: true, listo: false, faltan: ['Crea o enlaza un curso con este temario.'], entradas: []});
      expect(ft.leerTemario(T).zip).toEqual({listo: false, faltan: ['Crea o enlaza un curso con este temario.']});
    });

    it('todo creado y al día → listo con las 6 entradas', () => {
      montar();
      const z = ft.datosZip(T);
      expect(z).toMatchObject({ok: true, listo: true, faltan: []});
      const mod = est.nombreWindows('Módulo 1: Hola');
      expect(z.entradas.map((e: {nombre: string}) => e.nombre)).toEqual([
        `${T}/${T}.docx`, `${T}/${T}.pdf`,
        `${T}/${mod}/D1/D1.pptx`, `${T}/${mod}/D1/D1.pdf`,
        `${T}/D2/D2.pptx`, `${T}/D2/D2.pdf`,
      ]);
      for (const e of z.entradas) expect(fs.existsSync(e.ruta)).toBe(true);
      expect(ft.leerTemario(T).zip).toEqual({listo: true, faltan: []});
    });

    it('PDF de clase más viejo que su deck.json → falta esa clase', () => {
      montar();
      const viejo = new Date(Date.now() - 3600 * 1000);
      fs.utimesSync(path.join(root, salida('D2', 'pdf')), viejo, viejo);
      const z = ft.datosZip(T);
      expect(z.listo).toBe(false);
      expect(z.faltan).toContain('Falta 1 clase: 2.');
      expect(z.entradas).toEqual([]);
    });

    it('sin .pptx en dos clases → plural', () => {
      montar();
      fs.unlinkSync(path.join(root, salida('D1', 'pptx')));
      fs.unlinkSync(path.join(root, salida('D2', 'pptx')));
      expect(ft.datosZip(T).faltan).toEqual(['Faltan 2 clases: 1, 2.']);
    });

    it('temario cambiado después del PDF exportado → exporta el temario', () => {
      montar({updated: '2099-01-01T00:00:00Z'});
      expect(ft.datosZip(T).faltan).toContain('Exporta el temario en Word y PDF.');
    });

    it('cambios del temario sin llevar al curso → bloqueado', () => {
      const t = temario(T);
      t.modules[0].units.push({id: 'u3', number: 3, title: 'Colores', grammar: 'Adjectives', vocabulary: 'red'});
      montar({modules: t.modules, updated: '2026-12-05T10:00:00Z'});
      // el PDF del temario es de ahora: sigue al día
      expect(ft.datosZip(T).faltan).toEqual(['Lleva los cambios del temario al curso.']);
    });

    it('clase con un trabajo en marcha o en cola → falta esa clase', () => {
      montar();
      est.guardarEstado(root, 'D1', {tipo: 'clase', fase: 'en_cola'});
      expect(ft.datosZip(T)).toMatchObject({listo: false, faltan: ['Falta 1 clase: 1.'], entradas: []});
      est.guardarEstado(root, 'D1', {fase: 'listo'});
      est.guardarEstado(root, 'D2', {tipo: 'clase', fase: 'exportando'});
      expect(ft.datosZip(T).faltan).toEqual(['Falta 1 clase: 2.']);
    });

    it('si comprobar el zip falla, leerTemario no se cae y lo dice', () => {
      montar();
      const espia = vi.spyOn(files, 'resolverTemario').mockImplementation(() => { throw new Error('disco'); });
      try {
        const l = ft.leerTemario(T);
        expect(l.ok).toBe(true);
        expect(l.zip).toEqual({listo: false, faltan: ['No pude comprobar si está todo listo.']});
      } finally {
        espia.mockRestore();
      }
    });
  });
});

describe('estilos: reexportar y aplicar a todo el nivel', () => {
  const ocupar = () => {
    const orig = gestor.activoPesado.bind(gestor);
    gestor.activoPesado = () => ({nombre: 'Otro'});
    return () => (gestor.activoPesado = orig);
  };
  const deckListo = (n: string, level: string, extra: object = {}, faseD = 'listo') => {
    put(`decks/${n}.deck.json`, JSON.stringify({meta: {topic: n, level}, slides: [], ...extra}));
    put(`media/output/${n}/${n}.pdf`);
    est.guardarEstado(root, n, {tipo: 'tema', fase: faseD});
  };
  const temarioHecho = (t: string, level: string) => {
    put(`decks/${t}.temario.json`, JSON.stringify({version: 1, name: t, level, title: t, modules: []}));
    put(`media/output/Temarios/${t}/${t}.docx`);
    put(`media/output/Temarios/${t}/${t}.pdf`);
  };

  it('reexportar desde listo: exportando → listo con engine export', async () => {
    deckListo('D1', 'A2');
    const r = await flujo.accion('D1', 'reexportar');
    expect(r.ok).toBe(true);
    expect(r.trabajo).toBeTruthy();
    await r.hecho;
    expect(cmdCalls).toEqual([['PY', '-m', 'engine', 'export', 'D1']]);
    expect(fase('D1')).toBe('listo');
    expect(est.leerEstado(root, 'D1').ultimaAccion).toMatchObject({accion: 'reexportar', datos: {desde: 'listo'}});
  });
  it('reexportar pasa por exportando mientras corre', async () => {
    deckListo('D1', 'A2');
    let soltar: () => void = () => {};
    const espera = new Promise<void>((res) => (soltar = res));
    const lento = crearFlujo({
      root, gestor, python: 'PY', uuid: () => UUID, resolveClaude: () => ({cmd: 'c', prefijo: []}), claudeEnv: () => ({}),
      faltantes: async () => [], correrClaude: async () => ({}),
      correrComando: async () => {
        await espera;
        return {code: 0, cola: []};
      },
    });
    const r = await lento.accion('D1', 'reexportar');
    expect(fase('D1')).toBe('exportando');
    soltar();
    await r.hecho;
    expect(fase('D1')).toBe('listo');
  });
  it('reexportar desde otra fase → 409; en un curso o un temario → 400', async () => {
    deckListo('D1', 'A2', {}, 'revision');
    expect(await flujo.accion('D1', 'reexportar')).toMatchObject({ok: false, status: 409});
    put('decks/C.course.json', JSON.stringify({items: []}));
    expect(await flujo.accionCurso('C', 'reexportar')).toMatchObject({ok: false, status: 400});
    temarioHecho('T1', 'A2');
    est.guardarEstado(root, 'T1', {tipo: 'temario', fase: 'listo'});
    expect(await flujo.accion('T1', 'reexportar')).toMatchObject({ok: false, status: 400});
    expect(cmdCalls).toEqual([]);
  });
  it('reexportar con el servidor ocupado queda en cola y procesarCola lo reanuda', async () => {
    deckListo('D1', 'A2');
    const soltar = ocupar();
    const r = await flujo.accion('D1', 'reexportar');
    expect(r.enCola).toBe(true);
    expect(fase('D1')).toBe('en_cola');
    expect(est.leerEstado(root, 'D1').cola).toMatchObject({accion: 'reexportar', desde: 'listo'});
    soltar();
    const q = await flujo.procesarCola();
    await q.hecho;
    expect(cmdCalls).toEqual([['PY', '-m', 'engine', 'export', 'D1']]);
    expect(fase('D1')).toBe('listo');
    expect(est.leerEstado(root, 'D1').cola).toBeNull();
  });
  it('reexportar que falla vuelve a listo con el error apuntado; el PDF sigue viejo y Aplicar lo reintenta', async () => {
    deckListo('D1', 'A2');
    fs.utimesSync(path.join(root, 'media', 'output', 'D1', 'D1.pdf'), new Date('2026-11-01T00:00:00Z'), new Date('2026-11-01T00:00:00Z'));
    put('assets/estilos.json', JSON.stringify({version: 1, niveles: {A2: {paleta: 'oceano', principal: null, cambiado: '2026-12-01T00:00:00.000Z'}}}));
    cmdRes = {code: 1, cola: ['Sin PowerPoint: no está disponible']};
    const r = await flujo.accion('D1', 'reexportar');
    const fin: {type: string; ok?: boolean}[] = [];
    gestor.obtener(r.trabajo).suscribir({on: () => {}}, {writeHead: () => {}, write: (x: string) => fin.push(JSON.parse(x.slice(6))), end: () => {}});
    await r.hecho;
    expect(fase('D1')).toBe('listo');
    expect(est.leerEstado(root, 'D1').error).toMatch(/PowerPoint/);
    expect(est.leerLog(root, 'D1')).toContain('== engine export ==');
    expect(fin.at(-1)).toMatchObject({type: 'fin', ok: false});
    // sigue contando como viejo y libre para Aplicar
    expect(estilos.material(root).A2).toMatchObject({viejos: 1, total: 1});
    cmdRes = {code: 0, cola: []};
    const a = await flujo.aplicarEstilos('A2');
    expect(a).toMatchObject({ok: true, encolados: 1, saltados: 0});
    await a.hecho;
    expect(cmdCalls).toHaveLength(2);
    expect(fase('D1')).toBe('listo');
    expect(est.leerEstado(root, 'D1').error).toBeNull();
  });
  it('cancelar un reexportar en marcha lo deja en listo; en cola, también', async () => {
    deckListo('D1', 'A2');
    let soltar: () => void = () => {};
    const espera = new Promise<void>((res) => (soltar = res));
    const lento = crearFlujo({
      root, gestor, python: 'PY', uuid: () => UUID, resolveClaude: () => ({cmd: 'c', prefijo: []}), claudeEnv: () => ({}),
      faltantes: async () => [], correrClaude: async () => ({}),
      correrComando: async () => {
        await espera;
        return {code: 1, cola: ['killed']};
      },
    });
    const r = await lento.accion('D1', 'reexportar');
    expect(fase('D1')).toBe('exportando');
    expect((await lento.accion('D1', 'cancelar')).ok).toBe(true);
    soltar();
    await r.hecho;
    expect(fase('D1')).toBe('listo');
    expect(est.leerEstado(root, 'D1').mensaje).toBe('Cancelado.');
    // en cola
    const orig = gestor.activoPesado.bind(gestor);
    gestor.activoPesado = () => ({nombre: 'Otro'});
    expect((await flujo.accion('D1', 'reexportar')).enCola).toBe(true);
    gestor.activoPesado = orig;
    expect((await flujo.accion('D1', 'cancelar')).ok).toBe(true);
    expect(fase('D1')).toBe('listo');
    expect(est.leerEstado(root, 'D1').cola).toBeNull();
  });
  it('aplicar se salta una clase con plantilla aunque falte el archivo', async () => {
    deckListo('D1', 'A2', {mode: 'homogeneizar', template: 'media/input/no_existe.pptx'});
    expect(await flujo.aplicarEstilos('A2')).toMatchObject({ok: true, encolados: 0, saltados: 0});
    expect(cmdCalls).toEqual([]);
    expect(fase('D1')).toBe('listo');
  });
  it('dos Aplicar a la vez del mismo nivel: el segundo da 409 y no encola lo que ya arrancó', async () => {
    deckListo('D1', 'A2');
    deckListo('D2', 'A2');
    let soltarF: () => void = () => {};
    const esperaF = new Promise<void>((res) => (soltarF = res));
    const f = crearFlujo({
      root, gestor, python: 'PY', uuid: () => UUID, resolveClaude: () => ({cmd: 'c', prefijo: []}), claudeEnv: () => ({}),
      faltantes: async () => (await esperaF, []), correrClaude: async () => ({}),
      correrComando: async (_j: unknown, cmd: string, args: string[]) => (cmdCalls.push([cmd, ...args]), {code: 0, cola: []}),
    });
    const p1 = f.aplicarEstilos('A2');
    expect(await f.aplicarEstilos('A2')).toMatchObject({ok: false, status: 409});
    soltarF();
    const r1 = await p1;
    expect(r1).toMatchObject({ok: true, encolados: 2});
    await r1.hecho;
    // y después se puede volver a aplicar
    expect((await f.aplicarEstilos('Z9')).status).toBe(400);
  });
  it('aplicar: encola temarios y clases del nivel; se salta plantillas, lo ocupado y otros niveles', async () => {
    deckListo('D1', 'A2');
    deckListo('D2', 'A2');
    put('media/input/p.pptx');
    deckListo('D3', 'A2', {mode: 'homogeneizar', template: 'media/input/p.pptx'}); // plantilla
    deckListo('D4', 'A2', {}, 'exportando'); // en curso
    deckListo('D5', 'A1'); // otro nivel
    temarioHecho('T1', 'A2');
    temarioHecho('T2', 'A2');
    est.guardarEstado(root, 'T2', {tipo: 'temario', fase: 'en_cola', cola: {accion: 'revisar', datos: {}, desde: 'listo', en: Date.now() + 1e9}}); // en cola (al final)
    temarioHecho('T3', 'B1'); // otro nivel
    let soltar: () => void = () => {};
    const espera = new Promise<void>((res) => (soltar = res));
    const lento = crearFlujo({
      root, gestor, python: 'PY', uuid: () => UUID, resolveClaude: () => ({cmd: 'c', prefijo: []}), claudeEnv: () => ({}),
      faltantes: async () => [], correrClaude: async () => ({}),
      correrComando: async (_j: unknown, cmd: string, args: string[]) => {
        cmdCalls.push([cmd, ...args]);
        await espera; // el primero sigue exportando mientras se encola el resto
        return {code: 0, cola: []};
      },
    });
    const r = await lento.aplicarEstilos('A2');
    expect(r).toMatchObject({ok: true, encolados: 3, saltados: 2});
    // el primero arranca ya; el resto espera en la cola
    expect(cmdCalls).toEqual([['PY', '-m', 'engine', 'export-temario', 'T1', '--pdf']]);
    expect(fase('D1')).toBe('en_cola');
    expect(fase('D2')).toBe('en_cola');
    expect(est.leerEstado(root, 'D1').cola).toMatchObject({accion: 'reexportar', desde: 'listo'});
    expect(fase('D3')).toBe('listo');
    expect(fase('D4')).toBe('exportando');
    expect(fase('D5')).toBe('listo');
    expect(est.leerEstado(root, 'D5').cola).toBeNull();
    expect(est.leerEstado(root, 'T2').cola).toMatchObject({accion: 'revisar'}); // no se toca
    soltar();
    await r.hecho;
    for (let i = 0; i < 2; i++) await (await lento.procesarCola()).hecho;
    expect(cmdCalls.slice(1, 3).map((c) => c.slice(4).join(' ')).sort()).toEqual(['D1', 'D2']);
    expect(fase('D1')).toBe('listo');
    expect(fase('D2')).toBe('listo');
    expect(cmdCalls.some((c) => c.includes('D3') || c.includes('D5') || c.includes('T3'))).toBe(false);
  });
  it('aplicar con el servidor ocupado encola todo; repetir no encola dos veces', async () => {
    deckListo('D1', 'A2');
    temarioHecho('T1', 'A2');
    const soltar = ocupar();
    expect(await flujo.aplicarEstilos('A2')).toMatchObject({ok: true, encolados: 2, saltados: 0});
    expect(fase('D1')).toBe('en_cola');
    expect(fase('T1')).toBe('en_cola');
    expect(await flujo.aplicarEstilos('A2')).toMatchObject({ok: true, encolados: 0, saltados: 2});
    soltar();
    expect(cmdCalls).toEqual([]);
  });
  it('aplicar con un nivel no válido → 400', async () => {
    expect(await flujo.aplicarEstilos('Z9')).toMatchObject({ok: false, status: 400});
  });
});
