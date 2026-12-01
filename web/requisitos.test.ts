import {describe, expect, it} from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {comprobar} = require('./requisitos.js');

const OK_VERIFY = '== verificar ==\nOK    .venv\nOK    PowerPoint COM\nOK    fuentes Poppins / DM Sans (6 archivos)\n';
const base = {
  resolveClaude: () => ({cmd: 'claude', prefijo: []}),
  detectClaudeConfig: () => ({profile: 'normal'}),
  exists: () => true,
  readFile: () => 'OPENAI_API_KEY=sk-123',
  verify: async () => OK_VERIFY,
};
const by = (l: {id: string}[]) => Object.fromEntries(l.map((x) => [x.id, x]));

describe('requisitos', () => {
  it('todo bien', async () => {
    const r = by(await comprobar('/r', base));
    for (const id of ['claude', 'sesion', 'python', 'engine', 'env']) expect(r[id].ok).toBe(true);
  });
  it('sin claude ni sesión', async () => {
    const r = by(await comprobar('/r', {...base, resolveClaude: () => null, detectClaudeConfig: () => ({profile: 'ninguno'})}));
    expect(r.claude.ok).toBe(false);
    expect(r.claude.arreglo).toMatch(/Iniciar-web\.bat|instala/i);
    expect(r.sesion.ok).toBe(false);
    expect(r.sesion.arreglo).toMatch(/inicia sesión/i);
  });
  it('verify con fuentes y PowerPoint que faltan', async () => {
    const out = 'FALTA fuentes: DMSans-Medium.ttf\nFALTA PowerPoint COM\nFALLO en el paso: verificar';
    const r = by(await comprobar('/r', {...base, verify: async () => out}));
    expect(r.engine.ok).toBe(false);
    expect(r.engine.texto).toContain('fuentes');
    expect(r.engine.texto).toContain('PowerPoint');
  });
  it('sin python no corre verify', async () => {
    let llamado = false;
    const r = by(await comprobar('/r', {...base, exists: () => false, verify: async () => { llamado = true; return OK_VERIFY; }}));
    expect(r.python.ok).toBe(false);
    expect(r.engine.ok).toBe(false);
    expect(llamado).toBe(false);
  });
  it('sin clave de OpenAI: aviso', async () => {
    const r = by(await comprobar('/r', {...base, readFile: () => 'OPENAI_API_KEY=tu_clave'}));
    expect(r.env.ok).toBe(false);
    expect(r.env.arreglo).toMatch(/Openverse/);
  });
  it('sin clave de OpenAI el motor sigue OK (es opcional)', async () => {
    const out = OK_VERIFY + 'FALTA .env: OPENAI_API_KEY (sin ella las imágenes salen de Openverse)\n';
    const r = by(await comprobar('/r', {...base, verify: async () => out}));
    expect(r.engine.ok).toBe(true);
  });
});
