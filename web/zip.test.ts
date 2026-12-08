import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {execFileSync} from 'node:child_process';
import {Writable} from 'node:stream';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Z = require('./zip.js');

let tmp: string;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zip-test-')); });
afterEach(() => { fs.rmSync(tmp, {recursive: true, force: true}); });

function sink() {
  const chunks: Buffer[] = [];
  const w = new Writable({
    highWaterMark: 1024,
    write(c, _e, cb) { chunks.push(Buffer.from(c)); setImmediate(cb); },
  });
  return {w, buf: () => Buffer.concat(chunks), fin: () => new Promise((r) => w.end(r))};
}

function leer(z: Buffer) {
  const eocd = z.length - 22;
  expect(z.readUInt32LE(eocd)).toBe(0x06054b50);
  const n = z.readUInt16LE(eocd + 10);
  let p = z.readUInt32LE(eocd + 16);
  const out: any[] = [];
  for (let i = 0; i < n; i++) {
    expect(z.readUInt32LE(p)).toBe(0x02014b50);
    const flag = z.readUInt16LE(p + 8);
    const crc = z.readUInt32LE(p + 16);
    const size = z.readUInt32LE(p + 24);
    const nl = z.readUInt16LE(p + 28);
    const off = z.readUInt32LE(p + 42);
    const nombre = z.subarray(p + 46, p + 46 + nl).toString('utf8');
    expect(z.readUInt32LE(off)).toBe(0x04034b50);
    const lflag = z.readUInt16LE(off + 6);
    const lnl = z.readUInt16LE(off + 26);
    const lel = z.readUInt16LE(off + 28);
    const ds = off + 30 + lnl + lel;
    out.push({nombre, flag, lflag, crc, data: z.subarray(ds, ds + size)});
    p += 46 + nl + z.readUInt16LE(p + 30) + z.readUInt16LE(p + 32);
  }
  return out;
}

describe('escribirZip', () => {
  it('dos archivos: nombres UTF-8, contenido, crc y flag', async () => {
    const a = path.join(tmp, 'a.txt'); fs.writeFileSync(a, 'hola');
    const b = path.join(tmp, 'b.pdf'); const rnd = require('node:crypto').randomBytes(70 * 1024); fs.writeFileSync(b, rnd);
    const s = sink();
    await Z.escribirZip([{nombre: 'a.txt', ruta: a}, {nombre: 'Módulo 1 - Ñandú/b.pdf', ruta: b}], s.w);
    await s.fin();
    const e = leer(s.buf());
    expect(e.map((x) => x.nombre)).toEqual(['a.txt', 'Módulo 1 - Ñandú/b.pdf']);
    expect(e[0].data.toString()).toBe('hola');
    expect(Buffer.compare(e[1].data, rnd)).toBe(0);
    expect(e[1].crc).toBe(zlib.crc32(rnd));
    for (const x of e) { expect(x.flag & 0x0800).toBe(0x0800); expect(x.lflag & 0x0800).toBe(0x0800); }
  });

  it('lista vacía: 22 bytes', async () => {
    const s = sink();
    await Z.escribirZip([], s.w);
    await s.fin();
    expect(s.buf().length).toBe(22);
  });

  it('archivo inexistente: rechaza, no escribe y destruye el destino', async () => {
    const a = path.join(tmp, 'a.txt'); fs.writeFileSync(a, 'hola');
    const s = sink();
    s.w.on('error', () => {});
    await expect(Z.escribirZip([{nombre: 'a.txt', ruta: a}, {nombre: 'b.txt', ruta: path.join(tmp, 'no.txt')}], s.w)).rejects.toThrow();
    expect(s.buf().length).toBe(0);
    expect(s.w.destroyed).toBe(true);
  });

  it('destino destruido a media escritura: rechaza sin colgarse', async () => {
    const a = path.join(tmp, 'g.bin'); fs.writeFileSync(a, Buffer.alloc(200 * 1024, 1));
    // se destruye en su primera escritura (sin temporizadores): siempre a media escritura
    let escrituras = 0;
    const w = new Writable({
      highWaterMark: 1024,
      write(_c, _e, cb) { escrituras++; this.destroy(); cb(); },
    });
    w.on('error', () => {});
    await expect(Z.escribirZip([{nombre: 'g.bin', ruta: a}, {nombre: 'h.bin', ruta: a}], w)).rejects.toThrow();
    expect(escrituras).toBe(1);
    expect(w.destroyed).toBe(true);
  }, 10000);

  it.skipIf(process.platform !== 'win32')('Expand-Archive extrae el archivo con acento', async () => {
    const a = path.join(tmp, 'x.txt'); fs.writeFileSync(a, 'hola');
    const zp = path.join(tmp, 'o.zip');
    const ws = fs.createWriteStream(zp);
    await Z.escribirZip([{nombre: 'Módulo 1/x.txt', ruta: a}], ws);
    await new Promise((r) => ws.end(r));
    const dest = path.join(tmp, 'dest');
    execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zp}' -DestinationPath '${dest}'`]);
    expect(fs.readFileSync(path.join(dest, 'Módulo 1', 'x.txt'), 'utf8')).toBe('hola');
  }, 60000);
});
