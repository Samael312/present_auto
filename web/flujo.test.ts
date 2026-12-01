import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {crearFlujo} = require('./flujo.js');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const jobs = require('./jobs.js');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const est = require('./estado.js');

const UUID = '12345678-1234-1234-1234-123456789abc';
let root: string;
let claudeCalls: {args: string[]; prompt: string}[];
let respuestas: (string | null)[];
let cmdCalls: string[][];
let cmdRes: {code: number; cola: string[]};
let faltan: {id: string}[];
let gestor: InstanceType<typeof jobs.Gestor>;
let flujo: ReturnType<typeof crearFlujo>;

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
  flujo = crearFlujo({
    root, gestor, python: 'PY', uuid: () => UUID,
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
