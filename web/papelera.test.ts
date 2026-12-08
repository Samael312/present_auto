import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {crearPapelera, scriptPowerShell, correrPowerShell} = require('./papelera.js');

let tmp: string;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'papelera-')); });
afterEach(() => { fs.rmSync(tmp, {recursive: true, force: true}); });

describe('papelera', () => {
  it('script usa SendToRecycleBin y escapa comillas simples', () => {
    const s = scriptPowerShell(['C:\\a\\Módulo 1 - x\\b', "C:\\o'k.json"]);
    expect(s).toContain('Microsoft.VisualBasic');
    expect(s).toContain('SendToRecycleBin');
    expect(s).toContain("'C:\\o''k.json'");
    expect(s).toMatch(/DeleteDirectory\([^)]*'SendToRecycleBin'\)/);
    expect(s).toMatch(/DeleteFile\([^)]*'SendToRecycleBin'\)/);
  });
  it('el script comprueba disco fijo y tamaño (5 %) antes de borrar, todo en una línea ASCII', () => {
    const s = scriptPowerShell(['C:\\Módulo ñ']);
    expect(s).toMatch(/^[\x00-\x7f]*$/);
    const conBucle = s.split('\n').filter((l) => l.includes('foreach'));
    expect(conBucle).toHaveLength(1);
    const linea = conBucle[0];
    expect(linea).toContain('[System.IO.DriveInfo]::new(');
    expect(linea).toContain("-ne 'Fixed'");
    expect(linea).toContain('Get-ChildItem -LiteralPath $p -Recurse -Force');
    expect(linea).toContain('Measure-Object -Property Length -Sum');
    expect(linea).toContain('TotalSize');
    expect(linea.indexOf('GRANDE')).toBeLessThan(linea.indexOf('DeleteDirectory'));
  });
  // PowerShell de verdad, con medidas falsas; las rutas no existen, así que nunca se borra nada.
  const ps = (rutas: string[], medidas: object) => correrPowerShell('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'], scriptPowerShell(rutas, medidas));
  it('PowerShell real: hasta el 5 % del disco fijo pasa; más, o disco no fijo, no', async () => {
    const a = path.join(tmp, 'no-existe-a'); const b = path.join(tmp, 'no-existe-b');
    expect(await ps([a, b], {tipo: "'Fixed'", tamano: '50', total: '1000'})).toMatchObject({code: 0});
    const grande = await ps([a, b], {tipo: "'Fixed'", tamano: '51', total: '1000'});
    expect(grande.code).toBe(1);
    expect(grande.stdout).toContain(`FALLO\t${a}\tGRANDE`);
    expect(grande.stdout).not.toContain('OK\t');
    const usb = await ps([a], {tipo: "'Removable'", tamano: '1', total: '1000'});
    expect(usb.stdout).toContain(`FALLO\t${a}\tGRANDE`);
  }, 30000);
  it('GRANDE → mensaje "demasiado grande" y no lo borra', async () => {
    const f = path.join(tmp, 'grande.zip'); fs.writeFileSync(f, 'x');
    const p = crearPapelera({correr: async () => ({code: 1, stdout: `FALLO\t${f}\tGRANDE\r\n`})});
    expect(await p.mover([f])).toEqual({ok: false, ruta: f,
      error: '«grande.zip» es demasiado grande para la papelera (o está en una unidad sin papelera). No lo he borrado.'});
    expect(fs.existsSync(f)).toBe(true);
  });
  it('rutas UNC (red) se rechazan sin llamar a PowerShell', async () => {
    const llamadas: unknown[] = [];
    const unc = '\\\\servidor\\c\\x.txt';
    const p = crearPapelera({correr: async () => (llamadas.push(1), {code: 0, stdout: ''}), existe: () => true});
    const r = await p.mover([unc]);
    expect(r).toMatchObject({ok: false, ruta: unc});
    expect(r.error).toMatch(/demasiado grande/);
    expect(llamadas).toEqual([]);
  });
  it('el script es ASCII (PowerShell lee stdin en OEM): acentos como [char]N', () => {
    const s = scriptPowerShell(['C:\\Módulo ñ']);
    expect(s).toMatch(/^[\x00-\x7f]*$/);
    expect(s).toContain('[char]243');
  });
  it("el script lleva el -replace '\\s+' bien escrito", () => {
    expect(scriptPowerShell(['a'])).toContain("-replace '\\s+'");
  });
  it('sin línea FALLO, la ruta es la primera que no confirmó OK', async () => {
    const a = path.join(tmp, 'a.json'); const b = path.join(tmp, 'b.json');
    fs.writeFileSync(a, 'x'); fs.writeFileSync(b, 'x');
    const p = crearPapelera({correr: async () => ({code: 1, stdout: `OK\t${a}\r\n`})});
    expect(await p.mover([a, b])).toMatchObject({ok: false, ruta: b});
  });
  it('timeout real: conserva los OK ya impresos y señala la primera ruta pendiente', async () => {
    const a = path.join(tmp, 'a.json'); const b = path.join(tmp, 'b.json');
    fs.writeFileSync(a, 'x'); fs.writeFileSync(b, 'x');
    const codigo = `process.stdout.write(${JSON.stringify(`OK\t${a}\n`)}); setTimeout(() => {}, 30000)`;
    const p = crearPapelera({correr: (_c: string, _a: string[], e: string) => correrPowerShell('node', ['-e', codigo], e, 2000)});
    const r = await p.mover([a, b]);
    expect(r).toMatchObject({ok: false, ruta: b});
    expect(r.error).toMatch(/papelera/);
  });
  it('ignora rutas que no existen y no llama a PowerShell si no queda nada', async () => {
    const llamadas: string[][] = [];
    const p = crearPapelera({correr: async (c: string, a: string[]) => (llamadas.push([c, ...a]), {code: 0, stdout: ''})});
    expect(await p.mover([path.join(os.tmpdir(), 'no-existe-xyz')])).toEqual({ok: true});
    expect(llamadas).toEqual([]);
  });
  it('fallo de PowerShell → ok:false con la ruta y mensaje en español', async () => {
    const f = path.join(tmp, 'a.json'); fs.writeFileSync(f, 'x');
    const p = crearPapelera({correr: async () => ({code: 1, stdout: `FALLO\t${f}\tThe process cannot access the file`})});
    const r = await p.mover([f]);
    expect(r).toMatchObject({ok: false, ruta: f});
    expect(r.error).toMatch(/abierto|PowerPoint/);
  });
});
