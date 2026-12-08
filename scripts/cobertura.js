#!/usr/bin/env node
// Cobertura MCER de un temario, solo lectura: `node scripts/cobertura.js <Temario>`.
// Lee decks/<Temario>.temario.json y las 6 listas assets/mcer/<N>.md (con `leerLista`) y escribe
// las faltas y lo de otro nivel que calcula `cobertura`, como el servidor al revisar.
// Antes, por nivel, cuántos puntos tienen `[buscar]` y avisa de los `[buscar` que el lector no ve.
'use strict';
const fs = require('fs');
const path = require('path');
const {leerLista, cobertura} = require('../web/temarios');

const NIVELES = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const root = path.join(__dirname, '..');

function cargarListas() {
  const puntos = new Map();
  const senales = new Map();
  const resumen = [];
  let fallos = 0;
  for (const n of NIVELES) {
    const ruta = path.join(root, 'assets', 'mcer', n + '.md');
    let texto;
    try { texto = fs.readFileSync(ruta, 'utf8'); } catch {
      resumen.push(`  ${n}: sin lista (${path.relative(root, ruta)})`);
      fallos++;
      continue;
    }
    const l = leerLista(texto, n);
    if (!l.ok) { resumen.push(`  ${n}: ERROR ${l.error}`); fallos++; continue; }
    for (const [k, v] of l.puntos) puntos.set(k, v);
    for (const [k, v] of l.senales) senales.set(k, v);
    const sin = [...l.puntos.keys()].filter((id) => !l.senales.has(id));
    resumen.push(`  ${n}: ${l.puntos.size} puntos, ${l.senales.size} con [buscar], ${sin.length} sin`
      + (sin.length ? ` (${sin.join(' ')})` : ''));
    // Trampa del lector: `[buscar: …]` que no es lo último de la línea se ignora sin avisar.
    for (const linea of texto.split(/\r?\n/)) {
      const m = /^\s*[-*]\s+\**([A-C][12]-[PGV]\d+)/.exec(linea);
      if (m && /\[buscar/i.test(linea) && !l.senales.has(m[1])) {
        resumen.push(`    AVISO ${m[1]}: tiene «[buscar» pero no se lee (¿algo detrás del corchete?)`);
        fallos++;
      }
    }
  }
  return {puntos, senales, resumen, fallos};
}

function main() {
  const nombre = process.argv[2];
  if (!nombre) {
    console.error('Uso: node scripts/cobertura.js <Temario>   (lee decks/<Temario>.temario.json)');
    process.exit(2);
  }
  const ruta = /\.json$/i.test(nombre) ? path.resolve(nombre) : path.join(root, 'decks', nombre + '.temario.json');
  let tem;
  try { tem = JSON.parse(fs.readFileSync(ruta, 'utf8')); } catch (e) {
    console.error(`No se puede leer ${ruta}: ${e.message}`);
    process.exit(2);
  }
  const nivel = tem.level;
  if (!NIVELES.includes(nivel)) {
    console.error(`El temario no tiene un nivel válido (level: ${JSON.stringify(nivel)}).`);
    process.exit(2);
  }
  const {puntos, senales, resumen, fallos} = cargarListas();
  console.log(`Temario: ${path.basename(ruta)} (nivel ${nivel})`);
  console.log('Listas:');
  for (const r of resumen) console.log(r);

  const cob = cobertura(tem, senales, puntos, nivel);
  console.log(`\nFaltas (${cob.faltas.length}):`);
  for (const f of cob.faltas) console.log(`  ${f.criterio}: ${f.texto}\n      buscado: ${f.palabras.join(', ')}`);
  console.log(`\nOtro nivel (${cob.otroNivel.length}):`);
  for (const o of cob.otroNivel) console.log(`  ${o.criterio}: ${o.texto}\n      «${o.palabra}» en: ${o.evidencia}`);
  if (fallos) process.exitCode = 1;
}

main();
