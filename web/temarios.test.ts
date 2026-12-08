import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const T = require('./temarios.js');

const base = () => ({
  version: 1, name: 'T', level: 'A2', title: 'X',
  modules: [
    {id: 'm1', title: 'Módulo 1: A', units: [
      {id: 'u1', number: 1, title: 'Uno', grammar: 'g1.', vocabulary: 'v1.'},
      {id: 'u2', number: 2, title: 'Dos', grammar: 'g2.', vocabulary: 'v2.'}]},
    {id: 'm2', title: 'Módulo 2: B', units: [
      {id: 'u3', number: 3, title: 'Tres', grammar: 'g3.', vocabulary: 'v3.'}]},
  ],
});
const ids = (t: any) => t.modules.map((m: any) => m.units.map((u: any) => u.id));
const ERR = 'Ya no se puede aplicar: el temario cambió.';

describe('operaciones', () => {
  it('anadir_unidad al inicio y tras otra, renumera y no muta', () => {
    const t = base();
    const r = T.aplicar(t, {op: 'anadir_unidad', modulo_id: 'm2', despues_de_id: null, unidad: {title: 'Nueva', grammar: 'g', vocabulary: 'v'}});
    expect(r.ok).toBe(true);
    expect(ids(r.t)).toEqual([['u1', 'u2'], ['u4', 'u3']]);
    expect(r.t.modules[1].units.map((u: any) => u.number)).toEqual([3, 4]);
    expect(ids(t)).toEqual([['u1', 'u2'], ['u3']]);
    const r2 = T.aplicar(t, {op: 'anadir_unidad', modulo_id: 'm1', despues_de_id: 'u1', unidad: {title: 'N', grammar: '', vocabulary: ''}});
    expect(ids(r2.t)[0]).toEqual(['u1', 'u4', 'u2']);
  });
  it('anadir_unidad: módulo o ancla inexistente', () => {
    const u = {title: 'N', grammar: '', vocabulary: ''};
    expect(T.aplicar(base(), {op: 'anadir_unidad', modulo_id: 'm9', despues_de_id: null, unidad: u})).toEqual({ok: false, error: ERR});
    expect(T.aplicar(base(), {op: 'anadir_unidad', modulo_id: 'm1', despues_de_id: 'u9', unidad: u})).toEqual({ok: false, error: ERR});
  });
  it('anadir_unidad sin título falla; pasar de 40 falla', () => {
    expect(T.aplicar(base(), {op: 'anadir_unidad', modulo_id: 'm1', despues_de_id: null, unidad: {title: ' ', grammar: '', vocabulary: ''}}).ok).toBe(false);
    const t = base();
    for (let i = 4; i <= 40; i++) t.modules[1].units.push({id: `u${i}`, number: i, title: `U${i}`, grammar: '', vocabulary: ''});
    const r = T.aplicar(t, {op: 'anadir_unidad', modulo_id: 'm1', despues_de_id: null, unidad: {title: 'x', grammar: '', vocabulary: ''}});
    expect(r.ok).toBe(false);
  });
  it('quitar_unidad renumera y recuerda el id', () => {
    const r = T.aplicar(base(), {op: 'quitar_unidad', unidad_id: 'u1'});
    expect(ids(r.t)).toEqual([['u2'], ['u3']]);
    expect(r.t.modules[0].units[0].number).toBe(1);
    expect(r.t.idsUsados).toContain('u1');
    expect(T.aplicar(base(), {op: 'quitar_unidad', unidad_id: 'u9'})).toEqual({ok: false, error: ERR});
  });
  it('editar_unidad cambia solo los campos dados', () => {
    const r = T.aplicar(base(), {op: 'editar_unidad', unidad_id: 'u2', campos: {title: '  Nuevo '}});
    expect(r.t.modules[0].units[1]).toMatchObject({title: 'Nuevo', grammar: 'g2.'});
    expect(T.aplicar(base(), {op: 'editar_unidad', unidad_id: 'u9', campos: {}}).ok).toBe(false);
  });
  it('mover_unidad entre módulos', () => {
    const r = T.aplicar(base(), {op: 'mover_unidad', unidad_id: 'u1', modulo_id: 'm2', despues_de_id: 'u3'});
    expect(ids(r.t)).toEqual([['u2'], ['u3', 'u1']]);
    expect(r.t.modules[1].units.map((u: any) => u.number)).toEqual([2, 3]);
    expect(T.aplicar(base(), {op: 'mover_unidad', unidad_id: 'u1', modulo_id: 'm9', despues_de_id: null}).ok).toBe(false);
    expect(T.aplicar(base(), {op: 'mover_unidad', unidad_id: 'u1', modulo_id: 'm1', despues_de_id: 'u1'}).ok).toBe(false);
  });
  it('anadir/editar/mover/quitar módulo', () => {
    let r = T.aplicar(base(), {op: 'anadir_modulo', despues_de_id: null, title: 'Cero'});
    expect(r.t.modules.map((m: any) => m.id)).toEqual(['m3', 'm1', 'm2']);
    r = T.aplicar(base(), {op: 'editar_modulo', modulo_id: 'm2', title: 'Otro'});
    expect(r.t.modules[1].title).toBe('Otro');
    r = T.aplicar(base(), {op: 'mover_modulo', modulo_id: 'm1', despues_de_id: 'm2'});
    expect(r.t.modules.map((m: any) => m.id)).toEqual(['m2', 'm1']);
    expect(r.t.modules[1].units.map((u: any) => u.number)).toEqual([2, 3]);
    expect(T.aplicar(base(), {op: 'mover_modulo', modulo_id: 'm9', despues_de_id: null})).toEqual({ok: false, error: ERR});
    expect(T.aplicar(base(), {op: 'editar_modulo', modulo_id: 'm9', title: 'x'}).ok).toBe(false);
    expect(T.aplicar(base(), {op: 'quitar_modulo', modulo_id: 'm1'}).ok).toBe(false);
    const vacio = T.aplicar(base(), {op: 'anadir_modulo', despues_de_id: 'm2', title: 'V'}).t;
    r = T.aplicar(vacio, {op: 'quitar_modulo', modulo_id: 'm3'});
    expect(r.ok).toBe(true);
    expect(r.t.idsUsados).toContain('m3');
    expect(T.aplicar(base(), {op: 'quitar_modulo', modulo_id: 'm9'})).toEqual({ok: false, error: ERR});
  });
});

describe('aplicarTodas, nuevoId, normalizar', () => {
  it('todo o nada', () => {
    const t = base();
    const antes = JSON.stringify(t);
    const r = T.aplicarTodas(t, [
      {op: 'editar_unidad', unidad_id: 'u1', campos: {title: 'Z'}},
      {op: 'quitar_unidad', unidad_id: 'u2'},
      {op: 'quitar_unidad', unidad_id: 'u99'},
    ]);
    expect(r).toEqual({ok: false, error: ERR});
    expect(JSON.stringify(t)).toBe(antes);
  });
  it('reorganizar: mover 2 unidades + mover_modulo', () => {
    const r = T.aplicarTodas(base(), [
      {op: 'mover_unidad', unidad_id: 'u3', modulo_id: 'm1', despues_de_id: null},
      {op: 'mover_unidad', unidad_id: 'u1', modulo_id: 'm2', despues_de_id: null},
      {op: 'mover_modulo', modulo_id: 'm2', despues_de_id: null},
    ]);
    expect(ids(r.t)).toEqual([['u1'], ['u3', 'u2']]);
    expect(r.t.modules.flatMap((m: any) => m.units.map((u: any) => u.number))).toEqual([1, 2, 3]);
  });
  it('anadir_unidad / anadir_modulo con id explícito; id no válido, en uso o ya usado → no se aplica', () => {
    const r = T.aplicar(base(), {op: 'anadir_unidad', id: 'u7', modulo_id: 'm1', despues_de_id: null, unidad: {title: 'N', grammar: '', vocabulary: ''}});
    expect(ids(r.t)[0]).toEqual(['u7', 'u1', 'u2']);
    const m = T.aplicar(base(), {op: 'anadir_modulo', id: 'm5', despues_de_id: 'm2', title: 'Nuevo'});
    expect(m.t.modules.map((x: any) => x.id)).toEqual(['m1', 'm2', 'm5']);
    const usado = {...base(), idsUsados: ['u8', 'm4']};
    for (const c of [
      {op: 'anadir_unidad', id: 'u3', modulo_id: 'm1', despues_de_id: null, unidad: {title: 'N'}},
      {op: 'anadir_unidad', id: 'm9', modulo_id: 'm1', despues_de_id: null, unidad: {title: 'N'}},
      {op: 'anadir_unidad', id: 'u8', modulo_id: 'm1', despues_de_id: null, unidad: {title: 'N'}},
      {op: 'anadir_modulo', id: 'm2', despues_de_id: null, title: 'X'},
      {op: 'anadir_modulo', id: 'm4', despues_de_id: null, title: 'X'},
      {op: 'anadir_modulo', id: 'x1', despues_de_id: null, title: 'X'},
    ]) expect(T.aplicar(usado, c)).toEqual({ok: false, error: ERR});
  });
  it('partir un módulo: anadir_modulo con id y mover_unidad dentro, en una sugerencia', () => {
    const r = T.aplicarTodas(base(), [
      {op: 'anadir_modulo', id: 'm3', despues_de_id: 'm1', title: 'Módulo 2: Dos'},
      {op: 'mover_unidad', unidad_id: 'u2', modulo_id: 'm3', despues_de_id: null},
    ]);
    expect(r.ok).toBe(true);
    expect(r.t.modules.map((x: any) => x.id)).toEqual(['m1', 'm3', 'm2']);
    expect(ids(r.t)).toEqual([['u1'], ['u2'], ['u3']]);
  });
  it('MAX_UNIDADES exportado', () => {
    expect(T.MAX_UNIDADES).toBe(40);
  });
  it('cada operación de ejemplo de la skill temario se aplica', () => {
    const md = fs.readFileSync(path.join(__dirname, '..', '.claude', 'skills', 'temario', 'SKILL.md'), 'utf8');
    const u = (id: string, n: number) => ({id, number: n, title: `U${n}`, grammar: 'g.', vocabulary: 'v.'});
    const fixture = () => ({
      version: 1, name: 'T', level: 'A2', title: 'X',
      modules: [
        {id: 'm1', title: 'Módulo 1', units: [u('u1', 1), u('u2', 2)]},
        {id: 'm2', title: 'Módulo 2', units: [u('u3', 3), u('u4', 4)]},
        {id: 'm3', title: 'Módulo 3', units: [u('u5', 5), u('u6', 6), u('u7', 7)]},
        {id: 'm4', title: 'Módulo 4', units: [u('u8', 8), u('u9', 9), u('u10', 10), u('u11', 11), u('u12', 12), u('u13', 13)]},
        {id: 'm5', title: 'Módulo vacío', units: []},
      ],
    });
    const bloques = [...md.matchAll(/```json\n([\s\S]*?)```/g)].map((x) => x[1]);
    const sugerencias: unknown[][] = [];
    for (const b of bloques) {
      let todo: any = null;
      try {
        todo = JSON.parse(b);
      } catch {
        /* varias líneas, una por ejemplo */
      }
      if (Array.isArray(todo)) sugerencias.push(todo); // una sugerencia con varias operaciones
      else if (todo) {
        for (const s of Array.isArray(todo.sugerencias) ? todo.sugerencias : []) sugerencias.push(s.cambios);
        continue;
      }
      for (const l of b.split('\n').map((x) => x.trim()).filter(Boolean)) {
        const j = JSON.parse(l);
        sugerencias.push(Array.isArray(j) ? j : [j]);
      }
    }
    const ops = new Set(sugerencias.flat().map((c: any) => c.op));
    expect([...ops].sort()).toEqual(['anadir_modulo', 'anadir_unidad', 'editar_modulo', 'editar_unidad', 'mover_modulo', 'mover_unidad', 'quitar_modulo', 'quitar_unidad']);
    expect(sugerencias.some((s) => s.length > 1 && s.some((c: any) => c.op === 'anadir_modulo' && c.id))).toBe(true); // el ejemplo de partir un módulo
    for (const s of sugerencias) expect([JSON.stringify(s), T.aplicarTodas(fixture(), s).ok]).toEqual([JSON.stringify(s), true]);
  });
  it('nuevoId no reutiliza un id borrado', () => {
    const t = T.aplicar(base(), {op: 'quitar_unidad', unidad_id: 'u3'}).t;
    expect(T.nuevoId(t, 'u')).toBe('u4');
    expect(T.nuevoId(t, 'm')).toBe('m3');
  });
  it('normalizar recorta, renumera y valida', () => {
    const t = base();
    t.modules[0].units[0].title = '  ' + 'a'.repeat(130);
    t.modules[0].units[1].grammar = 'g'.repeat(1600);
    t.modules[1].units[0].number = 99;
    const n = T.normalizar(t);
    expect(n.modules[0].units[0].title).toHaveLength(120);
    expect(n.modules[0].units[1].grammar).toHaveLength(1500);
    expect(n.modules[1].units[0].number).toBe(3);
    t.modules[0].units[0].title = '';
    expect(() => T.normalizar(t)).toThrow(/título de la unidad 1/);
    const t3 = base();
    t3.modules[1].title = '  ';
    expect(() => T.normalizar(t3)).toThrow('Falta el título de un módulo.');
  });
});

describe('describirCambios', () => {
  it('una frase por operación', () => {
    const f = T.describirCambios(base(), [
      {op: 'mover_unidad', unidad_id: 'u3', modulo_id: 'm1', despues_de_id: 'u1'},
      {op: 'anadir_unidad', modulo_id: 'm2', despues_de_id: null, unidad: {title: 'N', grammar: '', vocabulary: ''}},
      {op: 'quitar_unidad', unidad_id: 'u2'},
      {op: 'editar_unidad', unidad_id: 'u1', campos: {grammar: 'x'}},
      {op: 'anadir_modulo', despues_de_id: 'm1', title: 'M'},
      {op: 'editar_modulo', modulo_id: 'm1', title: 'R'},
      {op: 'mover_modulo', modulo_id: 'm2', despues_de_id: null},
      {op: 'quitar_modulo', modulo_id: 'm2'},
    ]);
    expect(f).toHaveLength(8);
    expect(f[0]).toBe('Unidad 3 «Tres» → Módulo 1, tras la Unidad 1');
    expect(f[1]).toContain('Nueva unidad «N»');
  });
});

describe('aClases', () => {
  it('formato del curso con punto final', () => {
    const t = base();
    t.modules[0].units[0] = {id: 'u1', number: 1, title: 'Demostrativos', grammar: 'Demostrativos (This, that)', vocabulary: 'Objetos'};
    const [c] = T.aClases(t);
    expect(c).toEqual({class: 1, topic: 'Demostrativos', module: 'Unidad 1', group: 'Módulo 1: A', unit_id: 'u1',
      notes: 'Contenido Gramatical: Demostrativos (This, that). Vocabulario Integrado: Objetos.'});
  });
});

describe('sync', () => {
  const curso = () => {
    const items = T.aClases(base()).map((c: any) => ({...c, deck: `D${c.class}`}));
    return {name: 'C', items};
  };
  const hechaSolo = (...d: string[]) => (deck: string) => d.includes(deck);
  const nombre = (c: any) => `Nueva_${c.class}`;

  it('sin cambios', () => {
    expect(T.diffSync(base(), curso(), () => false).cambios).toEqual([]);
  });
  it('nueva, quitada, cambiada', () => {
    let t = T.aplicar(base(), {op: 'anadir_unidad', modulo_id: 'm2', despues_de_id: 'u3', unidad: {title: 'N', grammar: 'g', vocabulary: 'v'}}).t;
    t = T.aplicar(t, {op: 'quitar_unidad', unidad_id: 'u1'}).t;
    t = T.aplicar(t, {op: 'editar_unidad', unidad_id: 'u3', campos: {title: 'Tres bis'}}).t;
    const d = T.diffSync(t, curso(), () => false);
    const tipos = d.cambios.map((c: any) => `${c.tipo}:${c.unit_id}`).sort();
    expect(tipos).toContain('nueva:u4');
    expect(tipos).toContain('quitada:u1');
    expect(tipos).toContain('cambiada:u3');
    // u2 y u3 cambian de número al quitar u1
    expect(tipos).toContain('cambiada:u2');
    const out = T.aplicarSync(curso(), d.cambios, nombre);
    expect(out.items.map((i: any) => i.unit_id)).toEqual(['u2', 'u3', 'u4']);
    expect(out.items.map((i: any) => i.class)).toEqual([1, 2, 3]);
    expect(out.items[2].deck).toBe('Nueva_3');
    expect(out.items[1].topic).toBe('Tres bis');
    expect(out.items[1].deck).toBe('D3');
  });
  it('hecha es intocable y no muta el curso', () => {
    const t = T.aplicar(base(), {op: 'quitar_unidad', unidad_id: 'u1'}).t;
    const c = curso();
    const antes = JSON.stringify(c);
    const d = T.diffSync(t, c, hechaSolo('D1', 'D3'));
    expect(d.cambios.find((x: any) => x.unit_id === 'u1').hecha).toBe(true);
    expect(d.cambios.find((x: any) => x.unit_id === 'u3').hecha).toBe(true);
    const out = T.aplicarSync(c, d.cambios, nombre);
    expect(JSON.stringify(c)).toBe(antes);
    expect(out.items.find((i: any) => i.unit_id === 'u1')).toEqual(c.items[0]);
    expect(out.items.find((i: any) => i.unit_id === 'u3')).toEqual(c.items[2]);
    expect(out.items.find((i: any) => i.unit_id === 'u2').deck).toBe('D2');
  });
  it('choque de número con una clase hecha', () => {
    // u1 quitada del temario pero hecha (D1 se queda con class 1); u2 pasa a número 1
    const t = T.aplicar(base(), {op: 'quitar_unidad', unidad_id: 'u1'}).t;
    const d = T.diffSync(t, curso(), hechaSolo('D1'));
    const u2 = d.cambios.find((x: any) => x.unit_id === 'u2');
    expect(u2.nota).toBe('Número cambiado a 4: el 1 ya es una clase hecha.');
    const out = T.aplicarSync(curso(), d.cambios, nombre);
    expect(out.items.find((i: any) => i.unit_id === 'u2')).toMatchObject({class: 4, module: 'Unidad 4'});
    expect(out.items.find((i: any) => i.unit_id === 'u1').class).toBe(1);
  });
  it('choque: es estable tras sincronizar (idempotente)', () => {
    const t = T.aplicar(base(), {op: 'quitar_unidad', unidad_id: 'u1'}).t;
    const c = curso();
    const hecha = hechaSolo('D1');
    const out = T.aplicarSync(c, T.diffSync(t, c, hecha).cambios, nombre);
    const d2 = T.diffSync(t, out, hecha).cambios;
    expect(d2.filter((x: any) => x.unit_id === 'u2')).toEqual([]);
    const out2 = T.aplicarSync(out, d2, nombre);
    expect(out2.items.find((i: any) => i.unit_id === 'u2').class).toBe(4);
  });
  it('choques simultáneos y clase suelta: números únicos', () => {
    const t = T.aplicar(base(), {op: 'quitar_unidad', unidad_id: 'u1'}).t;
    const c = curso();
    c.items.push({class: 4, topic: 'Suelta', notes: '', module: 'Unidad 4', group: 'g', deck: 'S'});
    const hecha = hechaSolo('D1', 'D2');
    const out = T.aplicarSync(c, T.diffSync(t, c, hecha).cambios, nombre);
    const nums = out.items.map((i: any) => i.class);
    expect(new Set(nums).size).toBe(nums.length);
    const d2 = T.diffSync(t, out, hecha).cambios.filter((x: any) => !x.hecha);
    expect(d2).toEqual([]);
  });
  it('pasa de 40: nota sin lanzar', () => {
    const t = base();
    t.modules[1].units = [];
    for (let i = 3; i <= 40; i++) t.modules[0].units.push({id: `u${i}`, number: i, title: `U${i}`, grammar: '', vocabulary: ''});
    const c = {name: 'C', items: T.aClases(T.normalizar(t)).map((x: any) => ({...x, deck: `D${x.class}`}))};
    const t2 = T.aplicar(t, {op: 'quitar_unidad', unidad_id: 'u1'}).t;
    const d = T.diffSync(t2, c, hechaSolo('D1'));
    const u2 = d.cambios.find((x: any) => x.unit_id === 'u2');
    expect(u2.despues.class).toBe(41);
    expect(u2.nota).toContain('Pasa de 40 clases: revisa el temario.');
  });
  it('ignora clases sin unit_id', () => {
    const c = curso();
    c.items.push({class: 9, topic: 'Suelta', notes: '', module: 'Unidad 9', group: 'g', deck: 'S'});
    expect(T.diffSync(base(), c, () => false).cambios).toEqual([]);
    expect(T.aplicarSync(c, [], nombre).items).toHaveLength(4);
  });
});

describe('vistaCambios', () => {
  it('editar_unidad: cambiada con antes y después', () => {
    const r = T.vistaCambios(base(), [{op: 'editar_unidad', unidad_id: 'u2', campos: {grammar: 'NUEVA'}}]);
    expect(r).toEqual({ok: true, items: [{
      tipo: 'unidad', id: 'u2', numero: 2, estado: 'cambiada',
      antes: {title: 'Dos', grammar: 'g2.', vocabulary: 'v2.', modulo: 'Módulo 1: A'},
      despues: {title: 'Dos', grammar: 'NUEVA', vocabulary: 'v2.', modulo: 'Módulo 1: A'},
    }]});
  });
  it('anadir_unidad: nueva, y la renumerada no sale', () => {
    const r = T.vistaCambios(base(), [{op: 'anadir_unidad', modulo_id: 'm1', despues_de_id: 'u1', unidad: {title: 'N', grammar: 'g', vocabulary: 'v'}}]);
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({tipo: 'unidad', estado: 'nueva', antes: null, numero: 2});
    expect(r.items[0].despues.title).toBe('N');
  });
  it('quitar_unidad: quitada', () => {
    const r = T.vistaCambios(base(), [{op: 'quitar_unidad', unidad_id: 'u3'}]);
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({id: 'u3', estado: 'quitada', despues: null, numero: 3});
    expect(r.items[0].antes.title).toBe('Tres');
  });
  it('mover_unidad: movida; editada y movida sigue movida', () => {
    const r = T.vistaCambios(base(), [{op: 'mover_unidad', unidad_id: 'u1', modulo_id: 'm2', despues_de_id: null}]);
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({estado: 'movida', antes: {modulo: 'Módulo 1: A'}, despues: {modulo: 'Módulo 2: B'}});
    const r2 = T.vistaCambios(base(), [
      {op: 'editar_unidad', unidad_id: 'u1', campos: {title: 'X'}},
      {op: 'mover_unidad', unidad_id: 'u1', modulo_id: 'm2', despues_de_id: null}]);
    expect(r2.items).toHaveLength(1);
    expect(r2.items[0]).toMatchObject({estado: 'movida', antes: {title: 'Uno'}, despues: {title: 'X'}});
  });
  it('módulos: renombrado y movido', () => {
    const r = T.vistaCambios(base(), [{op: 'editar_modulo', modulo_id: 'm2', title: 'Otro'}]);
    expect(r.items).toEqual([{tipo: 'modulo', id: 'm2', estado: 'renombrado', antes: {title: 'Módulo 2: B', pos: 2}, despues: {title: 'Otro', pos: 2}}]);
    const r2 = T.vistaCambios(base(), [{op: 'mover_modulo', modulo_id: 'm2', despues_de_id: null}]);
    expect(r2.items).toMatchObject([{tipo: 'modulo', estado: 'movido', antes: {pos: 2}, despues: {pos: 1}}]);
  });
  it('anadir_modulo: nuevo', () => {
    const r = T.vistaCambios(base(), [{op: 'anadir_modulo', title: 'Z', despues_de_id: 'm2'}]);
    expect(r.items).toMatchObject([{tipo: 'modulo', estado: 'nuevo', antes: null, despues: {title: 'Z', pos: 3}}]);
  });
  it('falla y no muta', () => {
    const t = base();
    const copia = JSON.stringify(t);
    expect(T.vistaCambios(t, [{op: 'quitar_unidad', unidad_id: 'u99'}])).toEqual({ok: false, error: ERR});
    T.vistaCambios(t, [{op: 'quitar_unidad', unidad_id: 'u1'}]);
    expect(JSON.stringify(t)).toBe(copia);
  });
});

describe('lista y filtro', () => {
  const puntos = new Map([['A1-G1', 'x'], ['A1-V1', 'y']]);
  const S = (o: any) => ({id: 's', porque: 'p', cambios: [{op: 'editar_unidad', unidad_id: 'u1'}], ...o});
  const run = (sug: any[], ign: any[] = [], tem: any = base()) =>
    T.filtrarRevision(tem, {sugerencias: sug}, puntos, ign);
  it('leerLista', () => {
    const r = T.leerLista('# A1\n- A1-G1: To be\n- A1-V1: Familia\n- otra cosa\n', 'A1');
    expect(r.ok).toBe(true);
    expect(r.puntos.size).toBe(2);
    expect(r.puntos.get('A1-G1')).toBe('To be');
    expect(T.leerLista('- A1-G1: a\n- A1-G1: b', 'A1')).toEqual({ok: false, error: 'Id repetido en la lista: A1-G1'});
    expect(T.leerLista('nada', 'A1').ok).toBe(false);
  });
  it('leerLista acepta * y id en negrita', () => {
    const r = T.leerLista('* A1-G1: uno\n- **A1-G2**: dos\n* **A1-G3:** tres\n- A1-V1: cuatro\n', 'A1');
    expect(r.ok).toBe(true);
    expect([...r.puntos.entries()]).toEqual([['A1-G1', 'uno'], ['A1-G2', 'dos'], ['A1-G3', 'tres'], ['A1-V1', 'cuatro']]);
  });
  it('criterio de otro nivel: siguiente solo como sugerencia y sin falta; dos o más por encima sin falta', () => {
    const tem: any = base();
    tem.modules[0].units[0].grammar = 'Going to for plans';
    const todos = new Map([['A1-G1', 'x'], ['A2-G5', 'going to'], ['B1-G8', 'second conditional'], ['B2-G1', 'third']]);
    const ev = 'Going to for plans';
    const r = T.filtrarRevision(tem, {sugerencias: [
      S({id: 's1', clase: 'error', criterio: 'A2-G5', evidencia: ev, tipo: 'cambiar'}),
      S({id: 's2', clase: 'error', criterio: 'A2-G5', evidencia: '', tipo: 'falta'}),
      S({id: 's3', clase: 'error', criterio: 'B1-G8', evidencia: ev, tipo: 'sobra'}),
      S({id: 's4', clase: 'error', criterio: 'B2-G1', evidencia: '', tipo: 'falta'}),
      S({id: 's5', clase: 'error', criterio: 'A1-G1', evidencia: '', tipo: 'falta'}),
    ]}, todos, [], 'A1');
    expect(r.rev.sugerencias.map((s: any) => [s.id, s.clase])).toEqual([['s3', 'error'], ['s5', 'error'], ['s1', 'sugerencia']]);
    expect(r.descartadas).toBe(2);
    // sin nivel: como antes
    expect(T.filtrarRevision(tem, {sugerencias: [S({clase: 'error', criterio: 'A2-G5', evidencia: ev, tipo: 'cambiar'})]}, todos, []).rev.sugerencias[0].clase).toBe('error');
  });
  it('evidencia con comillas o puntos suspensivos tipográficos', () => {
    const tem: any = base();
    tem.modules[0].units[0].grammar = 'Pronouns (I, you, he, she...)';
    const e = (evidencia: string) => S({clase: 'error', criterio: 'A1-G1', evidencia, tipo: 'cambiar'});
    const n = (ev: string) => run([e(ev)], [], tem).rev.sugerencias.length;
    expect(n('«Pronouns (I, you, he, she...)»')).toBe(1);
    expect(n('"Pronouns (I, you, he, she...)"')).toBe(1);
    expect(n('“Pronouns (I, you, he, she...)”')).toBe(1);
    expect(n("'Pronouns (I, you, he, she...)'")).toBe(1);
    expect(n('Pronouns (I, you, he, she…)')).toBe(1);
    expect(n('«No existe»')).toBe(0);
  });
  it('normalizarTexto', () => {
    expect(T.normalizarTexto('  \u201cI\u2019m  a\u00a0Teacher\u201d ')).toBe('"i\'m a teacher"');
  });
  it('normalizarTexto: ´ y ` (acentos usados como apóstrofo) son \'', () => {
    expect(T.normalizarTexto('I´d like, don`t, Iˋll, canˊt')).toBe("i'd like, don't, i'll, can't");
  });
  it('filtra por criterio, clase y evidencia', () => {
    const ok = S({clase: 'error', criterio: 'A1-G1', evidencia: 'G1.', tipo: 'cambiar'});
    const r = run([
      S({clase: 'sugerencia', criterio: 'A1-V1', evidencia: 'v1.', tipo: 'cambiar'}),
      ok,
      S({clase: 'error', criterio: 'A1-G9', evidencia: 'G1.', tipo: 'cambiar'}),
      S({clase: 'x', criterio: 'A1-G1', evidencia: 'G1.', tipo: 'cambiar'}),
      S({clase: 'error', criterio: 'A1-G1', evidencia: '', tipo: 'cambiar'}),
      S({clase: 'sugerencia', criterio: 'A1-G1', evidencia: '', tipo: 'falta'}),
      S({clase: 'error', criterio: 'A1-G1', evidencia: 'no está', tipo: 'cambiar'}),
    ]);
    expect(r.descartadas).toBe(4);
    expect(r.rev.sugerencias.map((s: any) => s.clase)).toEqual(['error', 'sugerencia', 'sugerencia']);
  });
  it('ignorada vigente y huella', () => {
    const tem = base();
    const s = S({clase: 'error', criterio: 'A1-G1', evidencia: 'g1.', tipo: 'cambiar'});
    const ign = {criterio: 'A1-G1', evidencia: 'G1.', tipo: 'cambiar', titulo: 't', fecha: 'f',
      huella: T.huellaDe(tem, s.cambios)};
    expect(run([s], [ign], tem)).toMatchObject({descartadas: 1});
    tem.modules[0].units[0].grammar = 'g1. nuevo';
    expect(run([s], [ign], tem).descartadas).toBe(0);
    const h = T.huellaDe(base(), [{op: 'x', unidad_id: 'u1'}, {op: 'x', modulo_id: 'm2'}, {unidad_id: 'zz'}]);
    expect(Object.keys(h)).toEqual(['u1', 'm2']);
  });
  it('ignoradaVigente con unidad borrada', () => {
    const tem = base();
    const ign = {huella: T.huellaDe(tem, [{unidad_id: 'u1'}])};
    expect(T.ignoradaVigente(tem, ign)).toBe(true);
    tem.modules[0].units.shift();
    expect(T.ignoradaVigente(tem, ign)).toBe(false);
    expect(T.ignoradaVigente(tem, {huella: {}})).toBe(true);
  });
  it('no muta', () => {
    const rev = {sugerencias: [S({clase: 'sugerencia', criterio: 'A1-G1', evidencia: 'g1.', tipo: 'cambiar'}), S({clase: 'error', criterio: 'A1-G1', evidencia: 'g1.', tipo: 'cambiar'})]};
    const antes = JSON.stringify(rev);
    T.filtrarRevision(base(), rev, puntos, []);
    expect(JSON.stringify(rev)).toBe(antes);
  });
  it('evidencia con comillas tipográficas y espacios raros se conserva', () => {
    const tem = base();
    tem.modules[0].units[0].grammar = "Usar «I'm a teacher» y “she’s”.";
    const r = run([
      S({clase: 'error', criterio: 'A1-G1', evidencia: '“I’m  a teacher”', tipo: 'cambiar'}),
      S({clase: 'error', criterio: 'A1-G1', evidencia: "\"she's\"", tipo: 'cambiar'}),
    ], [], tem);
    expect(r.descartadas).toBe(0);
  });
  it('evidencia que cruza dos campos se descarta', () => {
    const r = run([S({clase: 'error', criterio: 'A1-G1', evidencia: 'g1. v1.', tipo: 'cambiar'})]);
    expect(r.descartadas).toBe(1);
    expect(r.rev.sugerencias).toEqual([]);
  });
  it('ignorada tipo falta sin evidencia descarta nueva falta mientras vigente', () => {
    const tem = base();
    const s = S({clase: 'sugerencia', criterio: 'A1-G1', evidencia: '', tipo: 'falta'});
    const ign = {criterio: 'A1-G1', evidencia: '', tipo: 'falta', titulo: 't', fecha: 'f',
      huella: T.huellaDe(tem, s.cambios)};
    expect(run([s], [ign], tem).descartadas).toBe(1);
    tem.modules[0].units[0].title = 'Otro';
    expect(run([s], [ign], tem).descartadas).toBe(0);
  });
  it('leerLista: [buscar: …] seguido de puntuación o espacios', () => {
    const r = T.leerLista('- A1-V6: Familia. [buscar: family, familia].\n- A1-V7: Ropa [buscar: clothes] ; \n- A1-V8: Casa [buscar: house]  \n', 'A1');
    expect(r.ok).toBe(true);
    expect(r.senales.get('A1-V6')).toEqual(['family', 'familia']);
    expect(r.puntos.get('A1-V6')).toBe('Familia.');
    expect(r.senales.get('A1-V7')).toEqual(['clothes']);
    expect(r.puntos.get('A1-V7')).toBe('Ropa');
    expect(r.senales.get('A1-V8')).toEqual(['house']);
  });
  it('leerLista separa [buscar: …]', () => {
    const r = T.leerLista('- A1-V6: Familia. [buscar: family, familia]\n- A1-G1: To be\n', 'A1');
    expect(r.ok).toBe(true);
    expect(r.puntos.get('A1-V6')).toBe('Familia.');
    expect(r.senales.get('A1-V6')).toEqual(['family', 'familia']);
    expect(r.puntos.get('A1-G1')).toBe('To be');
    expect(r.senales.has('A1-G1')).toBe(false);
  });
  const temCob = () => {
    const tem: any = base();
    tem.modules[0].units[0].vocabulary = 'Family members';
    tem.modules[0].units[1].grammar = 'I’d like a coffee';
    return tem;
  };
  const senCob = () => new Map([['A1-V6', ['family']], ['A1-G20', ["i'd like"]], ['A1-V16', ['bus', 'train']],
    ['B1-G8', ['second conditional']], ['A2-G5', ['going to']]]);
  const ptsCob = () => new Map([['A1-G20', 'Pedir'], ['A1-V6', 'Familia'], ['A1-V16', 'Transporte'], ['A1-G1', 'To be'],
    ['A2-G5', 'Going to'], ['B1-G8', 'Segundo condicional']]);
  it('cobertura: faltas del nivel', () => {
    const c = T.cobertura(temCob(), senCob(), ptsCob(), 'A1');
    expect(c.faltas).toEqual([{criterio: 'A1-V16', texto: 'Transporte', palabras: ['bus', 'train']}]);
    expect(c.otroNivel).toEqual([]);
  });
  it('cobertura: otro nivel (+2) con evidencia del campo', () => {
    const tem = temCob();
    tem.modules[1].units[0].grammar = 'Second conditional and going to.';
    const c = T.cobertura(tem, senCob(), ptsCob(), 'A1');
    expect(c.otroNivel).toEqual([{criterio: 'B1-G8', texto: 'Segundo condicional', palabra: 'second conditional',
      evidencia: 'Second conditional and going to.'}]);
  });
  it('cobertura: otro nivel solo con puntos de gramática (G); V y P de arriba no cuentan', () => {
    const tem = temCob();
    tem.modules[1].units[0].grammar = 'Second conditional';
    tem.modules[1].units[0].vocabulary = 'Climate change, job interview';
    const sen = new Map([...senCob(), ['B1-V7', ['climate change']], ['B1-P3', ['job interview']]]);
    const pts = new Map([...ptsCob(), ['B1-V7', 'Medio ambiente'], ['B1-P3', 'Explicar planes']]);
    expect(T.cobertura(tem, sen, pts, 'A1').otroNivel.map((o: any) => o.criterio)).toEqual(['B1-G8']);
    // las faltas del propio nivel siguen contando P, G y V
    const senA1 = new Map([['A1-P12', ['plans']], ['A1-V6', ['family']], ['A1-G20', ["i'd like"]]]);
    expect(T.cobertura(tem, senA1, ptsCob(), 'A1').faltas.map((f: any) => f.criterio)).toEqual(['A1-P12']);
  });
  it('cobertura: límite de palabra', () => {
    const tem = temCob();
    tem.modules[0].units[0].vocabulary = 'Career and family';
    const sen = new Map([['A1-V16', ['car']]]);
    const pts = new Map([['A1-V16', 'Transporte']]);
    expect(T.cobertura(tem, sen, pts, 'A1').faltas.map((f: any) => f.criterio)).toEqual(['A1-V16']);
    tem.modules[0].units[0].vocabulary = 'A car, (bus)';
    expect(T.cobertura(tem, sen, pts, 'A1').faltas).toEqual([]);
  });
  it('cobertura: sin plural si la última palabra tiene 1–2 letras', () => {
    const tem = temCob();
    tem.modules[0].units[0].grammar = 'Comparisons: as many as you like';
    const sen = new Map([['C2-G8', ['many a']], ['C2-G9', ['go']]]);
    const pts = new Map([['C2-G8', 'Énfasis'], ['C2-G9', 'Ir']]);
    expect(T.cobertura(tem, sen, pts, 'A1').otroNivel).toEqual([]);
    tem.modules[0].units[0].grammar = 'Many a student';
    expect(T.cobertura(tem, sen, pts, 'A1').otroNivel.map((o: any) => o.criterio)).toEqual(['C2-G8']);
    // con 3 letras o más sigue el plural
    tem.modules[0].units[0].grammar = 'Daily routines';
    expect(T.cobertura(tem, new Map([['A1-V12', ['routine']]]), new Map([['A1-V12', 'Rutinas']]), 'A1').faltas).toEqual([]);
  });
  it('cobertura: lista sin señales', () => {
    expect(T.cobertura(temCob(), new Map(), ptsCob(), 'A1')).toEqual({faltas: [], otroNivel: [], conSenales: []});
  });
  it('cobertura: conSenales lleva los ids con señales', () => {
    expect(T.cobertura(temCob(), senCob(), ptsCob(), 'A1').conSenales.sort()).toEqual(['A1-G20', 'A1-V16', 'A1-V6', 'A2-G5', 'B1-G8']);
  });
  const revFij = () => ({resumen: 'r', sugerencias: [
    S({id: 's1', clase: 'error', criterio: 'A1-V16', evidencia: '', tipo: 'falta', cambios: [{op: 'añadir_unidad', modulo_id: 'm1'}]}),
    S({id: 's2', clase: 'error', criterio: 'A1-G1', evidencia: 'g1.', tipo: 'cambiar'}),
    S({id: 's3', clase: 'sugerencia', criterio: 'A1-V6', evidencia: '', tipo: 'falta'}),
  ]});
  const cobFij = () => ({
    faltas: [{criterio: 'A1-V16', texto: 'Transporte', palabras: ['bus', 'train']}, {criterio: 'A1-V2', texto: 'Colores', palabras: ['red', 'blue']}],
    otroNivel: [], conSenales: ['A1-V16', 'A1-V2', 'A1-V6']});
  it('fijarErrores: errores solo del servidor', () => {
    const rev = revFij();
    const antes = JSON.stringify(rev);
    const r = T.fijarErrores(base(), rev, cobFij(), []);
    expect(JSON.stringify(rev)).toBe(antes);
    expect(r.descartadas).toBe(1);
    expect(r.rev.resumen).toBe('r');
    expect(r.rev.sugerencias.map((s: any) => [s.id, s.clase])).toEqual([['s1', 'error'], ['s4', 'error'], ['s2', 'sugerencia']]);
    expect(r.rev.sugerencias[0].cambios).toEqual([{op: 'añadir_unidad', modulo_id: 'm1'}]);
    expect(r.rev.sugerencias[1]).toEqual({id: 's4', tipo: 'falta', clase: 'error', criterio: 'A1-V2', evidencia: '',
      titulo: 'Falta: Colores', porque: 'Ninguna unidad menciona: red, blue.', donde: '', estado: 'pendiente', cambios: [], auto: true});
  });
  it('fijarErrores: ignorada vigente no crea auto', () => {
    const ign = {criterio: 'A1-V2', tipo: 'falta', evidencia: '', titulo: 't', fecha: 'f', huella: {}};
    const r = T.fijarErrores(base(), revFij(), cobFij(), [ign]);
    expect(r.rev.sugerencias.map((s: any) => s.id)).toEqual(['s1', 's2']);
  });
  it('fijarErrores: otro nivel usa la de Claude o crea sobra', () => {
    const tem = base();
    tem.modules[0].units[0].grammar = 'Second conditional.';
    const cob = {faltas: [], conSenales: ['B1-G8', 'C1-G2'], otroNivel: [
      {criterio: 'B1-G8', texto: 'Segundo condicional', palabra: 'second conditional', evidencia: 'Second conditional.'},
      {criterio: 'C1-G2', texto: 'Inversión', palabra: 'inversion', evidencia: 'Second conditional.'}]};
    const rev = {sugerencias: [S({id: 's1', clase: 'sugerencia', criterio: 'B1-G8', evidencia: 'Second conditional.', tipo: 'cambiar'})]};
    const r = T.fijarErrores(tem, rev, cob, []);
    expect(r.rev.sugerencias.map((s: any) => [s.id, s.clase, s.tipo])).toEqual([['s1', 'error', 'cambiar'], ['s2', 'error', 'sobra']]);
    expect(r.rev.sugerencias[1]).toMatchObject({titulo: 'Otro nivel: Inversión', evidencia: 'Second conditional.',
      porque: 'Aparece «inversion», que es de C1.', auto: true, cambios: []});
  });
  it('fijarErrores: la propuesta de Claude que pasa a otro nivel guarda la evidencia de la web', () => {
    const tem = base();
    tem.modules[0].units[0].grammar = 'Present simple; third conditional (would have)';
    const cob = {faltas: [], conSenales: ['B1-G32'], otroNivel: [
      {criterio: 'B1-G32', texto: 'Tercer condicional', palabra: 'third conditional', evidencia: 'Present simple; third conditional (would have)'}]};
    const rev = {sugerencias: [S({id: 's1', clase: 'error', criterio: 'B1-G32', evidencia: 'third conditional', tipo: 'sobra', evidenciaWeb: 'falsa'})]};
    const r = T.fijarErrores(tem, rev, cob, []);
    expect(r.rev.sugerencias[0]).toMatchObject({id: 's1', clase: 'error', evidencia: 'third conditional',
      evidenciaWeb: 'Present simple; third conditional (would have)'});
    // ignorada con la evidencia corta de Claude y la de la web: la misma cobertura no la trae de vuelta
    const ign = {criterio: 'B1-G32', tipo: 'sobra', evidencia: 'third conditional', evidenciaWeb: 'Present simple; third conditional (would have)', huella: {}};
    expect(T.quitarIgnoradas(tem, cob, [ign]).otroNivel).toEqual([]);
    expect(T.fijarErrores(tem, {sugerencias: []}, cob, [ign]).rev.sugerencias).toEqual([]);
    // una propuesta de Claude que no pasa a error no lleva evidenciaWeb (aunque Claude la escriba)
    const r2 = T.fijarErrores(tem, {sugerencias: [S({id: 's1', clase: 'sugerencia', criterio: 'A1-G1', evidencia: 'x', tipo: 'cambiar', evidenciaWeb: 'y'})]},
      {faltas: [], otroNivel: [], conSenales: []}, []);
    expect(r2.rev.sugerencias[0]).not.toHaveProperty('evidenciaWeb');
  });
  it('fijarErrores: todo sale pendiente, sin auto de Claude y con ids únicos', () => {
    const rev = {sugerencias: [
      S({id: 's1', clase: 'error', criterio: 'A1-V16', evidencia: '', tipo: 'falta', estado: 'aplicada', auto: true}),
      S({id: 's1', clase: 'sugerencia', criterio: 'A1-G1', evidencia: 'g1.', tipo: 'cambiar', estado: 'ignorada'}),
      S({id: 'x9', clase: 'sugerencia', criterio: 'A1-G1', evidencia: 'g1.', tipo: 'reorganizar'}),
      S({clase: 'sugerencia', criterio: 'A1-G1', evidencia: 'g1.', tipo: 'sobra'}),
    ]};
    const r = T.fijarErrores(base(), rev, cobFij(), []);
    const l = r.rev.sugerencias;
    expect(l.every((s: any) => s.estado === 'pendiente')).toBe(true);
    const ids = l.map((s: any) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id: string) => /^s\d+$/.test(id))).toBe(true);
    const v16 = l.find((s: any) => s.criterio === 'A1-V16');
    expect(v16).toMatchObject({id: 's1', clase: 'error'});
    expect(v16).not.toHaveProperty('auto');
    expect(l.find((s: any) => s.criterio === 'A1-V2')).toMatchObject({clase: 'error', auto: true, estado: 'pendiente'});
  });
  it('huellaDe de módulo cambia con su título', () => {
    const a = T.huellaDe(base(), [{modulo_id: 'm1'}]);
    const tem = base();
    tem.modules[0].title = 'Otro título';
    const b = T.huellaDe(tem, [{modulo_id: 'm1'}]);
    expect(a.m1).toBeTruthy();
    expect(b.m1).not.toBe(a.m1);
  });
});
