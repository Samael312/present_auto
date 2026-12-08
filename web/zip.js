'use strict';
// Escritor de .zip sin dependencias: método 0 (store), sin ZIP64.
const fs = require('node:fs');
const zlib = require('node:zlib');

const MAX = 0xFFFFFFFF;
const ERR_GRANDE = 'Archivo demasiado grande para el zip';

function fechaDos(d) {
  const y = Math.max(d.getFullYear(), 1980);
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return {time, date};
}

const ERR_CERRADO = 'El destino del zip se cerró antes de terminar';

async function escribir(salida, buf) {
  if (salida.destroyed || salida.writableEnded) throw new Error(ERR_CERRADO);
  if (!salida.write(buf)) {
    await new Promise((resolve, reject) => {
      const limpiar = () => {
        salida.off('drain', alDrain); salida.off('error', alError); salida.off('close', alClose);
      };
      const alDrain = () => { limpiar(); resolve(); };
      const alError = (e) => { limpiar(); reject(e); };
      const alClose = () => { limpiar(); reject(new Error(ERR_CERRADO)); };
      salida.once('drain', alDrain);
      salida.once('error', alError);
      salida.once('close', alClose);
    });
  }
}

async function escribirZip(entradas, salida) {
  try {
    await escribirTodo(entradas, salida);
  } catch (err) {
    if (!salida.destroyed) salida.destroy(err);
    throw err;
  }
}

async function escribirTodo(entradas, salida) {
  const stats = entradas.map((e) => {
    const st = fs.statSync(e.ruta);
    if (st.size > MAX) throw new Error(ERR_GRANDE);
    return st;
  });
  const central = [];
  let offset = 0;
  for (const [i, {nombre, ruta}] of entradas.entries()) {
    const st = stats[i];
    const datos = fs.readFileSync(ruta);
    const nom = Buffer.from(String(nombre).replace(/\\/g, '/'), 'utf8');
    const crc = zlib.crc32(datos);
    const {time, date} = fechaDos(st.mtime);
    const cab = Buffer.alloc(30);
    cab.writeUInt32LE(0x04034b50, 0);
    cab.writeUInt16LE(20, 4);
    cab.writeUInt16LE(0x0800, 6);
    cab.writeUInt16LE(0, 8);
    cab.writeUInt16LE(time, 10);
    cab.writeUInt16LE(date, 12);
    cab.writeUInt32LE(crc, 14);
    cab.writeUInt32LE(datos.length, 18);
    cab.writeUInt32LE(datos.length, 22);
    cab.writeUInt16LE(nom.length, 26);
    cab.writeUInt16LE(0, 28);
    if (offset + 30 + nom.length + datos.length > MAX) throw new Error(ERR_GRANDE);
    await escribir(salida, cab);
    await escribir(salida, nom);
    await escribir(salida, datos);
    central.push({nom, crc, time, date, size: datos.length, offset});
    offset += 30 + nom.length + datos.length;
  }
  const inicioCentral = offset;
  let tamCentral = 0;
  for (const e of central) {
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(0, 10);
    c.writeUInt16LE(e.time, 12);
    c.writeUInt16LE(e.date, 14);
    c.writeUInt32LE(e.crc, 16);
    c.writeUInt32LE(e.size, 20);
    c.writeUInt32LE(e.size, 24);
    c.writeUInt16LE(e.nom.length, 28);
    c.writeUInt32LE(e.offset, 42);
    await escribir(salida, c);
    await escribir(salida, e.nom);
    tamCentral += 46 + e.nom.length;
  }
  if (inicioCentral + tamCentral > MAX || central.length > 0xFFFF) throw new Error(ERR_GRANDE);
  const f = Buffer.alloc(22);
  f.writeUInt32LE(0x06054b50, 0);
  f.writeUInt16LE(central.length, 8);
  f.writeUInt16LE(central.length, 10);
  f.writeUInt32LE(tamCentral, 12);
  f.writeUInt32LE(inicioCentral, 16);
  await escribir(salida, f);
}

module.exports = {escribirZip};
