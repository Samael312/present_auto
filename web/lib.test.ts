import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const lib = require('./lib.js');

describe('progressMessage', () => {
  const tool = (name: string, input: object) => ({type: 'assistant', message: {content: [{type: 'tool_use', name, input}]}});
  it('traduce herramientas a mensajes en español', () => {
    expect(lib.progressMessage(tool('Read', {file_path: 'C:\\x\\brand.md'}))).toBe('Leyendo brand.md…');
    expect(lib.progressMessage(tool('Write', {file_path: 'media/input/NAVIDAD_1.txt'}))).toBe('Escribiendo NAVIDAD_1.txt…');
    expect(lib.progressMessage(tool('Glob', {pattern: '*.txt'}))).toBe('Revisando archivos…');
    expect(lib.progressMessage(tool('Bash', {command: 'python -m engine preview X'}))).toBe('Construyendo el preview…');
  });
  it('ignora eventos sin información', () => {
    expect(lib.progressMessage(null)).toBeNull();
    expect(lib.progressMessage({type: 'user'})).toBeNull();
    expect(lib.progressMessage({type: 'assistant', message: {content: []}})).toBeNull();
  });
});

describe('friendlyError', () => {
  it('explica la falta de sesión', () => expect(lib.friendlyError('Error: Not logged in · Please run /login')).toContain('sesión'));
  it('explica límites de uso', () => expect(lib.friendlyError('usage limit reached')).toContain('límite'));
  it('recorta otros errores', () => expect(lib.friendlyError('x'.repeat(1000)).length).toBeLessThanOrEqual(300));
});

describe('detectClaudeConfig / claudeEnv', () => {
  let home: string;
  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-'));
  });
  afterEach(() => fs.rmSync(home, {recursive: true, force: true}));
  const login = (dir: string) => {
    fs.mkdirSync(path.join(home, dir), {recursive: true});
    fs.writeFileSync(path.join(home, dir, '.credentials.json'), '{}');
  };

  it('respeta CLAUDE_CONFIG_DIR del entorno', () => {
    login('.claude-personal');
    expect(lib.detectClaudeConfig(home, {CLAUDE_CONFIG_DIR: 'X:\mio'})).toEqual({dir: 'X:\mio', profile: 'entorno'});
    expect(lib.claudeEnv({CLAUDE_CONFIG_DIR: 'X:\mio'}, home).CLAUDE_CONFIG_DIR).toBe('X:\mio');
  });
  it('prioriza work (claude-w) sobre personal y normal', () => {
    login('.claude-personal');
    login('.claude');
    login('.claude-work');
    const r = lib.detectClaudeConfig(home, {});
    expect(r.profile).toBe('work');
    expect(r.dir).toBe(path.join(home, '.claude-work'));
  });
  it('sin work usa personal, luego la normal (sin tocar el entorno)', () => {
    login('.claude-personal');
    login('.claude');
    expect(lib.detectClaudeConfig(home, {}).profile).toBe('personal');
    fs.rmSync(path.join(home, '.claude-personal'), {recursive: true, force: true});
    expect(lib.detectClaudeConfig(home, {})).toEqual({dir: null, profile: 'normal'});
    expect(lib.claudeEnv({A: '1'}, home)).toEqual({A: '1'});
  });
  it('la normal tambien cuenta si la cuenta esta en ~/.claude.json', () => {
    fs.mkdirSync(path.join(home, '.claude'));
    fs.writeFileSync(path.join(home, '.claude.json'), '{"oauthAccount": {"emailAddress": "x"}}');
    expect(lib.detectClaudeConfig(home, {}).profile).toBe('normal');
  });
  it('work se usa aunque sea la unica', () => {
    login('.claude-work');
    const r = lib.detectClaudeConfig(home, {});
    expect(r.profile).toBe('work');
    expect(lib.claudeEnv({}, home).CLAUDE_CONFIG_DIR).toBe(path.join(home, '.claude-work'));
  });
  it('carpetas sin sesion no cuentan', () => {
    fs.mkdirSync(path.join(home, '.claude-personal'));
    fs.mkdirSync(path.join(home, '.claude'));
    expect(lib.detectClaudeConfig(home, {})).toEqual({dir: null, profile: 'ninguno'});
  });
});

describe('resolveClaude', () => {
  const win = (dirs: string[], existentes: string[]) =>
    lib.resolveClaude({PATH: dirs.join(path.delimiter)}, 'win32', (f: string) => existentes.includes(f));
  it('fuera de Windows basta el nombre', () => expect(lib.resolveClaude({}, 'linux')).toEqual({cmd: 'claude', prefijo: []}));
  it('Windows: prefiere claude.exe del PATH', () => {
    const exe = path.join('C:/bin', 'claude.exe');
    expect(win(['C:/x', 'C:/bin'], [exe])).toEqual({cmd: exe, prefijo: []});
  });
  it('Windows: con claude.cmd de npm corre su cli.js con node', () => {
    const cmd = path.join('C:/npm', 'claude.cmd');
    const cli = path.join('C:/npm', 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js');
    expect(win(['C:/npm'], [cmd, cli])).toEqual({cmd: process.execPath, prefijo: [cli]});
  });
  it('Windows: claude.cmd de npm con bin/claude.exe (sin cli.js)', () => {
    const cmd = path.join('C:/npm', 'claude.cmd');
    const bin = path.join('C:/npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
    expect(win(['C:/npm'], [cmd, bin])).toEqual({cmd: bin, prefijo: []});
  });
  it('Windows: instalador nativo en ~/.local/bin aunque no esté en PATH', () => {
    const exe = path.join('C:/Users/u', '.local', 'bin', 'claude.exe');
    expect(lib.resolveClaude({PATH: '', USERPROFILE: 'C:/Users/u'}, 'win32', (f: string) => f === exe)).toEqual({cmd: exe, prefijo: []});
  });
  it('Windows: solo claude.cmd sin cli.js o nada instalado da null', () => {
    expect(win(['C:/npm'], [path.join('C:/npm', 'claude.cmd')])).toBeNull();
    expect(win(['C:/npm'], [])).toBeNull();
  });
});

describe('safeName', () => {
  it('misma regla que engine/paths.safe_name', () => {
    expect(lib.safeName('Clase 3: Pasado ñandú')).toBe('Clase_3_Pasado_nandu');
    expect(lib.safeName('Past simple vs. present perfect')).toBe('Past_simple_vs_present_perfect');
    expect(lib.safeName('English Idioms.pdf')).toBe('English_Idioms');
    expect(lib.safeName('a'.repeat(100)).length).toBe(60);
  });
  it('vacío lanza', () => expect(() => lib.safeName(' !! ')).toThrow());
});

describe('nombreDeTema', () => {
  const no = () => false;
  it('bloque de unidad', () => {
    expect(lib.nombreDeTema('Unidad 10\nEl Hogar y Posesión\n\nVerbo…', no)).toBe('Unidad_10_El_Hogar_y_Posesion');
    expect(lib.nombreDeTema('\r\n\r\nUnidad 10\r\nEl Hogar y Posesión', no)).toBe('Unidad_10_El_Hogar_y_Posesion');
  });
  it('línea corta', () => {
    expect(lib.nombreDeTema('Verbo To Have / Have got (Oraciones afirmativas)', no)).toBe('Verbo_To_Have_Have_got_Oraciones_afirmativas');
  });
  it('sufijo si existe', () => {
    expect(lib.nombreDeTema('X', (n: string) => n === 'X' || n === 'X_2')).toBe('X_3');
  });
  it('vacío lanza', () => expect(() => lib.nombreDeTema('  \n ', no)).toThrow('el tema está vacío'));
});

describe('hitos de progreso', () => {
  const tool = (name: string, input: object) => ({type: 'assistant', message: {content: [{type: 'tool_use', name, input}]}});
  it('eventos de Claude', () => {
    expect(lib.hitoDeEvento(tool('Write', {file_path: 'C:\\x\\decks\\T.deck.json'}))).toBe(30);
    expect(lib.hitoDeEvento(tool('Bash', {command: '.venv\\Scripts\\python -m engine validate T'}))).toBe(38);
    expect(lib.hitoDeEvento(tool('Bash', {command: '.venv/Scripts/python -m engine preview T'}))).toBe(42);
    expect(lib.hitoDeEvento(tool('Read', {file_path: 'x.md'}))).toBeNull();
  });
  it('motor en preview', () => {
    expect(lib.hitoDeMotor({cmd: 'preview', paso: 'imágenes', i: 3, n: 6})).toEqual({pct: 60, mensaje: 'Generando imagen 3 de 6…'});
    expect(lib.hitoDeMotor({cmd: 'preview', paso: 'construir'}).pct).toBe(78);
    expect(lib.hitoDeMotor({cmd: 'preview', paso: 'fin', ok: true}).pct).toBe(92);
  });
  it('motor en exportar', () => {
    expect(lib.hitoDeMotor({cmd: 'export', paso: 'validar'}).pct).toBe(10);
    expect(lib.hitoDeMotor({cmd: 'export', paso: 'exportar'}).mensaje).toMatch(/PDF/);
    expect(lib.hitoDeMotor({cmd: 'export', paso: 'fin', ok: true}).pct).toBe(100);
    expect(lib.hitoDeMotor(null)).toBeNull();
    expect(lib.hitoDeMotor({cmd: 'export', paso: 'raro'})).toBeNull();
  });
});
